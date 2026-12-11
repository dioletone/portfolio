import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const canonical = read("index.html").match(/<link\s+rel="canonical"\s+href="([^"]+)"\s*>/)[1];

test("robots.txt allows all paths and points to the canonical sitemap", () => {
  const lines = read("robots.txt").split("\n").map((l) => l.trim()).filter(Boolean);
  assert.deepEqual(lines, ["User-agent: *", "Allow: /", `Sitemap: ${canonical}sitemap.xml`]);
});

test("sitemap.xml is a urlset whose only loc is the canonical href", () => {
  const urlset = read("sitemap.xml").match(
    /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\s*<url>\s*<loc>([^<&]+)<\/loc>\s*<\/url>\s*<\/urlset>\s*$/,
  );
  assert.ok(urlset, "not a single-url urlset");
  assert.equal(urlset[1], canonical);
});
