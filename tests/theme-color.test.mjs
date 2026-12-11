import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// Paper colours as declared in a stylesheet: light :root first, then the dark override.
const paper = (css) => [...css.matchAll(/--paper:\s*(#[0-9a-f]{6})/g)].map((m) => m[1]);

for (const page of ["index.html", "404.html"]) {
  test(`${page} head has a theme-color meta per colour scheme`, () => {
    const head = read(page).match(/<head>([\s\S]*?)<\/head>/)[1];
    const metas = [...head.matchAll(/<meta\s+name="theme-color"\s+content="([^"]+)"\s+media="([^"]+)"\s*>/g)];
    assert.deepEqual(metas.map((m) => [m[1], m[2]]), [
      ["#f2f0ea", "(prefers-color-scheme: light)"],
      ["#0f0f0e", "(prefers-color-scheme: dark)"],
    ]);
    assert.equal((head.match(/name="theme-color"/g) || []).length, 2);
  });
}

test("theme-color values match the paper colours in style.css, 404.html and DESIGN.md", () => {
  assert.deepEqual(paper(read("style.css")), ["#f2f0ea", "#0f0f0e"]);
  assert.deepEqual(paper(read("404.html")), ["#f2f0ea", "#0f0f0e"]);
  assert.ok(read("DESIGN.md").includes("Paper #f2f0ea / #0f0f0e"));
});
