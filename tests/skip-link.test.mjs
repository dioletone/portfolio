import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const body = html.slice(html.indexOf("<body>") + 6);

test("first focusable element in body is the skip link to #content", () => {
  const first = body.match(/<(a|button|input|select|textarea)\b[^>]*>/);
  assert.ok(first);
  assert.match(first[0], /^<a\b/);
  assert.match(first[0], /href="#content"/);
});

test('<main id="content"> exists and is programmatically focusable', () => {
  const main = html.match(/<main\b[^>]*>/);
  assert.ok(main);
  assert.match(main[0], /id="content"/);
  assert.match(main[0], /tabindex="-1"/);
});

test("skip link is hidden off-screen, not display:none", () => {
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  const rule = css.match(/\.skip-link\s*\{[^}]*\}/);
  assert.ok(rule);
  assert.ok(!/display\s*:\s*none/.test(rule[0]));
  assert.match(rule[0], /-999px/);
});
