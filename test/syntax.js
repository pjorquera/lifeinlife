// deno run --allow-read test/syntax.js
// Checks that the scripts in index.html exist and compile, separately and together
// (they share the global scope in the page, so a duplicate name would break it).
const root = new URL("../", import.meta.url);
const read = (path) => Deno.readTextFileSync(new URL(path, root));

const html = read("index.html");
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
if (scripts.length === 0) throw new Error("index.html does not load any script");
for (const [, path] of html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) read(path);

const sources = scripts.map(read);
sources.forEach((source, i) => {
  new Function(source);
  console.log("ok  ", scripts[i]);
});
new Function(sources.join("\n"));
console.log("ok   all together");
