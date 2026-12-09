import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const nav = html.match(/<nav aria-label="Main">[\s\S]*?<\/nav>/)[0];
const links = [...nav.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);

test("main nav lists links in order", () => {
  assert.deepEqual(links.map((l) => l[0]), ["Projects", "How it works", "Activity", "Up next", "GitHub"]);
  assert.equal(links[2][1], "#activity");
  assert.equal(links[3][1], "#upnext");
});

test("every in-page nav href matches an element id", () => {
  const hrefs = links.map((l) => l[1]).filter((h) => h.startsWith("#"));
  assert.ok(hrefs.length >= 4);
  for (const h of hrefs) assert.match(html, new RegExp(`\\sid="${h.slice(1)}"`), h);
});
