import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("index.html has exactly one canonical link equal to og:url", () => {
  const html = read("index.html");
  const links = [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"\s*>/g)];
  assert.equal(links.length, 1);
  assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
  const og = html.match(/<meta property="og:url" content="([^"]+)"/);
  assert.ok(og);
  assert.equal(links[0][1], og[1]);
});

test("404.html has no canonical link", () => {
  assert.ok(!/canonical/i.test(read("404.html")));
});

test("404.html head has exactly one robots noindex meta", () => {
  const html = read("404.html");
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
  const metas = [...head.matchAll(/<meta\s+name="robots"\s+content="noindex"\s*>/g)];
  assert.equal(metas.length, 1);
  assert.equal((head.match(/name="robots"/g) || []).length, 1);
});

test("index.html has no robots noindex meta", () => {
  assert.ok(!/name="robots"|noindex/i.test(read("index.html")));
});
