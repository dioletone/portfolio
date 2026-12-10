import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const source = read("app.js");
const IDS = ["work", "how", "activity", "upnext"];

// Runs app.js; with `observe` false the runtime has no IntersectionObserver.
function run({ observe = true } = {}) {
  const links = IDS.map((id) => {
    const attributes = new Map([["href", "#" + id]]);
    return {
      attributes,
      getAttribute: (name) => attributes.get(name),
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: (name) => attributes.delete(name),
    };
  });
  const sections = new Map(IDS.map((id) => [id, { id }]));
  const observed = [];
  let callback;
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    sessionStorage: undefined,
    document: { querySelectorAll: () => links, getElementById: (id) => sections.get(id) },
    ...(observe && {
      IntersectionObserver: class {
        constructor(fn) { callback = fn; }
        observe(target) { observed.push(target.id); }
      },
    }),
  });
  vm.runInContext(source, context);
  // `visible` maps a section id to [visible height, visible ratio]; only those entries are reported.
  const scroll = (visible) => callback(Object.entries(visible).map(([id, [height, ratio]]) =>
    ({ target: sections.get(id), intersectionRect: { height }, intersectionRatio: ratio })));
  const marked = () => IDS.filter((_, i) => links[i].attributes.has("aria-current"));
  return { links, observed, scroll, marked };
}

test("observes every in-page nav section", () => {
  assert.deepEqual(run().observed, IDS);
});

test("only the section filling most of the viewport is marked, as the current location", () => {
  const { links, scroll, marked } = run();
  scroll({ work: [0, 0], how: [100, 0.4], activity: [600, 0.8], upnext: [0, 0] });
  assert.deepEqual(marked(), ["activity"]);
  assert.equal(links[2].attributes.get("aria-current"), "location");
});

test("scrolling back to the top moves the mark to Projects", () => {
  const { scroll, marked } = run();
  scroll({ work: [0, 0], how: [0, 0], activity: [700, 0.9], upnext: [50, 0.1] });
  // Only changed sections are reported.
  scroll({ activity: [0, 0], upnext: [0, 0] });
  assert.deepEqual(marked(), []);
  scroll({ work: [400, 0.3] });
  assert.deepEqual(marked(), ["work"]);
});

test("a fully shown last section wins at the bottom of the page, but not while Projects shows", () => {
  const { scroll, marked } = run();
  scroll({ work: [0, 0], how: [0, 0], activity: [500, 0.6], upnext: [300, 1] });
  assert.deepEqual(marked(), ["upnext"]);
  scroll({ work: [500, 0.9], activity: [0, 0] });
  assert.deepEqual(marked(), ["work"]);
});

test("without IntersectionObserver app.js runs and marks nothing", () => {
  assert.deepEqual(run({ observe: false }).marked(), []);
});

test("the stylesheet underlines the current link", () => {
  assert.match(read("style.css"), /\.site-header nav a\[aria-current\]\s*\{\s*text-decoration: underline;/);
});
