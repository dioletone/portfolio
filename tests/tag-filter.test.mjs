import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));

// Just enough DOM for render() and applyTag(); there is no DOM library in this repo.
class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, dataset: {}, listeners: {}, hidden: false });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  click() { this.listeners.click(); }
  *walk() {
    yield this;
    for (const child of this.children) if (child instanceof Node) yield* child.walk();
  }
}

// Runs app.js on a fake page; fetch never settles, so the test calls render() itself.
function page(href = "https://example.test/portfolio/", list = projects) {
  const byId = new Map(
    ["projects", "tag-filter", "project-count", "stat-projects", "filter-status"].map((id) => [id, new Node("div")])
  );
  byId.get("filter-status").textContent = "";
  const all = () => [...byId.values()].flatMap((n) => [...n.walk()]);
  const location = { href, get search() { return new URL(this.href).search; } };
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    URL,
    URLSearchParams,
    sessionStorage: undefined,
    location,
    history: { state: null, replaceState: (state, title, url) => { location.href = String(url); } },
    document: {
      createElement: (tag) => new Node(tag),
      createElementNS: (ns, tag) => new Node(tag),
      getElementById: (id) => byId.get(id) ?? all().find((n) => n.id === id),
      querySelectorAll: () => all().filter((n) => n.tag === "button" && n.className === "tag"),
    },
  });
  vm.runInContext(source, context);
  context.render(list);

  const buttons = byId.get("tag-filter").children;
  const cards = byId.get("projects").children.filter((n) => n.className === "project");
  return {
    context,
    location,
    buttons,
    cards,
    button: (label) => buttons.find((b) => (b.dataset.tag ?? "All") === label && b.tag === "button"),
    shown: () => cards.filter((c) => !c.hidden).map((c) => [...c.walk()].find((n) => n.tag === "h3").children[0].textContent),
    pressed: () => buttons.filter((b) => b.attributes["aria-pressed"] === "true").map((b) => b.dataset.tag ?? "All"),
    count: () => byId.get("project-count").textContent,
    status: () => byId.get("filter-status").textContent,
    empty: () => context.document.getElementById("projects-empty"),
  };
}

test("filter row is All plus the sorted union of tags", () => {
  const p = page();
  const union = [...new Set(projects.flatMap((x) => x.tags))].sort();
  assert.deepEqual(p.buttons.map((b) => b.dataset.tag ?? "All"), ["All", ...union]);
  assert.ok(p.buttons.every((b) => b.tag === "button" && b.type === "button"));
  assert.deepEqual(p.pressed(), ["All"]);
  assert.equal(p.count(), "(" + projects.length + ")");
  assert.equal(p.empty().hidden, true);
});

test("clicking a tag filters the cards, heading count and URL; All restores", () => {
  const p = page("https://example.test/portfolio/?x=1#work");
  p.button("hooks").click();
  assert.deepEqual(p.shown(), ["Claude Code harness"]);
  assert.equal(p.count(), "(1)");
  assert.deepEqual(p.pressed(), ["hooks"]);
  assert.equal(p.location.href, "https://example.test/portfolio/?x=1&tag=hooks#work");
  p.button("All").click();
  assert.equal(p.shown().length, projects.length);
  assert.equal(p.location.href, "https://example.test/portfolio/?x=1#work");
});

test("pressing the active tag again returns to All", () => {
  const p = page();
  p.button("hooks").click();
  p.button("hooks").click();
  assert.deepEqual(p.pressed(), ["All"]);
  assert.equal(p.shown().length, projects.length);
});

test("a tag chip inside a card applies the same filter", () => {
  const p = page();
  const chip = p.cards.flatMap((c) => [...c.walk()]).find((n) => n.tag === "button" && n.textContent === "hooks");
  chip.click();
  assert.deepEqual(p.shown(), ["Claude Code harness"]);
  assert.deepEqual(p.pressed(), ["hooks"]);
  assert.equal(chip.attributes["aria-pressed"], "true");
});

test("?tag= pre-filters; an unknown tag falls back to All and is dropped from the URL", () => {
  const known = page("https://example.test/?tag=html");
  assert.deepEqual(known.shown(), ["portfolio"]);
  assert.deepEqual(known.pressed(), ["html"]);
  const unknown = page("https://example.test/?tag=nope#work");
  assert.deepEqual(unknown.pressed(), ["All"]);
  assert.equal(unknown.shown().length, projects.length);
  assert.equal(unknown.location.href, "https://example.test/#work");
});

test("a project tag spelled All is distinct from the All button", () => {
  const p = page(undefined, [{ ...projects[0], tags: ["All"] }, { ...projects[1], tags: [] }]);
  p.buttons[1].click();
  assert.equal(p.count(), "(1)");
  assert.equal(p.buttons[0].attributes["aria-pressed"], "false");
});

test("an empty result shows the empty message", () => {
  const p = page();
  p.context.applyTag("no-such-tag");
  assert.equal(p.count(), "(0)");
  assert.equal(p.empty().hidden, false);
  assert.equal(p.empty().className, "empty");
});

test("property: tagUnion is sorted, unique and complete; every listed tag matches a project", () => {
  const { context } = page();
  const words = ["a", "b", "c", "html", "CSS", "é", "x y", "&", "__proto__"];
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 500; run++) {
    const list = Array.from({ length: random(6) }, () => ({
      tags: Array.from({ length: random(5) }, () => words[random(words.length)]),
    }));
    const union = [...context.tagUnion(list)];
    assert.deepEqual(union, [...new Set(union)].sort());
    assert.deepEqual(new Set(union), new Set(list.flatMap((p) => p.tags)));
    for (const tag of union) {
      assert.ok(list.some((p) => context.hasTag(p, tag)));
      assert.equal(context.resolveTag(tag, union), tag);
    }
    assert.ok(list.every((p) => context.hasTag(p, null)));
    assert.equal(context.resolveTag("missing", union), null);
  }
});

test("filter buttons show per-tag counts; card chips stay bare", () => {
  const p = page();
  const n = (tag) => projects.filter((x) => x.tags.includes(tag)).length;
  assert.equal(p.buttons[0].textContent, "All " + projects.length);
  assert.equal(p.buttons[0].attributes["aria-label"], "All, " + projects.length + " projects");
  for (const b of p.buttons.slice(1)) {
    const tag = b.dataset.tag;
    assert.equal(b.textContent, tag + " " + n(tag));
    assert.equal(b.attributes["aria-label"], tag + ", " + n(tag) + (n(tag) === 1 ? " project" : " projects"));
  }
  const chips = p.cards.flatMap((c) => [...c.walk()]).filter((x) => x.tag === "button" && x.className !== "copy-link");
  assert.ok(chips.length > 0);
  assert.ok(chips.every((c) => c.textContent === c.dataset.tag && !("aria-label" in c.attributes)));
});

test("pressing a tag announces the visible count; releasing it announces all", () => {
  const p = page();
  p.button("html").click();
  assert.equal(p.status(), "1 project tagged html");
  p.button("html").click();
  assert.equal(p.status(), projects.length + " projects shown");
});

test("page load announces nothing, with or without ?tag", () => {
  assert.equal(page().status(), "");
  assert.equal(page("https://example.test/?tag=html").status(), "");
  assert.equal(page("https://example.test/?tag=nope").status(), "");
});

test("the status region is in #work, empty and visually hidden but still exposed", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const work = html.slice(html.indexOf('<section id="work"'), html.indexOf('<section id="how"'));
  assert.match(work, /<p id="filter-status" class="visually-hidden" role="status"><\/p>/);
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  const rule = css.match(/\.visually-hidden\s*\{[^}]*\}/);
  assert.ok(rule);
  assert.doesNotMatch(rule[0], /display\s*:\s*none|visibility\s*:\s*hidden/);
});

test("property: filterStatus leads with the count, pluralises, and names the tag", () => {
  const { context } = page();
  for (let count = 0; count < 200; count++) {
    const noun = count === 1 ? "project" : "projects";
    assert.equal(context.filterStatus(count, null), `${count} ${noun} shown`);
    for (const tag of ["html", "x y", "é", "&"]) {
      assert.equal(context.filterStatus(count, tag), `${count} ${noun} tagged ${tag}`);
    }
  }
});
