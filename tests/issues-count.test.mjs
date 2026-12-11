import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const SEARCH = "search/issues?q=repo%3Adioletone%2Fportfolio%20is%3Aissue%20is%3Aclosed%20reason%3Acompleted&per_page=1";
const KEY = "gh:" + SEARCH;

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

async function run(searchResponse, storage = new Map()) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  getById("stat-issues").textContent = "—";
  getById("stats-note").hidden = true;
  const urls = [];
  const context = vm.createContext({
    fetch: async (url) => {
      urls.push(String(url));
      if (String(url).includes("is%3Apr")) return { ok: true, json: async () => ({ total_count: 5 }) };
      // The open-issue search succeeds, so the stats note reflects only the closed-issue count.
      if (String(url).includes("is%3Aopen")) return { ok: true, json: async () => ({ total_count: 7 }) };
      if (String(url).includes("/search/issues")) return searchResponse();
      return { ok: true, json: async () => [] };
    },
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    sessionStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, v),
    },
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
  });
  vm.runInContext("Date.now = () => " + NOW, context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { urls, storage, stat: getById("stat-issues"), note: getById("stats-note") };
}

const entry = (minutesAgo, total = 31) =>
  JSON.stringify({ at: NOW - minutesAgo * MINUTE, data: { total } });
const ok = (raw) => async () => ({ ok: true, json: async () => raw });
const rateLimited = async () => ({ ok: false, status: 403 });
const searchCalls = (urls) => urls.filter((u) => u.includes("/search/issues") && u.includes("is%3Aclosed"));

test("shows the exact total_count with no plus and caches it", async () => {
  const app = await run(ok({ total_count: 38, items: [{}] }));
  assert.equal(app.stat.children[0].textContent, "38");
  assert.deepEqual(searchCalls(app.urls), ["https://api.github.com/search/issues?" + SEARCH.split("?")[1]]);
  assert.deepEqual(JSON.parse(app.storage.get(KEY)), { at: NOW, data: { total: 38 } });
});

test("a fresh cached count is shown without a request", async () => {
  const app = await run(rateLimited, new Map([[KEY, entry(5, 31)]]));
  assert.equal(app.stat.children[0].textContent, "31");
  assert.equal(searchCalls(app.urls).length, 0);
});

test("a failed request falls back to an expired cached count with the stale note", async () => {
  const app = await run(rateLimited, new Map([[KEY, entry(25, 31)]]));
  assert.equal(app.stat.children[0].textContent, "31");
  assert.equal(app.note.hidden, false);
  assert.match(app.note.textContent, /^Showing cached GitHub data from 25 minutes ago; it may be out of date\.$/);
});

test("a failed request with nothing cached leaves the dash and shows the unavailable note", async () => {
  const app = await run(rateLimited);
  assert.equal(app.stat.textContent, "—");
  assert.equal(app.note.hidden, false);
  assert.match(app.note.textContent, /^Some GitHub data is unavailable/);
});

test("a response without total_count is treated as a failure", async () => {
  const app = await run(ok({ message: "oops" }));
  assert.equal(app.stat.textContent, "—");
  assert.equal(app.note.hidden, false);
});

test("the closed-issue count links to the closed issues search", async () => {
  const app = await run(async () => ({ ok: true, json: async () => ({ total_count: 4 }) }));
  assert.equal(app.stat.children.length, 1);
  assert.equal(app.stat.children[0].tag, "a");
  assert.equal(app.stat.children[0].textContent, "4");
  assert.equal(app.stat.children[0].href, "https://github.com/dioletone/portfolio/issues?q=is%3Aissue+is%3Aclosed+reason%3Acompleted");
});

test("a failed closed-issue count with nothing cached stays a plain dash with no link", async () => {
  const app = await run(async () => ({ ok: false, status: 403 }));
  assert.equal(app.stat.textContent, "—");
  assert.equal(app.stat.children.length, 0);
});
