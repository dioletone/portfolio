import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Runs app.js with a stub fetch; pulls requests get `pulls`, everything else an empty list.
async function run(pulls) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) =>
      String(url).includes("/pulls?")
        ? pulls instanceof Error ? { ok: false, status: 500 } : { ok: true, json: async () => pulls }
        : { ok: true, json: async () => [] },
    AbortSignal,
    sessionStorage: undefined,
    document: { createElement: (tag) => new Node(tag), getElementById: getById },
  });
  vm.runInContext("Date.now = () => " + NOW, context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById("stat-last");
}

test("last merge shows relative time with exact date and datetime", async () => {
  const stat = await run([
    { title: "old", html_url: "u1", merged_at: "2026-12-01T08:00:00Z" },
    { title: "new", html_url: "u2", merged_at: "2026-12-06T09:30:00Z" },
    { title: "closed", html_url: "u3", merged_at: null },
  ]);
  assert.equal(stat.children.length, 1);
  const time = stat.children[0];
  assert.equal(time.tag, "time");
  assert.equal(time.dateTime, "2026-12-06T09:30:00Z");
  assert.equal(time.textContent, "3 days ago");
  assert.equal(time.title, "6 Dec 2026");
});

test("last merge has no time element when there are no merged PRs", async () => {
  const stat = await run([{ title: "closed", html_url: "u", merged_at: null }]);
  assert.equal(stat.children.length, 0);
});

test("last merge has no time element when the request fails", async () => {
  const stat = await run(new Error("x"));
  assert.equal(stat.children.length, 0);
});
