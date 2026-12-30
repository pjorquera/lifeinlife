// deno run --allow-read test/check.js
const src = ["engine", "metapixel", "world"].map((f) =>
  Deno.readTextFileSync(new URL(`../src/${f}.js`, import.meta.url))).join("\n");
const { createEngine, createWorld, SCENES, lifeStep, META_PERIOD } = new Function(
  src + "\nreturn { createEngine, createWorld, SCENES, lifeStep, META_PERIOD };")();

let failures = 0;
const check = (name, ok) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) failures++; };

// 1. HashLife against a direct simulation of the same 64x64 torus.
{
  const e = createEngine(), N = 64;
  let seed = 7;
  let grid = Array.from({ length: N * N }, () => (seed = (seed * 16807) % 2147483647) % 3 === 0 ? 1 : 0);
  const build = (g) => e.build(6, (x, y) => g[y * N + x]);
  let world = build(grid);
  for (let j = 0; j <= 5; j++) {
    world = e.stepTorus(world, j);
    for (let i = 0; i < 1 << j; i++) grid = lifeStep(grid, N);
    check(`64x64 torus, step 2^${j}`, world === build(grid));
  }
}

// 2. Every 35328 generations, the metapixels show the next step of Life.
for (const scene of Object.keys(SCENES)) {
  const w = createWorld(createEngine());
  w.load(scene);
  let meta = w.metaCells();
  check(`${scene}: starts with live cells`, meta.includes(1));
  const start = performance.now();
  let ok = true;
  for (let k = 1; k <= 24; k++) {
    for (let i = 0; i < META_PERIOD / 512; i++) w.step(9);
    meta = lifeStep(meta, w.side);
    ok = ok && w.generation === k * META_PERIOD && w.metaCells().join("") === meta.join("");
  }
  const ms = Math.round(performance.now() - start);
  check(`${scene}: 24 metagenerations (${ms} ms, ${w.stats().used} nodes)`, ok && meta.includes(1));
}

// 3. Garbage collection does not alter the evolution.
{
  const run = (maxNodes) => {
    const w = createWorld(createEngine({ maxNodes }));
    w.load("Pulsar");
    for (let i = 0; i < 140; i++) w.step(i % 10);
    const out = new Int32Array(1024 * 1024);
    w.rasterize(5, 0, 0, 1024, 1024, out);
    return out;
  };
  const a = run(1 << 24), b = run(1 << 20);
  check("same result with little memory", a.every((v, i) => v === b[i]));
}
Deno.exit(failures ? 1 : 0);
