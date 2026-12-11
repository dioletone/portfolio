import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, dataset: {}, style: {}, textContent: "", hidden: false });
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  *walk() {
    yield this;
    for (const child of this.children) if (child instanceof Node) yield* child.walk();
  }
}

// Runs app.js. `env.mode` decides what projects.json does: "fail", "500", "ok" or "hang". GitHub never answers.
function start(mode, href = "https://example.test/portfolio/") {
  const env = { mode, fetches: 0, online: [] };
  const byId = new Map();
  const all = () => [...byId.values()].flatMap((n) => [...n.walk()]);
  const getById = (id) => {
    const found = byId.get(id) ?? all().find((n) => n.id === id);
    if (found) return found;
    byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) => {
      if (url !== "projects.json") return new Promise(() => {});
      env.fetches++;
      if (env.mode === "hang") return new Promise(() => {});
      if (env.mode === "fail") throw new TypeError("Failed to fetch");
      if (env.mode === "500") return { ok: false, status: 500 };
      return { ok: true, json: async () => projects };
    },
    AbortSignal,
    URL,
    URLSearchParams,
    location: { href, search: new URL(href).search },
    history: { state: null, replaceState() {} },
    document: {
      createElement: (tag) => new Node(tag),
      createElementNS: (ns, tag) => new Node(tag),
      getElementById: getById,
      querySelectorAll: () => all().filter((n) => n.tag === "button" && n.className === "tag"),
    },
    addEventListener: (name, fn) => name === "online" && env.online.push(fn),
  });
  vm.runInContext(source, context);
  env.fire = async () => {
    for (const fn of env.online) fn();
    await settle();
  };
  env.get = getById;
  env.rows = () => getById("projects").children;
  env.cards = () => env.rows().filter((n) => n.className === "project");
  return env;
}

test("coming online after a failed load fetches projects.json again and renders it", async () => {
  const env = start("fail");
  await settle();
  assert.equal(env.fetches, 1);
  assert.deepEqual(env.rows().map((n) => n.textContent), ["Could not load the project list."]);

  env.mode = "ok";
  await env.fire();
  assert.equal(env.fetches, 2);
  assert.equal(env.cards().length, projects.length);
  assert.ok(env.rows().every((n) => n.textContent !== "Could not load the project list."));
  assert.equal(env.get("tag-filter").hidden, false);
  assert.equal(env.get("tag-filter").children[0].textContent, "All " + projects.length);
  assert.equal(env.get("project-count").textContent, "(" + projects.length + ")");
  assert.equal(env.get("stat-projects").textContent, String(projects.length));

  await env.fire();
  assert.equal(env.fetches, 2);
});

test("a retry that fails again is retried on the next online event", async () => {
  const env = start("fail");
  await settle();
  await env.fire();
  await env.fire();
  assert.equal(env.fetches, 3);
});

test("a retry honours ?tag", async () => {
  const env = start("fail", "https://example.test/portfolio/?tag=hooks");
  await settle();
  env.mode = "ok";
  await env.fire();
  const shown = projects.filter((p) => p.tags.includes("hooks")).length;
  assert.equal(env.cards().filter((n) => !n.hidden).length, shown);
  assert.equal(env.get("project-count").textContent, "(" + shown + ")");
});

test("coming online after a successful load fetches nothing", async () => {
  const env = start("ok");
  await settle();
  await env.fire();
  assert.equal(env.fetches, 1);
});

test("coming online while a load or retry is in flight starts no other request", async () => {
  const first = start("hang");
  await first.fire();
  assert.equal(first.fetches, 1);

  const env = start("fail");
  await settle();
  env.mode = "hang";
  await env.fire();
  await env.fire();
  assert.equal(env.fetches, 2);
});

test("a failed load offers a Try again button that loads the list once", async () => {
  const env = start("500");
  await settle();
  const [row] = env.rows();
  assert.equal(row.textContent, "Could not load the project list.");
  const [button] = row.children;
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "Try again");

  env.mode = "ok";
  button.onclick();
  button.onclick(); // the load is still running
  await settle();
  assert.equal(env.fetches, 2);
  assert.equal(env.cards().length, projects.length);
  assert.equal(env.get("tag-filter").hidden, false);
  assert.equal(env.get("project-count").textContent, "(" + projects.length + ")");
});
