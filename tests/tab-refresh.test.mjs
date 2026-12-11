import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {}, isConnected: false });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) {
    for (const child of this.children) connect(child, false);
    this.children = nodes;
    if (this.isConnected) for (const child of nodes) connect(child, true);
  }
}
function connect(node, connected) {
  if (!(node instanceof Node)) return;
  node.isConnected = connected;
  for (const child of node.children) connect(child, connected);
}

// Runs app.js with a working sessionStorage; `env.fail` makes every GitHub request fail.
async function run({ fail = false } = {}) {
  const env = { now: NOW, fail, urls: [], listeners: [], timers: [], byId: new Map() };
  const getById = (id) => {
    if (!env.byId.has(id)) env.byId.set(id, Object.assign(new Node("div"), { isConnected: true }));
    return env.byId.get(id);
  };
  env.document = {
    hidden: false,
    createElement: (tag) => new Node(tag),
    createElementNS: (_, tag) => new Node(tag),
    getElementById: getById,
    addEventListener: (name, fn) => name === "visibilitychange" && env.listeners.push(fn),
  };
  const storage = new Map();
  const when = "2026-12-06T09:30:00Z";
  const respond = (url) => {
    if (url.includes("/search/")) return { total_count: env.urls.length };
    if (url.includes("/pulls?state=closed")) return [{ number: 1, title: "t", html_url: "u", merged_at: when }];
    if (url.includes("/issues?state=open")) return [{ number: 2, title: "q", html_url: "u", created_at: when }];
    return [];
  };
  env.context = vm.createContext({
    fetch: async (url) => {
      if (url === "projects.json") return { ok: false, status: 404 };
      env.urls.push(url);
      if (env.fail) return { ok: false, status: 500 };
      const body = respond(url);
      return { ok: true, json: async () => body };
    },
    AbortSignal,
    URL,
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: env.document,
    setInterval: (fn) => env.timers.push(fn),
  });
  env.context.__env = env;
  vm.runInContext("Date.now = () => __env.now", env.context);
  vm.runInContext(source, env.context);
  await settle();
  env.show = async (minutes, hidden = false) => {
    env.now = NOW + minutes * MINUTE;
    env.document.hidden = hidden;
    for (const fn of env.listeners) fn();
    await settle();
  };
  env.note = getById("stats-note");
  return env;
}

test("returning to the tab past CACHE_MS loads all GitHub data once more", async () => {
  const env = await run();
  const first = [...env.urls];
  assert.equal(first.length, 5);
  assert.equal(env.listeners.length, 1);

  await env.show(9);
  assert.equal(env.urls.length, 5);
  await env.show(11, true);
  assert.equal(env.urls.length, 5);
  await env.show(11);
  assert.equal(env.urls.length, 10);
  assert.deepEqual(env.urls.slice(5).sort(), first.sort());
  // The new counts are rendered.
  const merged = env.byId.get("stat-merged").children[0].textContent;
  assert.ok(Number(merged) > 5, merged);
  // The age now counts from the reload.
  await env.show(20);
  assert.equal(env.urls.length, 10);
});

test("a second return while a reload is running starts no other", async () => {
  const env = await run();
  env.now = NOW + 11 * MINUTE;
  env.listeners[0]();
  env.listeners[0]();
  await settle();
  assert.equal(env.urls.length, 10);
});

test("a successful reload hides the note left by a failed load", async () => {
  const env = await run({ fail: true });
  assert.equal(env.note.hidden, false);
  env.fail = false;
  await env.show(11);
  assert.equal(env.note.hidden, true);
});

test("a successful reload after a stale fallback hides the note", async () => {
  const env = await run();
  env.fail = true;
  await env.show(11);
  assert.equal(env.note.textContent, "Showing cached GitHub data from 11 minutes ago; it may be out of date.");
  assert.equal(env.note.hidden, false);
  env.fail = false;
  await env.show(22);
  assert.equal(env.note.hidden, true);
  env.timers[0]();
  assert.equal(env.note.hidden, true);
});

test("times from replaced rows are dropped", async () => {
  const env = await run();
  const count = () => vm.runInContext("liveTimes.length", env.context);
  assert.equal(count(), 2);
  for (const minutes of [11, 22, 33]) await env.show(minutes);
  env.timers[0]();
  assert.equal(count(), 2);
});
