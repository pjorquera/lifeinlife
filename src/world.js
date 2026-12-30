// The world: a torus of 16x16 metapixels, that is, 32768x32768 Life cells.
const META_LEVEL = 11; // a metapixel is 2^11 = 2048 cells wide
const META_PERIOD = 35328; // generations per generation of the giant Life
const SIDE_LOG2 = 4;

// Each scene is a drawing of the giant Life, centred on the 16x16 torus.
const SCENES = {
  "Glider and oscillators": [
    "................",
    "..#.............",
    "...#.......#....",
    ".###.......#....",
    "...........#....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "...##...........",
    "...##...........",
    "................",
    "................",
    "................",
    "................",
  ],
  "Pulsar": [
    "..###...###..",
    ".............",
    "#....#.#....#",
    "#....#.#....#",
    "#....#.#....#",
    "..###...###..",
    ".............",
    "..###...###..",
    "#....#.#....#",
    "#....#.#....#",
    "#....#.#....#",
    ".............",
    "..###...###..",
  ],
  "Lightweight spaceship": [".#..#", "#....", "#...#", "####."],
  "R-pentomino": [".##", "##.", ".#."],
};

// Ordinary Life on an n x n torus; the reference for the giant one.
function lifeStep(grid, n) {
  return grid.map((alive, i) => {
    const x = i % n, y = (i - x) / n;
    let c = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) c += grid[((y + dy + n) % n) * n + ((x + dx + n) % n)];
      }
    }
    return c === 3 || (c === 2 && alive) ? 1 : 0;
  });
}

function createWorld(engine) {
  const side = 1 << SIDE_LOG2;
  const tileSize = 1 << META_LEVEL;

  const tile = (rle) => {
    const { cells } = parseRLE(rle);
    return engine.build(META_LEVEL, (x, y) => cells[y * tileSize + x]);
  };
  const on = tile(METAPIXEL_ON), off = tile(METAPIXEL_OFF);

  const world = {
    side,
    root: 0,
    generation: 0,
    // Reads the giant Life: the centre of a lit metapixel is full of spaceships.
    metaCells() {
      const t = tileSize / 256;
      const blocks = new Int32Array((side * t) ** 2);
      engine.rasterize(world.root, 8, 0, 0, side * t, side * t, blocks);
      return Array.from({ length: side * side }, (_, i) => {
        const x = (i % side) * t + t / 2, y = Math.floor(i / side) * t + t / 2;
        return blocks[y * side * t + x] > 0 ? 1 : 0;
      });
    },
    load(name) {
      const art = SCENES[name];
      const ox = (side - art[0].length) >> 1, oy = (side - art.length) >> 1;
      const meta = new Array(side * side).fill(0);
      art.forEach((row, y) => [...row].forEach((c, x) => {
        if (c === "#") meta[(y + oy) * side + x + ox] = 1;
      }));
      world.root = engine.compose(SIDE_LOG2, (x, y) => (meta[y * side + x] ? on : off));
      // A metapixel's first cycle only exchanges signals with its neighbours, without
      // advancing the giant Life: run it here so that everything starts in motion.
      for (const j of [9, 11, 14, 14]) world.step(j);
      world.generation = 0;
    },
    // Advances 2^j generations. If memory runs out, cleans up and splits the jump.
    step(j) {
      const { used, max } = engine.stats();
      if (used > max * 0.75) engine.collect([world.root, on, off]);
      try {
        world.root = engine.stepTorus(world.root, j);
        world.generation += 2 ** j;
      } catch (error) {
        if (error !== engine.OUT_OF_NODES || j === 0) throw error;
        engine.collect([world.root, on, off]);
        world.step(j - 1);
        world.step(j - 1);
      }
    },
    rasterize: (...args) => engine.rasterize(world.root, ...args),
    stats: engine.stats,
  };
  return world;
}
