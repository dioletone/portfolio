import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../404.html", import.meta.url), "utf8");
const nav = html.match(/<nav aria-label="Main">[\s\S]*?<\/nav>/)[0];
const links = [...nav.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);

const expected = [
  ["Projects", "/portfolio/#work"],
  ["How it works", "/portfolio/#how"],
  ["Activity", "/portfolio/#activity"],
  ["Up next", "/portfolio/#upnext"],
  ["GitHub", "https://github.com/dioletone/portfolio"],
];

// Runs the page's inline script against stub elements and returns the resulting hrefs.
function hrefsAt(pathname) {
  const els = links.map(([, href]) => ({
    href,
    getAttribute: () => href,
    setAttribute(_, value) { this.href = value; },
  }));
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    location: { pathname },
    document: { querySelectorAll: () => els.filter((el) => el.href.startsWith("/portfolio/")) },
  });
  return els.map((el) => el.href);
}

test("404 nav lists links in order with their hrefs", () => {
  assert.deepEqual(links, expected);
});

test("404 nav hrefs keep the prefix under /portfolio/", () => {
  assert.deepEqual(hrefsAt("/portfolio/missing"), expected.map((l) => l[1]));
});

test("404 nav hrefs are rewritten to the root elsewhere", () => {
  assert.deepEqual(hrefsAt("/missing"), ["/#work", "/#how", "/#activity", "/#upnext", expected[4][1]]);
});
