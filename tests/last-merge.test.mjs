import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Runs app.js with a stub fetch; pulls requests get `pulls`, everything else an empty list.
async function run(pulls, env = {}) {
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
    document: env.document || {
      createElement: (tag) => new Node(tag),
      getElementById: getById,
      addEventListener() {},
      hidden: false,
    },
    setInterval: env.setInterval || (() => 0),
    clearInterval() {},
  });
  context.__now = NOW;
  vm.runInContext("Date.now = () => globalThis.__now", context);
  env.context = context;
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return (env.document ? env.document.getElementById : getById)("stat-last");
}

test("last merge shows relative time with exact date and datetime", async () => {
  const stat = await run([
    { title: "old", html_url: "u1", merged_at: "2026-12-01T08:00:00Z" },
    { title: "new", html_url: "u2", merged_at: "2026-12-06T09:30:00Z" },
    { title: "closed", html_url: "u3", merged_at: null },
  ]);
  assert.equal(stat.children.length, 1);
  const link = stat.children[0];
  assert.equal(link.tag, "a");
  assert.equal(link.href, "u2");
  assert.equal(link.children.length, 1);
  const time = link.children[0];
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

function stubbed(pulls) {
  const env = { timers: [], listeners: {} };
  env.document = {
    hidden: false,
    createElement: (tag) => new Node(tag),
    getElementById: (id) => (env.byId[id] ||= new Node("div")),
    addEventListener: (name, fn) => (env.listeners[name] = fn),
  };
  env.byId = {};
  env.setInterval = (fn, ms) => (env.timers.push({ fn, ms }), env.timers.length);
  return env;
}

test("last merge text refreshes every 60s from datetime without touching the title", async () => {
  const env = stubbed();
  const stat = await run([{ title: "n", html_url: "u", merged_at: "2026-12-09T11:55:00Z" }], env);
  const time = stat.children[0].children[0];
  assert.equal(time.textContent, "5 minutes ago");
  assert.equal(env.timers.length, 1);
  assert.equal(env.timers[0].ms, 60000);
  const title = time.title;
  env.context.__now = NOW + 2 * 3600 * 1000;
  env.timers[0].fn();
  assert.equal(time.textContent, "2 hours ago");
  assert.equal(time.dateTime, "2026-12-09T11:55:00Z");
  assert.equal(time.title, title);
  assert.equal(stat.children[0].tag, "a");
  assert.equal(stat.children[0].href, "u");
  assert.equal(stat.children[0].children[0], time);
});

test("last merge refresh pauses while hidden and catches up on visibilitychange", async () => {
  const env = stubbed();
  const stat = await run([{ title: "n", html_url: "u", merged_at: "2026-12-09T11:55:00Z" }], env);
  const time = stat.children[0].children[0];
  env.document.hidden = true;
  env.context.__now = NOW + 3600 * 1000;
  env.timers[0].fn();
  assert.equal(time.textContent, "5 minutes ago");
  env.document.hidden = false;
  env.listeners.visibilitychange();
  assert.equal(time.textContent, "1 hour ago");
});

test("no timer is started when there is no merge", async () => {
  const env = stubbed();
  await run([{ title: "closed", html_url: "u", merged_at: null }], env);
  assert.equal(env.timers.length, 0);
});
