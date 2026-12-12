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
      json: async () => (String(url).includes("/pulls?state=closed") ? pulls : []),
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

const pull = (ref, repo) => ({
  number: 7,
  title: "t",
  html_url: "u",
  created_at: "2026-12-09T10:00:00Z",
  merged_at: "2026-12-09T10:12:00Z",
  head: { ref, repo: { full_name: repo } },
});

test("a merged loop pull request links the issue it built, after the duration", async () => {
  const rows = await run([pull("loop/issue-153", "dioletone/portfolio")]);
  const cell = rows[0].children[1];
  assert.equal(cell.children[1].textContent, " · 12 min");
  assert.equal(cell.children[2], " · for ");
  assert.equal(cell.children[3].textContent, "#153");
  assert.equal(cell.children[3].href, "https://github.com/dioletone/portfolio/issues/153");
});

test("other branches and forks get no issue link", async () => {
  for (const p of [pull("feature/x", "dioletone/portfolio"), pull("loop/issue-153", "someone/portfolio")]) {
    const rows = await run([p]);
    assert.equal(rows[0].children[1].children.length, 2);
  }
});

test("a cached entry without an issue renders without a link", async () => {
  const cached = {
    at: Date.now(),
    data: { items: [{ number: 1, title: "old", url: "u", merged: "2026-12-09T10:12:00Z" }], full: false },
  };
  const storage = { getItem: (k) => (k === "gh:" + QUERY ? JSON.stringify(cached) : null), setItem() {} };
  const rows = await run([], storage);
  assert.equal(rows[0].children[1].tag, "a");
});

test("an issue link shows without a duration", async () => {
  const cached = {
    at: Date.now(),
    data: { items: [{ number: 1, title: "x", url: "u", merged: "2026-12-09T10:12:00Z", issue: 5 }], full: false },
  };
  const storage = { getItem: (k) => (k === "gh:" + QUERY ? JSON.stringify(cached) : null), setItem() {} };
  const rows = await run([], storage);
  assert.equal(rows[0].children[1].children[2].textContent, "#5");
});
