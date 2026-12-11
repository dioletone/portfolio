import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-10T12:00:00+07:00");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  // As in the DOM: setting drops the children, reading includes their text.
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() {
    return this.text + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

const merged = (at) => ({
  number: 1, title: "m", html_url: "u", created_at: "2026-12-01T00:00:00Z", merged_at: at, closed_at: at,
});
const abandoned = (at) => ({
  number: 2, title: "x", html_url: "x", created_at: "2026-12-01T00:00:00Z", merged_at: null, closed_at: at,
});

// Runs app.js against a closed-pulls response, or a cached copy of one.
async function run(pulls, storage = new Map()) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const urls = [];
  const context = vm.createContext({
    fetch: async (url) => {
      urls.push(String(url));
      if (String(url).includes("/search/")) return { ok: false, status: 403 };
      const body = String(url).includes("/pulls?state=closed") ? pulls : [];
      return { ok: true, json: async () => body };
    },
    AbortSignal,
    sessionStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
    },
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
  });
  context.__now = NOW;
  vm.runInContext("Date.now = () => globalThis.__now", context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const [bars, , summary, days] = getById("activity-chart").children;
  return {
    urls,
    storage,
    summary: summary.textContent,
    links: summary.children.filter((c) => c.tag === "a").map((a) => [a.href, a.textContent]),
    bars: bars.children.map((bar) => [bar.title, bar.className, bar.style.height]),
    days: days.children.map((li) => li.textContent),
    list: JSON.stringify(getById("activity-list").children),
    last: JSON.stringify(getById("stat-last").children),
    merged: JSON.stringify(getById("stat-merged").children),
  };
}

const MERGED = [merged("2026-12-10T09:00:00+07:00"), merged("2026-12-08T09:00:00+07:00")];

test("counts unmerged closes by local day inside the window only", async () => {
  const { summary } = await run([
    abandoned("2026-12-10T11:00:00+07:00"),
    abandoned("2026-11-26T17:00:00Z"), // 27 Nov 00:00 local, the first chart day
    abandoned("2026-11-26T16:59:59Z"), // 26 Nov local, outside
    abandoned(null),
    ...MERGED,
  ]);
  assert.match(summary, /^2 pull requests merged .* · 2 closed unmerged$/);
});

test("one unmerged close is counted even with no merges", async () => {
  const { summary } = await run([abandoned("2026-12-09T09:00:00+07:00")]);
  assert.equal(summary, "0 pull requests merged in the last 14 days · none today · 1 closed unmerged");
});

test("unmerged pull requests change nothing but the summary suffix", async () => {
  const plain = await run(MERGED);
  const mixed = await run([abandoned("2026-12-10T11:00:00+07:00"), ...MERGED, abandoned("2026-12-09T11:00:00+07:00")]);
  assert.equal(mixed.summary, plain.summary + " · 2 closed unmerged");
  for (const key of ["bars", "days", "list", "last", "merged"]) assert.deepEqual(mixed[key], plain[key], key);
  assert.deepEqual(mixed.urls, plain.urls);
});

test("no unmerged close in the window leaves the summary unchanged", async () => {
  const plain = await run(MERGED);
  const old = await run([...MERGED, abandoned("2026-11-01T09:00:00+07:00")]);
  assert.equal(old.summary, plain.summary);
  assert.doesNotMatch(plain.summary, /unmerged/);
});

test("a cached copy keeps the unmerged count, and one saved without it still renders", async () => {
  const first = await run([abandoned("2026-12-09T09:00:00+07:00"), ...MERGED]);
  const again = await run([], first.storage);
  assert.equal(again.summary, first.summary);
  const key = [...first.storage.keys()].find((k) => k.includes("pulls?state=closed"));
  const items = [{ number: 1, title: "m", url: "u", merged: "2026-12-10T09:00:00+07:00" }];
  const legacy = await run([], new Map([[key, JSON.stringify({ at: NOW, data: { items, full: false } })]]));
  assert.match(legacy.summary, /^1 pull request merged/);
  assert.doesNotMatch(legacy.summary, /unmerged/);
});

test("the full-page plus still follows the raw page length", async () => {
  const page = Array.from({ length: 50 }, (_, i) =>
    i < 2 ? MERGED[i] : abandoned("2026-12-09T09:00:00+07:00"));
  const { summary, merged: stat } = await run(page);
  assert.match(summary, /^2\+ pull requests merged .* · 48 closed unmerged$/);
  assert.match(stat, /"2\+"/);
});

test("the unmerged count links to those pull requests, with the same summary text", async () => {
  const { summary, links } = await run([abandoned("2026-12-09T09:00:00+07:00"), ...MERGED]);
  const plain = await run(MERGED);
  assert.equal(summary, plain.summary + " · 1 closed unmerged");
  assert.deepEqual(links, [[
    "https://github.com/dioletone/portfolio/pulls?q=is%3Apr+is%3Aclosed+is%3Aunmerged",
    "1 closed unmerged",
  ]]);
});

test("the summary has no link without unmerged pull requests", async () => {
  const { summary, links } = await run(MERGED);
  assert.equal(
    summary,
    "2 pull requests merged in the last 14 days · 1 today · median 8 d to merge · 1-day streak",
  );
  assert.deepEqual(links, []);
});
