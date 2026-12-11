import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Runs app.js; `env.fail` makes every GitHub request fail as it does offline. The first load is not awaited.
function start({ fail = false, hang = null } = {}) {
  const env = { fail, urls: [], online: [], byId: new Map() };
  const getById = (id) => {
    if (!env.byId.has(id)) env.byId.set(id, new Node("div"));
    return env.byId.get(id);
  };
  const storage = new Map();
  const context = vm.createContext({
    fetch: async (url) => {
      if (url === "projects.json") return { ok: false, status: 404 };
      env.urls.push(url);
      if (hang && url.includes(hang)) return new Promise(() => {});
      if (env.fail) throw new TypeError("Failed to fetch");
      return { ok: true, json: async () => (url.includes("/search/") ? { total_count: 3 } : []) };
    },
    AbortSignal,
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: { createElement: (tag) => new Node(tag), getElementById: getById },
    addEventListener: (name, fn) => name === "online" && env.online.push(fn),
    setInterval: () => 0,
  });
  vm.runInContext(source, context);
  env.fire = async () => {
    for (const fn of env.online) fn();
    await settle();
  };
  env.note = getById("stats-note");
  return env;
}

test("coming online after a failed load fetches everything once and clears the note", async () => {
  const env = start({ fail: true });
  await settle();
  // One listener for the GitHub data, one for the project list.
  assert.equal(env.online.length, 2);
  assert.equal(env.note.hidden, false);
  const first = [...env.urls];
  assert.equal(first.length, 6);

  env.fail = false;
  await env.fire();
  assert.deepEqual(env.urls.slice(6).sort(), first.sort());
  assert.equal(env.note.hidden, true);

  await env.fire();
  assert.equal(env.urls.length, 12);
});

test("coming online after a successful load fetches nothing", async () => {
  const env = start();
  await settle();
  await env.fire();
  assert.equal(env.urls.length, 6);
});

test("coming online while a load is running starts no other", async () => {
  const env = start({ fail: true });
  await settle();
  // The second event arrives while the reload started by the first is still running.
  env.online[0]();
  env.online[0]();
  await settle();
  assert.equal(env.urls.length, 12);
});

test("coming online during the first load fetches nothing", async () => {
  const env = start({ fail: true });
  await env.fire();
  assert.equal(env.urls.length, 6);
});

test("a failure inside a load that is still running does not start another", async () => {
  const env = start({ fail: true, hang: "/search/" });
  await settle();
  assert.equal(env.note.hidden, false);
  await env.fire();
  assert.equal(env.urls.length, 6);
});
