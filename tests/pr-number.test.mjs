import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const QUERY = "pulls?state=closed&sort=updated&direction=desc&per_page=50";

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

async function run(pulls, storage) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) => ({
      ok: true,
      json: async () => (String(url).includes("/pulls?") ? pulls : []),
    }),
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    sessionStorage: storage,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById("activity-list").children;
}

test("each activity row shows #<number> inside the link before the title", async () => {
  const rows = await run([{ number: 34, title: "fix thing", html_url: "u", merged_at: "2026-12-06T09:30:00Z" }]);
  const link = rows[0].children[1];
  assert.equal(link.tag, "a");
  assert.equal(link.href, "u");
  assert.equal(link.children[0].className, "pr-number");
  assert.equal(link.children[0].textContent, "#34");
  assert.equal(link.children.at(-1), "fix thing");
});

test("cached data without a number renders without one", async () => {
  const cached = {
    at: Date.now(),
    data: { items: [{ title: "old", url: "u", merged: "2026-12-06T09:30:00Z" }], full: false },
  };
  const storage = { getItem: (k) => (k === "gh:" + QUERY ? JSON.stringify(cached) : null), setItem() {} };
  const rows = await run([], storage);
  const link = rows[0].children[1];
  assert.deepEqual(link.children, ["old"]);
});
