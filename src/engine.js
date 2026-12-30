// HashLife engine on a square torus whose side is a power of two.
//
// Everything lives inside a single self-contained function so that it can be started
// in a Web Worker from its own source code: this way the page works by opening
// index.html directly (file://), without a server.
//
// A node of level n represents a square of 2^n x 2^n cells. Leaves are level 3 (8x8)
// and store their 64 bits in NW (rows 0-3) and NE (rows 4-7); the most significant
// bit is the top-left cell. Nodes are unique (hash-consing): two identical regions
// always share the same identifier.
function createEngine(options) {
  const LEAF = 3;
  const MAX_CAPACITY = (options && options.maxNodes) || 1 << 24;

  let capacity = 1 << 20;
  let NW = new Int32Array(capacity);
  let NE = new Int32Array(capacity);
  let SW = new Int32Array(capacity);
  let SE = new Int32Array(capacity);
  let POP = new Int32Array(capacity);
  let NEXT = new Int32Array(capacity); // hash chain, or free list
  let RES = new Int32Array(capacity); // memoized result (0 = none)
  let RESJ = new Int8Array(capacity); // log2 of the generations of that result
  let LEVEL = new Uint8Array(capacity); // 0 = free
  let buckets = new Int32Array(capacity);
  let top = 1; // identifier 0 means "nothing"
  let free = 0;
  let used = 0;

  const OUT_OF_NODES = new Error("HashLife: out of node memory");

  function hash(a, b, c, d) {
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77);
    h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d) ^ Math.imul(c, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 13), 0x165667b1) ^ Math.imul(d, 0x9e3779b1);
    return (h ^ (h >>> 16)) & (buckets.length - 1);
  }

  function rehash() {
    buckets.fill(0);
    for (let i = 1; i < top; i++) {
      if (LEVEL[i] === 0) continue;
      const h = hash(NW[i], NE[i], SW[i], SE[i]);
      NEXT[i] = buckets[h];
      buckets[h] = i;
    }
  }

  function grow() {
    if (capacity >= MAX_CAPACITY) throw OUT_OF_NODES;
    capacity *= 2;
    const bigger = (old) => {
      const fresh = new old.constructor(capacity);
      fresh.set(old);
      return fresh;
    };
    NW = bigger(NW); NE = bigger(NE); SW = bigger(SW); SE = bigger(SE);
    POP = bigger(POP); NEXT = bigger(NEXT); RES = bigger(RES);
    RESJ = bigger(RESJ); LEVEL = bigger(LEVEL);
    buckets = new Int32Array(capacity);
    rehash();
  }

  function popcount(v) {
    v -= (v >>> 1) & 0x55555555;
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }

  function intern(level, a, b, c, d) {
    let h = hash(a, b, c, d);
    for (let i = buckets[h]; i !== 0; i = NEXT[i]) {
      if (NW[i] === a && NE[i] === b && SW[i] === c && SE[i] === d && LEVEL[i] === level) return i;
    }
    let id;
    if (free !== 0) {
      id = free;
      free = NEXT[id];
    } else {
      if (top >= capacity) {
        grow();
        h = hash(a, b, c, d);
      }
      id = top++;
    }
    NW[id] = a; NE[id] = b; SW[id] = c; SE[id] = d;
    LEVEL[id] = level;
    RES[id] = 0;
    POP[id] = level === LEAF ? popcount(a) + popcount(b) : POP[a] + POP[b] + POP[c] + POP[d];
    NEXT[id] = buckets[h];
    buckets[h] = id;
    used++;
    return id;
  }

  const leaf = (hi, lo) => intern(LEAF, hi | 0, lo | 0, 0, 0);
  const node = (a, b, c, d) => intern(LEVEL[a] + 1, a, b, c, d);

  // Central square (half the side) of a node, without advancing in time.
  function centre(n) {
    const a = NW[n], b = NE[n], c = SW[n], d = SE[n];
    if (LEVEL[n] > LEAF + 1) return node(SE[a], SW[b], NE[c], NW[d]);
    return leaf(
      ((NE[a] & 0x0f0f0f0f) << 4) | ((NE[b] >>> 4) & 0x0f0f0f0f),
      ((NW[c] & 0x0f0f0f0f) << 4) | ((NW[d] >>> 4) & 0x0f0f0f0f),
    );
  }

  // Base case: 16x16 -> central 8x8 after 1, 2 or 4 generations, using bitwise adders.
  let rows = new Int32Array(18);
  let rows2 = new Int32Array(18);
  function stepBase(n, generations) {
    const a = NW[n], b = NE[n], c = SW[n], d = SE[n];
    for (let y = 0; y < 4; y++) {
      const s = 24 - 8 * y;
      rows[y + 1] = (((NW[a] >>> s) & 255) << 8) | ((NW[b] >>> s) & 255);
      rows[y + 5] = (((NE[a] >>> s) & 255) << 8) | ((NE[b] >>> s) & 255);
      rows[y + 9] = (((NW[c] >>> s) & 255) << 8) | ((NW[d] >>> s) & 255);
      rows[y + 13] = (((NE[c] >>> s) & 255) << 8) | ((NE[d] >>> s) & 255);
    }
    for (let g = 0; g < generations; g++) {
      for (let y = 1; y <= 16; y++) {
        const u = rows[y - 1], m = rows[y], l = rows[y + 1];
        const ul = u << 1, ur = u >>> 1, ml = m << 1, mr = m >>> 1, ll = l << 1, lr = l >>> 1;
        const s1 = ul ^ u ^ ur, c1 = (ul & u) | (ur & (ul ^ u));
        const s2 = ll ^ l ^ lr, c2 = (ll & l) | (lr & (ll ^ l));
        const s3 = ml ^ mr, c3 = ml & mr;
        const ones = s1 ^ s2 ^ s3, c4 = (s1 & s2) | (s3 & (s1 ^ s2));
        // Neighbours = ones + 2*(c1+c2+c3+c4); alive if 3, or if 2 and already alive.
        const x = c1 ^ c2, z = c3 ^ c4;
        const exactlyOne = (x ^ z) & ~((c1 & c2) | (c3 & c4));
        rows2[y] = exactlyOne & (ones | m) & 0xffff;
      }
      const swap = rows; rows = rows2; rows2 = swap;
    }
    let hi = 0, lo = 0;
    for (let y = 0; y < 4; y++) {
      hi = (hi << 8) | ((rows[y + 5] >>> 4) & 255);
      lo = (lo << 8) | ((rows[y + 9] >>> 4) & 255);
    }
    return leaf(hi, lo);
  }

  // Centre of node n after 2^min(j, level-2) generations.
  function advance(n, j) {
    const level = LEVEL[n];
    const e = j < level - 2 ? j : level - 2;
    if (RES[n] !== 0 && RESJ[n] === e) return RES[n];
    let r;
    if (POP[n] === 0) {
      r = NW[n];
    } else if (level === LEAF + 1) {
      r = stepBase(n, 1 << e);
    } else {
      const a = NW[n], b = NE[n], c = SW[n], d = SE[n];
      const r00 = advance(a, e);
      const r01 = advance(node(NE[a], NW[b], SE[a], SW[b]), e);
      const r02 = advance(b, e);
      const r10 = advance(node(SW[a], SE[a], NW[c], NE[c]), e);
      const r11 = advance(node(SE[a], SW[b], NE[c], NW[d]), e);
      const r12 = advance(node(SW[b], SE[b], NW[d], NE[d]), e);
      const r20 = advance(c, e);
      const r21 = advance(node(NE[c], NW[d], SE[c], SW[d]), e);
      const r22 = advance(d, e);
      const q0 = node(r00, r01, r10, r11);
      const q1 = node(r01, r02, r11, r12);
      const q2 = node(r10, r11, r20, r21);
      const q3 = node(r11, r12, r21, r22);
      r = e === level - 2
        ? node(advance(q0, e), advance(q1, e), advance(q2, e), advance(q3, e))
        : node(centre(q0), centre(q1), centre(q2), centre(q3));
    }
    RES[n] = r;
    RESJ[n] = e;
    return r;
  }

  // Advances the torus 2^j generations (j <= level-1). The centre of a 2x2 tiling of the
  // world is the world shifted by half its side: advance it, then undo the shift.
  function stepTorus(world, j) {
    const r = advance(node(world, world, world, world), j);
    return node(SE[r], SW[r], NE[r], NW[r]);
  }

  // Keeps only what is reachable from the given roots.
  function collect(roots) {
    const mark = new Uint8Array(top);
    const stack = [];
    const push = (i) => { if (!mark[i]) { mark[i] = 1; stack.push(i); } };
    roots.forEach(push);
    while (stack.length) {
      const i = stack.pop();
      if (LEVEL[i] > LEAF) { push(NW[i]); push(NE[i]); push(SW[i]); push(SE[i]); }
    }
    free = 0;
    used = 0;
    for (let i = top - 1; i > 0; i--) {
      if (mark[i]) {
        used++;
        if (RES[i] !== 0 && !mark[RES[i]]) RES[i] = 0;
      } else {
        LEVEL[i] = 0;
      }
    }
    rehash();
    for (let i = top - 1; i > 0; i--) {
      if (!mark[i]) { NEXT[i] = free; free = i; }
    }
  }

  // Builds a node from a function get(x, y) -> 0 | 1.
  function build(level, get, x = 0, y = 0) {
    if (level > LEAF) {
      const h = 1 << (level - 1);
      return node(
        build(level - 1, get, x, y), build(level - 1, get, x + h, y),
        build(level - 1, get, x, y + h), build(level - 1, get, x + h, y + h),
      );
    }
    const w = [0, 0];
    for (let i = 0; i < 64; i++) {
      if (get(x + (i & 7), y + (i >> 3))) w[i >> 5] |= 1 << (31 - (i & 31));
    }
    return leaf(w[0], w[1]);
  }

  // Assembles already built nodes into a 2^k x 2^k grid.
  function compose(k, get, x = 0, y = 0) {
    if (k === 0) return get(x, y);
    const h = 1 << (k - 1);
    return node(
      compose(k - 1, get, x, y), compose(k - 1, get, x + h, y),
      compose(k - 1, get, x, y + h), compose(k - 1, get, x + h, y + h),
    );
  }

  // Writes to out (w x h texels) the population of each block of 2^lod cells per side.
  // (x0, y0) is the world texel that falls on the corner of out.
  function rasterize(root, lod, x0, y0, w, h, out) {
    out.fill(0);
    const visit = (n, x, y) => {
      if (POP[n] === 0) return;
      const level = LEVEL[n];
      const size = level >= lod ? 1 << (level - lod) : 1;
      if (x >= w || y >= h || x + size <= 0 || y + size <= 0) return;
      if (level === lod) {
        out[y * w + x] = POP[n];
      } else if (level === LEAF) {
        for (let i = 0; i < 64; i++) {
          if (((i < 32 ? NW[n] : NE[n]) >>> (31 - (i & 31))) & 1) {
            const px = x + ((i & 7) >> lod), py = y + (i >> (3 + lod));
            if (px >= 0 && py >= 0 && px < w && py < h) out[py * w + px]++;
          }
        }
      } else {
        const half = size >> 1;
        visit(NW[n], x, y); visit(NE[n], x + half, y);
        visit(SW[n], x, y + half); visit(SE[n], x + half, y + half);
      }
    };
    visit(root, -x0, -y0);
  }

  return {
    build, compose, stepTorus, collect, rasterize, OUT_OF_NODES,
    population: (n) => POP[n],
    level: (n) => LEVEL[n],
    stats: () => ({ used, capacity, max: MAX_CAPACITY }),
  };
}

// Decodes an RLE pattern into a bitmap { w, h, cells }.
function parseRLE(text) {
  const lines = text.split(/\r?\n/).filter((l) => l && l[0] !== "#");
  const [, w, h] = lines[0].match(/x\s*=\s*(\d+).*?y\s*=\s*(\d+)/).map(Number);
  const cells = new Uint8Array(w * h);
  let x = 0, y = 0, count = 0;
  for (const ch of lines.slice(1).join("")) {
    if (ch >= "0" && ch <= "9") { count = count * 10 + +ch; continue; }
    const n = count || 1;
    count = 0;
    if (ch === "o") { cells.fill(1, y * w + x, y * w + x + n); x += n; }
    else if (ch === "b") x += n;
    else if (ch === "$") { y += n; x = 0; }
    else if (ch === "!") break;
  }
  return { w, h, cells };
}
