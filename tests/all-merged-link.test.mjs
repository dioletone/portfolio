import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const HREF = "https://github.com/dioletone/portfolio/pulls?q=is%3Apr+is%3Amerged";

test("all-merged link follows #activity-list and matches the noscript href", () => {
  const re = /<\/ol>\s*<p class="all-merged"><a href="([^"]+)">All merged pull requests →<\/a><\/p>/;
  const m = html.match(re);
  assert.ok(m, "link directly after the list");
  assert.equal(m[1], HREF);
  assert.ok(html.includes(`<noscript><p>Enable JavaScript to see activity, or read the <a href="${HREF}">`));
});
