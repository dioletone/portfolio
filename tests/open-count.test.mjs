import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const SEARCH = "search/issues?q=repo%3Adioletone%2Fportfolio%20is%3Aissue%20is%3Aopen&per_page=1";
const KEY = "gh:" + SEARCH;

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener() {}
}

const fail = async () => ({ ok: false, status: 500 });
const ok = (body) => async () => ({ ok: true, json: async () => body });
// A full first page that includes one pull request, so the list alone reads "49+".
const page = Array.from({ length: 50 }, (_, i) => ({ number: i + 1, title: "t", html_url: "u", ...(i ? {} : { pull_request: {} }) }));

// The other searches succeed, so the stats note reflects only the open-issue search and the list.
async function run({ search, list = ok(page), storage = new Map() }) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  getById("stats-note").hidden = true;
  const urls = [];
  const context = vm.createContext({
    fetch: async (url) => {
      urls.push(String(url));
      if (String(url).endsWith(SEARCH)) return search();
      if (String(url).includes("/search/")) return ok({ total_count: 5 })();
      if (String(url).includes("/issues?state=open")) return list();
      return ok([])();
    },
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    sessionStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
    },
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
  });
  vm.runInContext("Date.now = () => " + NOW, context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return {
    urls,
    storage,
    count: getById("upnext-count").textContent,
    rows: getById("upnext-list").children,
    note: getById("stats-note"),
  };
}

test("the heading shows the exact total_count with no plus, and caches it", async () => {
  const app = await run({ search: ok({ total_count: 73 }) });
  assert.equal(app.count, "(73)");
  assert.equal(app.rows.length, 6);
  assert.equal(app.note.hidden, true);
  assert.equal(app.urls.filter((u) => u === "https://api.github.com/" + SEARCH).length, 1);
  assert.deepEqual(JSON.parse(app.storage.get(KEY)), { at: NOW, data: { total: 73 } });
});

test("an exact count of zero is shown, not replaced by the list count", async () => {
  assert.equal((await run({ search: ok({ total_count: 0 }) })).count, "(0)");
});

test("a failed search with nothing cached falls back to the list count", async () => {
  for (const search of [fail, ok({ message: "oops" })]) {
    const app = await run({ search });
    assert.equal(app.count, "(49+)");
    assert.equal(app.note.hidden, false);
  }
});

test("a stale cached count is shown and reported", async () => {
  const storage = new Map([[KEY, JSON.stringify({ at: NOW - 25 * MINUTE, data: { total: 61 } })]]);
  const app = await run({ search: fail, storage });
  assert.equal(app.count, "(61)");
  assert.equal(app.note.hidden, false);
  assert.equal(app.note.textContent, "Showing cached GitHub data from 25 minutes ago; it may be out of date.");
});

test("a failed issues list still shows the exact count", async () => {
  const app = await run({ search: ok({ total_count: 12 }), list: fail });
  assert.equal(app.count, "(12)");
  assert.match(app.rows[0].textContent, /Could not load the queue/);
});

test("a failed search and a failed list leave the heading without a count", async () => {
  assert.equal((await run({ search: fail, list: fail })).count, "");
});
