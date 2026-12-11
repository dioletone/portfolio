import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-09T12:00:00Z");
const MINUTE = 60 * 1000;
const RESET = NOW + 20 * MINUTE;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

const limited = (reset) => ({
  ok: false,
  status: 403,
  headers: new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset / 1000) }),
});

// Runs app.js with a fake setTimeout. `env.respond` answers every GitHub request.
async function run(respond = () => limited(RESET)) {
  const env = { now: NOW, respond, urls: [], listeners: [], timeouts: new Map(), byId: new Map() };
  const getById = (id) => {
    if (!env.byId.has(id)) env.byId.set(id, new Node("div"));
    return env.byId.get(id);
  };
  env.document = {
    hidden: false,
    createElement: (tag) => new Node(tag),
    getElementById: getById,
    addEventListener: (name, fn) => name === "visibilitychange" && env.listeners.push(fn),
  };
  let nextId = 1;
  const storage = new Map();
  const context = vm.createContext({
    fetch: async (url) => {
      if (url === "projects.json") return { ok: false, status: 404 };
      env.urls.push(url);
      return env.respond(url);
    },
    AbortSignal,
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: env.document,
    setInterval: () => 0,
    setTimeout: (fn, delay) => {
      env.timeouts.set(nextId, { fn, delay });
      return nextId++;
    },
    clearTimeout: (id) => env.timeouts.delete(id),
  });
  context.__env = env;
  vm.runInContext("Date.now = () => __env.now", context);
  vm.runInContext(source, context);
  await settle();
  env.delays = () => [...env.timeouts.values()].map((t) => t.delay);
  // Moves the clock to when the only pending timer is due and runs it.
  env.fire = async () => {
    assert.equal(env.timeouts.size, 1);
    const [[id, { fn, delay }]] = env.timeouts;
    env.timeouts.delete(id);
    env.now += delay;
    fn();
    await settle();
  };
  env.note = getById("stats-note");
  return env;
}

const success = (url) => ({ ok: true, json: async () => (url.includes("/search/") ? { total_count: 3 } : []) });

test("a rate-limited load schedules one retry just after the reset, which fetches again", async () => {
  const env = await run();
  assert.deepEqual(env.delays(), [20 * MINUTE + 1000]);
  const first = [...env.urls];
  assert.equal(first.length, 6);

  env.respond = success;
  await env.fire();
  assert.deepEqual(env.urls.slice(6).sort(), first.sort());
  assert.equal(env.note.hidden, true);
  assert.equal(env.timeouts.size, 0);
});

test("the latest of several reset times is the one scheduled", async () => {
  const env = await run((url) => limited(url.includes("/search/") ? RESET + 5 * MINUTE : RESET));
  assert.deepEqual(env.delays(), [25 * MINUTE + 1000]);
});

test("a timer firing while the tab is hidden fetches nothing", async () => {
  const env = await run();
  env.document.hidden = true;
  await env.fire();
  assert.equal(env.urls.length, 6);
  assert.equal(env.timeouts.size, 0);
});

test("failures without a reset time and successful loads schedule nothing", async () => {
  assert.equal((await run(() => ({ ok: false, status: 500 }))).timeouts.size, 0);
  assert.equal((await run(success)).timeouts.size, 0);
});

test("a load that starts first cancels the pending retry", async () => {
  const env = await run();
  env.respond = success;
  env.now = NOW + 11 * MINUTE;
  env.listeners[0]();
  assert.equal(env.timeouts.size, 0);
  await settle();
  assert.equal(env.urls.length, 12);
  assert.equal(env.timeouts.size, 0);
});

test("a reload that is limited again leaves exactly one timer", async () => {
  const env = await run();
  env.now = NOW + 11 * MINUTE;
  env.listeners[0]();
  await settle();
  assert.deepEqual(env.delays(), [9 * MINUTE + 1000]);
});

// A visitor clock running fast makes the reset look past; retrying at once would loop.
test("a reset that is not in the future is retried after a minute, not at once", async () => {
  for (const reset of [NOW, NOW - 5 * MINUTE]) {
    assert.deepEqual((await run(() => limited(reset))).delays(), [MINUTE]);
  }
});

// A visitor clock running far behind must not overflow setTimeout, which would fire at once.
test("the wait is never longer than an hour", async () => {
  const env = await run(() => limited(NOW + 90 * 24 * 60 * MINUTE));
  assert.deepEqual(env.delays(), [60 * MINUTE]);
});
