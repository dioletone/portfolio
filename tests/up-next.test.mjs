import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// `issues` is the open-issues response: an array, or an Error for an HTTP 500.
async function run(issues, env = {}) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) =>
      (env.urls?.push(String(url)), String(url).includes("/issues?state=open"))
        ? issues instanceof Error ? { ok: false, status: 500 } : { ok: true, json: async () => issues }
        : { ok: true, json: async () => [] },
    AbortSignal,
    sessionStorage: undefined,
    document: Object.assign(env, {
      createElement: (tag) => new Node(tag),
      getElementById: getById,
      addEventListener: (name, fn) => (env[name] = fn),
      hidden: false,
    }),
    setInterval: (fn, ms) => (env.timers?.push({ fn, ms }), 1),
    clearInterval() {},
  });
  if (env.now !== undefined) {
    context.__env = env;
    vm.runInContext("Date.now = () => __env.now", context);
  }
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById;
}

test("lists the 5 oldest open issues, oldest first, dropping pull requests, linked", async () => {
  const raw = [];
  for (let n = 10; n <= 20; n++) raw.push({ number: n, title: "issue " + n, html_url: "u" + n, ...(n === 11 ? { pull_request: {} } : {}) });
  const env = { urls: [] };
  const rows = (await run(raw, env))("upnext-list").children;
  const query = env.urls.find((u) => u.includes("/issues?state=open"));
  assert.equal(new URL(query).searchParams.get("sort"), "created");
  assert.equal(new URL(query).searchParams.get("direction"), "asc");
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((li) => li.children[0].href), ["u10", "u12", "u13", "u14", "u15"]);
  const link = rows[0].children[0];
  assert.equal(link.tag, "a");
  assert.equal(link.children[0].textContent, "#10");
  assert.ok(link.children.includes("issue 10"));
});

test("no open issues shows the muted empty row", async () => {
  const getById = await run([{ number: 3, title: "a pr", html_url: "u", pull_request: {} }]);
  const rows = getById("upnext-list").children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].className, "empty");
  assert.equal(rows[0].textContent, "Nothing queued right now.");
});

test("failed request shows an error row and the unavailable note", async () => {
  const getById = await run(new Error("x"));
  const rows = getById("upnext-list").children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].className, "empty");
  assert.match(rows[0].textContent, /Could not load the queue/);
  const note = getById("stats-note");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /unavailable/);
});

test("rows end with a time element when created_at is known, and render without it otherwise", async () => {
  const created = new Date(Date.now() - 2 * 86400000).toISOString();
  const rows = (await run([
    { number: 2, title: "new", html_url: "u2", created_at: created },
    { number: 1, title: "old", html_url: "u1" },
  ]))("upnext-list").children;
  const time = rows[0].children.at(-1);
  assert.equal(time.tag, "time");
  assert.equal(time.dateTime, created);
  assert.equal(time.textContent, "2 days ago");
  assert.ok(time.title);
  assert.equal(rows[1].children.some((c) => c.tag === "time"), false);
});

const queue = (length) => Array.from({ length }, (_, i) => ({ number: i + 1, title: "t", html_url: "u" }));

test("the heading counts all open issues, not the listed rows, excluding pull requests", async () => {
  const getById = await run([...queue(7), { number: 8, title: "a pr", html_url: "u", pull_request: {} }]);
  assert.equal(getById("upnext-count").textContent, "(7)");
  assert.equal(getById("upnext-list").children.length, 5);
});

test("a full first page shows the count as a lower bound", async () => {
  const getById = await run(queue(50));
  assert.equal(getById("upnext-count").textContent, "(50+)");
});

test("a failed request leaves the heading without a count", async () => {
  const getById = await run(new Error("x"));
  assert.equal(getById("upnext-count").textContent, "");
});

test("row times refresh every 60s from datetime, pausing while hidden", async () => {
  const start = Date.parse("2026-12-09T12:00:00Z");
  const env = { now: start, timers: [] };
  const getById = await run([
    { number: 2, title: "b", html_url: "u2", created_at: "2026-12-09T11:55:00Z" },
    { number: 1, title: "a", html_url: "u1", created_at: "2026-12-09T09:00:00Z" },
  ], env);
  const times = getById("upnext-list").children.map((li) => li.children.at(-1));
  const texts = () => times.map((t) => t.textContent);
  const titles = times.map((t) => t.title);
  assert.deepEqual(texts(), ["5 minutes ago", "3 hours ago"]);
  assert.deepEqual(env.timers.map((t) => t.ms), [60000]);

  env.now = start + 3600 * 1000;
  env.timers[0].fn();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);

  env.hidden = true;
  env.now = start + 2 * 3600 * 1000;
  env.timers[0].fn();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);
  env.visibilitychange();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);

  env.hidden = false;
  env.visibilitychange();
  assert.deepEqual(texts(), ["2 hours ago", "5 hours ago"]);
  assert.deepEqual(times.map((t) => t.title), titles);
  assert.deepEqual(times.map((t) => t.dateTime), ["2026-12-09T11:55:00Z", "2026-12-09T09:00:00Z"]);
});
