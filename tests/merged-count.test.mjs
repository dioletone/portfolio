import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const SEARCH = "search/issues?q=repo%3Adioletone%2Fportfolio%20is%3Apr%20is%3Amerged&per_page=1";
const KEY = "gh:" + SEARCH;

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  addEventListener() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

const pr = (n) => ({ number: n, title: "t" + n, html_url: "u", merged_at: "2026-12-06T09:30:00Z" });

async function run({ search, pulls = [pr(1)], pullsFail = false, storage = new Map() }) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  getById("stat-merged").textContent = "—";
  getById("stats-note").hidden = true;
  const urls = [];
  const context = vm.createContext({
    fetch: async (url) => {
      urls.push(String(url));
      if (String(url).includes("is%3Apr")) return search();
      if (String(url).includes("/search/issues")) return { ok: true, json: async () => ({ total_count: 1 }) };
      if (String(url).includes("/pulls?")) return pullsFail ? { ok: false, status: 500 } : { ok: true, json: async () => pulls };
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
  return { urls, storage, stat: getById("stat-merged"), note: getById("stats-note") };
}

const ok = (raw) => async () => ({ ok: true, json: async () => raw });
const failing = async () => ({ ok: false, status: 403 });
const entry = (minutesAgo, total) => JSON.stringify({ at: NOW - minutesAgo * MINUTE, data: { total } });

test("shows the exact total_count with no plus", async () => {
  const full = Array.from({ length: 50 }, (_, i) => pr(i + 1));
  const app = await run({ search: ok({ total_count: 120, items: [{}] }), pulls: full });
  assert.equal(app.stat.children[0].textContent, "120");
  assert.ok(app.urls.some((u) => u === "https://api.github.com/" + SEARCH));
  assert.deepEqual(JSON.parse(app.storage.get(KEY)), { at: NOW, data: { total: 120 } });
});

test("a failed search uses an expired cached count and the stale note", async () => {
  const app = await run({ search: failing, storage: new Map([[KEY, entry(25, 99)]]) });
  assert.equal(app.stat.children[0].textContent, "99");
  assert.match(app.note.textContent, /^Showing cached GitHub data from 25 minutes ago; it may be out of date\.$/);
});

test("a failed search with nothing cached falls back to the pulls count", async () => {
  const app = await run({ search: failing, pulls: [pr(1), pr(2)] });
  assert.equal(app.stat.children[0].textContent, "2");
});

test("the fallback gets a plus when the pulls page is full", async () => {
  const full = Array.from({ length: 50 }, (_, i) => pr(i + 1));
  const app = await run({ search: failing, pulls: full });
  assert.equal(app.stat.children[0].textContent, "50+");
});

const MERGED_HREF = "https://github.com/dioletone/portfolio/pulls?q=is%3Apr+is%3Amerged";

test("the merged count links to the merged pull requests search, exact or fallback", async () => {
  const exact = await run({ search: ok({ total_count: 7, items: [{}] }) });
  assert.equal(exact.stat.children.length, 1);
  assert.equal(exact.stat.children[0].tag, "a");
  assert.equal(exact.stat.children[0].href, MERGED_HREF);
  const full = Array.from({ length: 50 }, (_, i) => pr(i + 1));
  const fallback = await run({ search: failing, pulls: full });
  assert.equal(fallback.stat.children[0].textContent, "50+");
  assert.equal(fallback.stat.children[0].href, MERGED_HREF);
});

test("when both merged requests fail the stat stays a plain dash with no link", async () => {
  const app = await run({ search: failing, pullsFail: true });
  assert.equal(app.stat.textContent, "—");
  assert.equal(app.stat.children.length, 0);
});
