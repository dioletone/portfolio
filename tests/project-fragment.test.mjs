import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));
const HARNESS = "project-claude-code-harness";

// Just enough DOM for render(); `scrolled` records the id of every node scrolled into view.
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

// Runs app.js on a fake page; fetch never settles, so the test calls render() itself.
function page(href = "https://example.test/", list = projects) {
  const scrolled = [];
  const replaced = [];
  const node = (tag) => new Node(tag, scrolled);
  const byId = new Map(
    ["projects", "tag-filter", "project-count", "stat-projects", "filter-status"].map((id) => [id, node("div")])
  );
  const all = () => [...byId.values()].flatMap((n) => [...n.walk()]);
  const url = () => new URL(location.href);
  const location = {
    href,
    get search() { return url().search; },
    get hash() { return url().hash; },
    replace: (next) => replaced.push(String(next)),
  };
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    URL,
    URLSearchParams,
    sessionStorage: undefined,
    location,
    history: { state: null, replaceState: (state, title, next) => { location.href = String(next); } },
    document: {
      createElement: node,
      createElementNS: (ns, tag) => node(tag),
      getElementById: (id) => byId.get(id) ?? all().find((n) => n.id === id),
      querySelectorAll: () => all().filter((n) => n.tag === "button" && n.className === "tag"),
    },
  });
  vm.runInContext(source, context);
  context.render(list);

  const cards = byId.get("projects").children.filter((n) => n.className === "project");
  return {
    context,
    location,
    scrolled,
    replaced,
    cards,
    shown: () => cards.filter((c) => !c.hidden).map((c) => c.id),
    pressed: () =>
      byId.get("tag-filter").children.filter((b) => b.attributes["aria-pressed"] === "true").map((b) => b.dataset.tag ?? "All"),
  };
}

test("projectId slugs the name", () => {
  const { context } = page();
  const cases = {
    "Claude Code harness": HARNESS,
    portfolio: "project-portfolio",
    "  --Foo__ & Bar 2.0!  ": "project-foo-bar-2-0",
    "Nhật ký": "project-nhật-ký",
    ["Nhật ký".normalize("NFD")]: "project-nhật-ký",
  };
  for (const [name, id] of Object.entries(cases)) assert.equal(context.projectId(name), id);
});

test("property: projectId is prefixed, has no stray dashes or spaces, and ignores outer punctuation", () => {
  const { context } = page();
  const chars = ["a", "Z", "7", " ", "-", "_", ".", "#", "%", "é", "ữ"];
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 500; run++) {
    const name = Array.from({ length: random(12) }, () => chars[random(chars.length)]).join("");
    const id = context.projectId(name);
    assert.match(id, /^project-([a-z0-9éữ]+(-[a-z0-9éữ]+)*)?$/);
    assert.equal(context.projectId(" #" + name + "!- "), id);
  }
});

test("each card has the id and its heading name links to it", () => {
  const p = page();
  assert.deepEqual(p.cards.map((c) => c.id).sort(), ["project-claude-code-harness", "project-portfolio"]);
  for (const card of p.cards) {
    const heading = [...card.walk()].find((n) => n.tag === "h3");
    assert.equal(heading.children.length, 1);
    const link = heading.children[0];
    assert.equal(link.tag, "a");
    assert.equal(link.href, "#" + card.id);
    assert.equal(p.context.projectId(link.textContent), card.id);
  }
});

test("a fragment naming a card scrolls that card, and only it, into view", () => {
  const p = page("https://example.test/#" + HARNESS);
  assert.deepEqual(p.scrolled, [HARNESS]);
  assert.deepEqual(p.pressed(), ["All"]);
});

test("a percent-encoded fragment finds a non-ASCII name", () => {
  const p = page("https://example.test/#" + encodeURIComponent("project-nhật-ký"), [{ ...projects[0], name: "Nhật ký" }]);
  assert.deepEqual(p.scrolled, ["project-nhật-ký"]);
});

test("?tag= that hides the named card falls back to All, keeping the fragment", () => {
  const p = page("https://example.test/?tag=html#" + HARNESS);
  assert.deepEqual(p.pressed(), ["All"]);
  assert.equal(p.shown().length, projects.length);
  assert.equal(p.location.href, "https://example.test/#" + HARNESS);
  assert.deepEqual(p.scrolled, [HARNESS]);
});

test("?tag= that includes the named card stays applied", () => {
  const p = page("https://example.test/?tag=hooks#" + HARNESS);
  assert.deepEqual(p.pressed(), ["hooks"]);
  assert.deepEqual(p.shown(), [HARNESS]);
  assert.equal(p.location.href, "https://example.test/?tag=hooks#" + HARNESS);
  assert.deepEqual(p.scrolled, [HARNESS]);
});

test("a fragment naming no card scrolls and changes nothing", () => {
  for (const hash of ["", "#", "#activity", "#project-nope", "#project-count", "#claude-code-harness", "#%E0%A4%A"]) {
    const p = page("https://example.test/?tag=html" + hash);
    assert.deepEqual(p.scrolled, [], hash);
    assert.deepEqual(p.pressed(), ["html"], hash);
    assert.equal(p.location.href, "https://example.test/?tag=html" + hash);
  }
});

// Browsers do not match :target on an element added after load until the fragment is navigated to again.
test("a fragment naming a card is navigated to again, so the card matches :target", () => {
  const url = "https://example.test/#" + HARNESS;
  assert.deepEqual(page(url).replaced, [url]);
  assert.deepEqual(page("https://example.test/?tag=html#" + HARNESS).replaced, [url]);
  for (const hash of ["", "#activity", "#project-nope"]) {
    assert.deepEqual(page("https://example.test/" + hash).replaced, [], hash);
  }
});
