# Life in Life

[![Tests](https://github.com/pjorquera/lifeinlife/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/pjorquera/lifeinlife/actions/workflows/test.yml)

Conway's Game of Life (B3/S23) running another Game of Life. Up close you see ordinary cells;
as you zoom out, giant cells appear that are born and die by the same rules.

**[Live demo](https://pjorquera.github.io/lifeinlife/)** (or [start zoomed out](https://pjorquera.github.io/lifeinlife/#world))

![Zooming out from a few cells to a glider made of giant cells](docs/demo.gif)

To run it locally, open `index.html` in your browser. It needs no server and no dependencies.

## Controls

- **Scroll, pinch or `+` / `-`**: zoom in and out. **Drag**: move around.
- **Cells, Metapixel, World** (keys `1`, `2`, `3`): go to each scale.
- **Space**: pause or resume.
- The simulation speeds up as you zoom out; the slider adjusts it relative to that pace.

## How it works

- Each giant cell is an [OTCA metapixel](https://conwaylife.com/wiki/OTCA_metapixel), a
  2048×2048-cell pattern that emulates a single cell. It advances one giant generation every
  35,328 ordinary ones.
- The world is a torus of 16×16 metapixels (32,768×32,768 cells): whatever leaves through one
  edge comes back in through the opposite one.
- `src/engine.js` implements HashLife, which memoizes the evolution of repeated regions and
  jumps thousands of generations at a time. Everything you see is a real cell-by-cell simulation.
- `src/world.js` contains the scenes; to add one, just draw it with `#` and `.`.

## Tests

    deno run --allow-read test/syntax.js
    deno run --allow-read test/check.js

The first checks that the page's scripts compile. The second compares HashLife with a direct
simulation and verifies that the metapixels follow the rules of Life exactly. GitHub Actions
runs both on every push to `main` and on every pull request.

## Credits

The OTCA metapixel is the work of Brice Due (2005-2006). The tiles come from
`metapixel-galaxy.mc`, part of the [Golly](https://golly.sourceforge.io) pattern collection.

## License

This license (also in [LICENSE](LICENSE)) covers the code in this repository. It does not cover the
OTCA metapixel pattern data in `src/metapixel.js`, which is the work of Brice Due, was taken from
Golly's pattern collection and remains subject to its own terms.

MIT License

Copyright (c) 2026 Pedro Jorquera

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
