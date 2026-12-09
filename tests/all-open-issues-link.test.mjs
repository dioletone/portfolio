import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const HREF = "https://github.com/dioletone/portfolio/issues?q=is%3Aissue+is%3Aopen";

test("#upnext has exactly one All open issues link, right after the list", () => {
  const section = html.match(/<section id="upnext"[\s\S]*?<\/section>/);
  assert.ok(section, "upnext section");
  assert.equal(section[0].split("All open issues").length - 1, 1);
  const re = /<\/ol>\s*<p class="all-merged"><a href="([^"]+)">All open issues →<\/a><\/p>/;
  const m = section[0].match(re);
  assert.ok(m, "link directly after #upnext-list");
  assert.equal(m[1], HREF);
});
