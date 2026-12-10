import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const note = (age) => "Showing cached GitHub data from " + age + "; it may be out of date.";

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Runs app.js with every request rate-limited and each list cached 5 minutes past its fetch.
// The cache is only used once it is older than 10 minutes, so the clock starts there.
async function run() {
  const env = { timers: [], listeners: {}, byId: {}, writes: 0, fetches: 0 };
  const getById = (id) => (env.byId[id] ||= new Node("div"));
  let text = "";
  Object.defineProperty(getById("stats-note"), "textContent", {
    get: () => text,
    set: (value) => { env.writes++; text = value; },
  });
  env.document = {
    hidden: false,
    createElement: (tag) => new Node(tag),
    getElementById: getById,
    addEventListener: (name, fn) => (env.listeners[name] = fn),
  };
  const merged = { number: 1, title: "t", url: "u", merged: "2026-12-06T09:30:00Z" };
  const data = (key) =>
    key.includes("pulls?state=closed") ? { items: [merged], full: false }
      : key.includes("search/") ? { total: 1 }
      : { items: [], full: false };
  env.context = vm.createContext({
    fetch: async () => (env.fetches++, { ok: false, status: 403 }),
    AbortSignal,
    sessionStorage: {
      getItem: (key) => JSON.stringify({ at: NOW - 15 * MINUTE, data: data(key) }),
      setItem() {},
    },
    document: env.document,
    setInterval: (fn, ms) => (env.timers.push({ fn, ms }), env.timers.length),
  });
  env.context.__now = NOW;
  vm.runInContext("Date.now = () => globalThis.__now", env.context);
  vm.runInContext(source, env.context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  env.note = getById("stats-note");
  return env;
}

test("the cached-data note ages on the existing timer without refetching", async () => {
  const env = await run();
  assert.equal(env.note.textContent, note("15 minutes ago"));
  assert.equal(env.timers.length, 1);
  assert.equal(env.timers[0].ms, 60000);
  const fetches = env.fetches;
  env.context.__now = NOW + 60 * MINUTE;
  env.timers[0].fn();
  assert.equal(env.note.textContent, note("1 hour ago"));
  assert.equal(env.fetches, fetches);
});

test("the note is not rewritten while its age text is unchanged", async () => {
  const env = await run();
  const writes = env.writes;
  env.timers[0].fn();
  assert.equal(env.writes, writes);
});

test("the note catches up when a hidden tab becomes visible", async () => {
  const env = await run();
  env.document.hidden = true;
  env.context.__now = NOW + 60 * MINUTE;
  env.timers[0].fn();
  assert.equal(env.note.textContent, note("15 minutes ago"));
  env.document.hidden = false;
  env.listeners.visibilitychange();
  assert.equal(env.note.textContent, note("1 hour ago"));
});

test("the unavailable message is left unchanged by the timer", async () => {
  const env = await run();
  env.context.showUnavailable();
  const message = env.note.textContent;
  env.context.__now = NOW + 60 * MINUTE;
  env.timers[0].fn();
  assert.equal(env.note.textContent, message);
});
