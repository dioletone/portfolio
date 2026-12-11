import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// Like the DOM, assigning textContent drops the children.
class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], hidden: false, style: {}, text: "" });
  }
  get textContent() { return this.text; }
  set textContent(value) {
    this.text = value;
    this.children = [];
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

const serverError = () => ({ ok: false, status: 500, headers: new Headers() });
const limited = () => ({
  ok: false,
  status: 403,
  headers: new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.ceil(Date.now() / 1000) + 600) }),
});
const success = (url) => ({ ok: true, json: async () => (url.includes("/search/") ? { total_count: 3 } : []) });

async function run(respond) {
  const env = { respond, urls: [] };
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const storage = new Map();
  vm.runInContext(source, vm.createContext({
    fetch: async (url) => {
      if (url === "projects.json") return { ok: false, status: 404 };
      env.urls.push(url);
      return env.respond(url);
    },
    AbortSignal,
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    document: { createElement: (tag) => new Node(tag), getElementById: getById },
    setInterval: () => 0,
    setTimeout: () => 1,
    clearTimeout: () => {},
  }));
  await settle();
  env.note = getById("stats-note");
  env.buttons = () => env.note.children.filter((node) => node.tag === "button");
  return env;
}

test("a failure without a reset time puts one Try again button after the message", async () => {
  const env = await run(serverError);
  assert.equal(env.note.hidden, false);
  assert.equal(env.note.textContent, "Some GitHub data is unavailable (error or rate limit). Try again later.");
  assert.equal(env.buttons().length, 1);
  const [button] = env.buttons();
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "Try again");
});

test("pressing the button loads once, hiding the note until a new failure", async () => {
  const env = await run(serverError);
  const first = [...env.urls];
  const [button] = env.buttons();

  button.onclick();
  assert.equal(env.note.hidden, true);
  button.onclick(); // the load is still running
  await settle();
  assert.deepEqual(env.urls.slice(first.length).sort(), first.sort());
  assert.equal(env.note.hidden, false);
  assert.equal(env.buttons().length, 1);
});

test("a retry that succeeds leaves the note hidden", async () => {
  const env = await run(serverError);
  env.respond = success;
  env.buttons()[0].onclick();
  await settle();
  assert.equal(env.note.hidden, true);
});

test("a rate limit with a known reset time shows no button", async () => {
  const env = await run(limited);
  assert.equal(env.note.hidden, false);
  assert.equal(env.buttons().length, 0);
});

test("a rate limit among other failures shows no button, whichever arrives first", async () => {
  for (const searchLimited of [true, false]) {
    const env = await run((url) => (url.includes("/search/") === searchLimited ? limited() : serverError()));
    assert.equal(env.buttons().length, 0);
  }
});
