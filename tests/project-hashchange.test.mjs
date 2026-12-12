import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));
const HARNESS = "project-claude-code-harness";

class Node {
  constructor(tag, scrolled) {
    Object.assign(this, { tag, scrolled, children: [], attributes: {}, dataset: {}, hidden: false });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener() {}
  scrollIntoView() { this.scrolled.push(this.id); }
  *walk() {
    yield this;
    for (const child of this.children) if (child instanceof Node) yield* child.walk();
  }
}

// Runs app.js on a fake page, renders, then lets the test change the hash and fire hashchange.
function page(href) {
  const scrolled = [];
  const listeners = {};
  const node = (tag) => new Node(tag, scrolled);
  const byId = new Map(
    ["projects", "tag-filter", "project-count", "stat-projects", "filter-status"].map((id) => [id, node("div")])
  );
  const all = () => [...byId.values()].flatMap((n) => [...n.walk()]);
  const location = {
    href,
    get search() { return new URL(location.href).search; },
    get hash() { return new URL(location.href).hash; },
    replace() {},
  };
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    URL,
    URLSearchParams,
    sessionStorage: undefined,
    location,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    history: { state: null, replaceState: (state, title, next) => { location.href = String(next); } },
    document: {
      createElement: node,
      createElementNS: (ns, tag) => node(tag),
      getElementById: (id) => byId.get(id) ?? all().find((n) => n.id === id),
      querySelectorAll: () => all().filter((n) => n.tag === "button" && n.className === "tag"),
    },
  });
  vm.runInContext(source, context);
  context.render(projects);
  const cards = byId.get("projects").children.filter((n) => n.className === "project");
  scrolled.length = 0;
  return {
    location,
    scrolled,
    shown: () => cards.filter((c) => !c.hidden).map((c) => c.id),
    pressed: () =>
      byId.get("tag-filter").children.filter((b) => b.attributes["aria-pressed"] === "true").map((b) => b.dataset.tag ?? "All"),
    go(hash) {
      location.href = location.href.split("#")[0] + hash;
      listeners.hashchange();
    },
  };
}

test("a linked card hidden by the tag filter is revealed, and ?tag is dropped", () => {
  const p = page("https://example.test/?tag=html");
  assert.ok(!p.shown().includes(HARNESS));
  p.go("#" + HARNESS);
  assert.deepEqual(p.pressed(), ["All"]);
  assert.ok(p.shown().includes(HARNESS));
  assert.equal(p.shown().length, projects.length);
  assert.deepEqual(p.scrolled, [HARNESS]);
  assert.equal(p.location.href, "https://example.test/#" + HARNESS);
});

test("a linked card already visible keeps the active tag", () => {
  const p = page("https://example.test/?tag=hooks");
  p.go("#" + HARNESS);
  assert.deepEqual(p.pressed(), ["hooks"]);
  assert.deepEqual(p.shown(), [HARNESS]);
  assert.equal(p.location.href, "https://example.test/?tag=hooks#" + HARNESS);
});

test("a hash naming no card or a malformed escape changes nothing", () => {
  for (const hash of ["", "#", "#activity", "#project-nope", "#%E0%A4%A"]) {
    const p = page("https://example.test/?tag=html");
    p.go(hash);
    assert.deepEqual(p.scrolled, [], hash);
    assert.deepEqual(p.pressed(), ["html"], hash);
    assert.equal(p.location.href, "https://example.test/?tag=html" + hash, hash);
  }
});
