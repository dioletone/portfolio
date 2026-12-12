import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));
const HARNESS = "project-claude-code-harness";

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, dataset: {}, handlers: {}, hidden: false, textContent: "" });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  scrollIntoView() {}
  *walk() {
    yield this;
    for (const child of this.children) if (child instanceof Node) yield* child.walk();
  }
}

function page(href, clipboard) {
  const byId = new Map(
    ["projects", "tag-filter", "project-count", "stat-projects", "filter-status"].map((id) => [id, new Node("div")])
  );
  const all = () => [...byId.values()].flatMap((n) => [...n.walk()]);
  const location = { href, get search() { return new URL(this.href).search; }, get hash() { return new URL(this.href).hash; }, replace() {} };
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    URL,
    URLSearchParams,
    sessionStorage: undefined,
    location,
    navigator: { clipboard },
    history: { state: null, replaceState: () => {} },
    document: {
      createElement: (tag) => new Node(tag),
      createElementNS: (ns, tag) => new Node(tag),
      getElementById: (id) => byId.get(id) ?? all().find((n) => n.id === id),
      querySelectorAll: () => all().filter((n) => n.tag === "button" && n.className === "tag"),
    },
  });
  vm.runInContext(source, context);
  context.render(projects);
  const cards = byId.get("projects").children.filter((n) => n.className === "project");
  const card = cards.find((c) => c.id === HARNESS);
  const button = [...card.walk()].find((n) => n.className === "copy-link");
  return { button, status: byId.get("filter-status"), cards };
}

test("button is a type=button named for the project", () => {
  const { button } = page("https://example.test/", { writeText: async () => {} });
  assert.equal(button.tag, "button");
  assert.equal(button.attributes.type, "button");
  assert.equal(button.attributes["aria-label"], "Copy link to Claude Code harness");
  assert.equal(button.textContent, "Copy link");
});

test("every card has one copy button", () => {
  const { cards } = page("https://example.test/", { writeText: async () => {} });
  for (const c of cards) assert.equal([...c.walk()].filter((n) => n.className === "copy-link").length, 1);
});

test("copies the page URL with the card id, keeping ?tag=", async () => {
  const written = [];
  const { button, status } = page("https://example.test/?tag=ai#project-other", { writeText: async (t) => { written.push(t); } });
  await button.handlers.click();
  assert.deepEqual(written, ["https://example.test/?tag=ai#" + HARNESS]);
  assert.equal(status.textContent, "Link copied");
});

test("copies a plain URL when there is no query or hash", async () => {
  const written = [];
  const { button } = page("https://example.test/", { writeText: async (t) => { written.push(t); } });
  await button.handlers.click();
  assert.deepEqual(written, ["https://example.test/#" + HARNESS]);
});

test("reports failure when writeText rejects", async () => {
  const { button, status } = page("https://example.test/", { writeText: async () => { throw new Error("denied"); } });
  await button.handlers.click();
  assert.equal(status.textContent, "Could not copy the link");
});

test("reports failure when navigator.clipboard is missing", async () => {
  const { button, status } = page("https://example.test/", undefined);
  await button.handlers.click();
  assert.equal(status.textContent, "Could not copy the link");
});
