// ---------------------------------------------------------------- Worker
// Advances the world and draws the visible area, off the interface thread.
function workerMain() {
  const world = createWorld(createEngine({ maxNodes: 1 << 23 }));
  let counts = new Int32Array(0);

  // Colour by the texel's fraction of live cells. From afar the density is very low
  // (~1.5% in a lit metapixel), so it is amplified with the scale.
  const stops = [[9, 13, 22], [19, 58, 78], [38, 148, 146], [250, 214, 120], [255, 246, 222]];
  const palettes = [];
  function palette(lod) {
    if (palettes[lod]) return palettes[lod];
    const lut = new Uint32Array(1025);
    const gain = lod < 4 ? 2 ** lod * 2 : 45 * 2 ** (lod - 3);
    for (let i = 0; i <= 1024; i++) {
      const density = (i / 1024) ** 2;
      const t = (lod === 0 ? density : 1 - Math.exp(-density * gain)) * (stops.length - 1);
      const k = Math.min(Math.floor(t), stops.length - 2), f = t - k;
      const [r, g, b] = stops[k].map((v, c) => Math.round(v + (stops[k + 1][c] - v) * f));
      lut[i] = 0xff000000 | (b << 16) | (g << 8) | r;
    }
    return (palettes[lod] = lut);
  }

  onmessage = ({ data }) => {
    const started = performance.now();
    if (data.scene) world.load(data.scene);
    if (data.step !== null) world.step(data.step);
    const { lod, x0, y0, w, h } = data.area;
    if (counts.length !== w * h) counts = new Int32Array(w * h);
    world.rasterize(lod, x0, y0, w, h, counts);
    const pixels = new Uint32Array(w * h);
    const lut = palette(lod), area = 4 ** lod;
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = lut[Math.ceil(Math.sqrt(counts[i] / area) * 1024)];
    }
    postMessage({
      area: data.area, pixels, generation: world.generation, ms: performance.now() - started,
    }, [pixels.buffer]);
  };
}

const workerSource = [
  Object.entries({ META_LEVEL, SIDE_LOG2, SCENES, METAPIXEL_ON, METAPIXEL_OFF })
    .map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`).join("\n"),
  createEngine, parseRLE, createWorld, `(${workerMain})();`,
].join("\n");
const worker = new Worker(URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" })));

// ---------------------------------------------------------------- View
const WORLD = 2 ** (META_LEVEL + SIDE_LOG2);
const TILE = 2 ** META_LEVEL;
const $ = (id) => document.getElementById(id);
const canvas = $("view"), ctx = canvas.getContext("2d");
const texture = document.createElement("canvas"), textureCtx = texture.getContext("2d");

// (x, y): cell at the centre of the screen; scale: cells per CSS pixel.
const view = { x: 0, y: 0, scale: 1 };
let width = 0, height = 0;
let playing = true, stepOnce = false, busy = false, dirty = true;
let pendingScene = null, frame = null, nextStep = 0, flight = null;
let speed = 0; // powers of two relative to the natural pace of each scale

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const worldScale = () => (WORLD * 1.06) / Math.min(width, height - 90);
// The whole world, centred in the space left free by the controls.
const worldView = () => ({ x: WORLD / 2, y: WORLD / 2 + 33 * worldScale(), scale: worldScale() });
const maxScale = () => worldScale() * 3;
const MIN_SCALE = 1 / 32;

function setView(x, y, scale) {
  view.scale = clamp(scale, MIN_SCALE, maxScale());
  view.x = clamp(x, 0, WORLD);
  view.y = clamp(y, 0, WORLD);
  dirty = true;
}

function zoomAt(px, py, factor) {
  const scale = clamp(view.scale * factor, MIN_SCALE, maxScale());
  const dx = px - width / 2, dy = py - height / 2;
  setView(view.x + dx * (view.scale - scale), view.y + dy * (view.scale - scale), scale);
}

// The farther, the faster: at every scale you can see its own structures move.
function pace() {
  const rate = clamp(8 + 1.12 * Math.log2(view.scale) + speed, 0, 18);
  const step = clamp(Math.ceil(rate - Math.log2(30)), 0, 14);
  return { step, interval: 1000 / Math.min(2 ** (rate - step), 60), rate: 2 ** rate };
}

function visibleArea() {
  const lod = Math.max(0, Math.floor(Math.log2(view.scale)));
  const size = 2 ** lod, limit = WORLD / size, margin = 1.15;
  const halfW = (width / 2) * view.scale * margin, halfH = (height / 2) * view.scale * margin;
  const x0 = clamp(Math.floor((view.x - halfW) / size), 0, limit - 1);
  const y0 = clamp(Math.floor((view.y - halfH) / size), 0, limit - 1);
  const x1 = clamp(Math.ceil((view.x + halfW) / size), x0 + 1, limit);
  const y1 = clamp(Math.ceil((view.y + halfH) / size), y0 + 1, limit);
  return { lod, x0, y0, w: x1 - x0, h: y1 - y0 };
}

function draw() {
  const dpr = devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#05070c";
  ctx.fillRect(0, 0, width, height);
  if (!frame) return;
  const toX = (x) => (x - view.x) / view.scale + width / 2;
  const toY = (y) => (y - view.y) / view.scale + height / 2;
  const worldSize = WORLD / view.scale;
  ctx.fillStyle = "#090d16";
  ctx.fillRect(toX(0), toY(0), worldSize, worldSize);

  const { lod, x0, y0, w, h } = frame.area, size = 2 ** lod;
  ctx.imageSmoothingEnabled = view.scale > 0.7;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(texture, toX(x0 * size), toY(y0 * size), (w * size) / view.scale, (h * size) / view.scale);

  // From afar, the circuitry between metapixels is dimmed so that the giant cells
  // stand out. The strips are whatever lies outside the area that lights up.
  const dim = clamp((view.scale - 6) / 24, 0, 0.72);
  if (dim > 0) {
    ctx.fillStyle = `rgba(9, 13, 22, ${dim})`;
    ctx.beginPath();
    const px = (cells) => cells / view.scale;
    for (let i = 0; i < 2 ** SIDE_LOG2; i++) {
      const x = toX(i * TILE), y = toY(i * TILE);
      ctx.rect(x, toY(0), px(205), worldSize);
      ctx.rect(x + px(1925), toY(0), px(123), worldSize);
      ctx.rect(toX(0), y, worldSize, px(115));
      ctx.rect(toX(0), y + px(1835), worldSize, px(213));
    }
    ctx.fill();
  }

  // Cell grid up close; metapixel grid from afar.
  const lines = (pitch, alpha) => {
    if (alpha <= 0) return;
    ctx.strokeStyle = `rgba(160, 200, 220, ${alpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const left = clamp(toX(0), 0, width), right = clamp(toX(WORLD), 0, width);
    const topY = clamp(toY(0), 0, height), bottom = clamp(toY(WORLD), 0, height);
    const from = (c, half) => Math.max(0, Math.ceil((c - half * view.scale) / pitch));
    const to = (c, half) => Math.min(WORLD / pitch, Math.floor((c + half * view.scale) / pitch));
    for (let i = from(view.x, width / 2); i <= to(view.x, width / 2); i++) {
      const x = Math.round(toX(i * pitch)) + 0.5;
      ctx.moveTo(x, topY); ctx.lineTo(x, bottom);
    }
    for (let i = from(view.y, height / 2); i <= to(view.y, height / 2); i++) {
      const y = Math.round(toY(i * pitch)) + 0.5;
      ctx.moveTo(left, y); ctx.lineTo(right, y);
    }
    ctx.stroke();
  };
  lines(1, clamp((1 / view.scale - 5) / 60, 0, 0.12));
  lines(TILE, clamp((view.scale - 1) / 20, 0, 0.16));
}

// ---------------------------------------------------------------- Loop
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function updateHud() {
  const generation = frame ? frame.generation : 0;
  $("generation").textContent = number.format(generation);
  $("metageneration").textContent = number.format(Math.floor(generation / META_PERIOD));
  $("rate").textContent = `${number.format(pace().rate)} gen/s`;
  const px = 1 / view.scale;
  if (view.scale > 1) $("hint").hidden = true;
  $("scale").textContent = px >= 1
    ? `1 cell = ${number.format(px)} px`
    : `1 px = ${number.format(view.scale)} cells`;
}

function tick(now) {
  if (flight) {
    const t = clamp((now - flight.start) / flight.duration, 0, 1);
    const eased = t * t * (3 - 2 * t);
    const { from, to } = flight;
    const scale = from.scale * (to.scale / from.scale) ** eased;
    // Zoom around a fixed point: the position follows the scale, not the time.
    const same = Math.abs(to.scale / from.scale - 1) < 0.01;
    const k = same ? eased : (scale - from.scale) / (to.scale - from.scale);
    setView(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, scale);
    if (t === 1) flight = null;
  }
  if (!busy) {
    const { step, interval } = pace();
    const due = stepOnce || (playing && now >= nextStep);
    if (due || dirty || pendingScene) {
      worker.postMessage({ scene: pendingScene, step: due && !pendingScene ? step : null, area: visibleArea() });
      if (due) nextStep = Math.max(nextStep + interval, now);
      if (due) stepOnce = false;
      pendingScene = null;
      dirty = false;
      busy = true;
    }
  }
  draw();
  updateHud();
  requestAnimationFrame(tick);
}

worker.onmessage = ({ data }) => {
  const { w, h } = data.area;
  if (texture.width !== w || texture.height !== h) { texture.width = w; texture.height = h; }
  textureCtx.putImageData(new ImageData(new Uint8ClampedArray(data.pixels.buffer), w, h), 0, 0);
  frame = data;
  busy = false;
  $("loading").hidden = true;
};
worker.onerror = (e) => { $("loading").textContent = `Simulation error: ${e.message}`; };

// ---------------------------------------------------------------- Controls
function flyTo(x, y, scale) {
  const distance = Math.abs(Math.log2(scale / view.scale));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  flight = {
    start: performance.now(), duration: still ? 1 : 500 + distance * 480,
    from: { ...view }, to: { x, y, scale: clamp(scale, MIN_SCALE, maxScale()) },
  };
}

// First lit metapixel of the scene.
function focus() {
  const art = SCENES[$("scene").value], side = 2 ** SIDE_LOG2;
  const y = art.findIndex((row) => row.includes("#")), x = art[y].indexOf("#");
  return {
    x: x + ((side - art[0].length) >> 1), y: y + ((side - art.length) >> 1),
  };
}
function goTo(place) {
  // From the whole world, go down to a live giant cell; otherwise, to the one in view.
  const tile = view.scale > worldScale() / 3 ? focus()
    : { x: Math.min(Math.floor(view.x / TILE), 15), y: Math.min(Math.floor(view.y / TILE), 15) };
  const targets = {
    cells: { x: (tile.x + 0.5) * TILE, y: (tile.y + 0.5) * TILE, scale: 1 / 14 },
    metapixel: { x: (tile.x + 0.5) * TILE, y: (tile.y + 0.5) * TILE, scale: worldScale() / 13 },
    world: worldView(),
  };
  const t = targets[place];
  flyTo(t.x, t.y, t.scale);
}

function setPlaying(value) {
  playing = value;
  $("play").textContent = playing ? "Pause" : "Resume";
}
function loadScene() {
  pendingScene = $("scene").value;
  nextStep = 0;
}

for (const name of Object.keys(SCENES)) $("scene").add(new Option(name, name));
$("scene").onchange = loadScene;
$("reset").onclick = loadScene;
$("play").onclick = () => setPlaying(!playing);
$("step").onclick = () => { setPlaying(false); stepOnce = true; };
$("speed").oninput = (e) => { speed = +e.target.value; };
for (const button of document.querySelectorAll("[data-go]")) button.onclick = () => goTo(button.dataset.go);

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  flight = null;
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 5 : 1);
  zoomAt(e.clientX, e.clientY, Math.exp(clamp(delta, -300, 300) * 0.0018));
}, { passive: false });

const pointers = new Map();
canvas.addEventListener("pointerdown", (e) => {
  flight = null;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
canvas.addEventListener("pointermove", (e) => {
  const before = pointers.get(e.pointerId);
  if (!before) return;
  const after = { x: e.clientX, y: e.clientY };
  const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
  pointers.set(e.pointerId, after);
  const share = other ? 0.5 : 1;
  setView(view.x - (after.x - before.x) * view.scale * share, view.y - (after.y - before.y) * view.scale * share, view.scale);
  if (other) {
    const gap = (p) => Math.max(Math.hypot(p.x - other.x, p.y - other.y), 1);
    zoomAt((after.x + other.x) / 2, (after.y + other.y) / 2, gap(before) / gap(after));
  }
});
for (const type of ["pointerup", "pointercancel"]) {
  canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
}

addEventListener("keydown", (e) => {
  if (e.target.closest("button, select, input") || e.metaKey || e.ctrlKey || e.altKey) return;
  const zoom = { "+": 1 / 1.4, "=": 1 / 1.4, "-": 1.4 }[e.key];
  const place = { 1: "cells", 2: "metapixel", 3: "world" }[e.key];
  if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
  else if (zoom) { flight = null; zoomAt(width / 2, height / 2, zoom); }
  else if (place) goTo(place);
});

function resize() {
  const dpr = devicePixelRatio || 1;
  width = innerWidth;
  height = innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  dirty = true;
}
addEventListener("resize", resize);

resize();
loadScene();
{
  const start = focus();
  setView((start.x + 0.5) * TILE, (start.y + 0.5) * TILE, 1 / 14);
  // index.html#world and #metapixel open directly at that scale.
  if (location.hash === "#world") setView(worldView().x, worldView().y, worldScale());
  if (location.hash === "#metapixel") setView(view.x, view.y, worldScale() / 13);
}
requestAnimationFrame(tick);
