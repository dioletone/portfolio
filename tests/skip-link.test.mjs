import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const css = read("style.css");

for (const page of ["index.html", "404.html"]) {
  const html = read(page);
  const body = html.slice(html.indexOf("<body>") + 6);

  test(`${page}: first focusable element in body is the skip link to #content`, () => {
    const first = body.match(/<(a|button|input|select|textarea)\b[^>]*>([^<]*)/);
    assert.ok(first);
    assert.equal(first[1], "a");
    assert.match(first[0], /href="#content"/);
    assert.match(first[0], /class="skip-link"/);
    assert.equal(first[2], "Skip to content");
  });

  test(`${page}: <main id="content"> exists and is programmatically focusable`, () => {
    const main = html.match(/<main\b[^>]*>/);
    assert.ok(main);
    assert.match(main[0], /id="content"/);
    assert.match(main[0], /tabindex="-1"/);
  });
}

test("skip link is hidden off-screen, not display:none", () => {
  const rule = css.match(/\.skip-link\s*\{[^}]*\}/);
  assert.ok(rule);
  assert.ok(!/display\s*:\s*none/.test(rule[0]));
  assert.match(rule[0], /-999px/);
});

// 404.html inlines its CSS, so its copy must not drift from style.css.
test("404.html inline skip link rules match style.css", () => {
  const style = read("404.html").match(/<style>([\s\S]*?)<\/style>/)[1];
  for (const selector of [/\.skip-link \{[^}]*\}/, /\.skip-link:focus \{[^}]*\}/, /#content:focus \{[^}]*\}/]) {
    const source = css.match(selector);
    assert.ok(source);
    assert.equal(style.match(selector)?.[0], source[0]);
  }
});

test("404.html href rewrite leaves the skip link alone outside /portfolio/", () => {
  const html = read("404.html");
  const els = [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => ({
    href,
    getAttribute() { return this.href; },
    setAttribute(_, value) { this.href = value; },
  }));
  const skip = els.find((el) => el.href === "#content");
  assert.ok(skip);
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    location: { pathname: "/missing" },
    document: {
      querySelectorAll(selector) {
        const prefix = selector.match(/^\[href\^="([^"]+)"\]$/)[1];
        return els.filter((el) => el.href.startsWith(prefix));
      },
    },
  });
  assert.equal(skip.href, "#content");
});
