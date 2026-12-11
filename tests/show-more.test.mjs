import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {}, listeners: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
}

// `count` merged pull requests, newest first, numbered from 1.
const merged = (count) => Array.from({ length: count }, (_, i) => ({
  number: i + 1,
  title: "pr " + (i + 1),
  html_url: "u" + (i + 1),
  created_at: "2026-11-01T00:00:00Z",
  merged_at: new Date(Date.parse("2026-12-01T00:00:00Z") - i * 3600000).toISOString(),
}));

async function run(count) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const env = { count, now: Date.parse("2026-12-12T12:00:00Z"), focused: [] };
  const context = vm.createContext({
    __env: env,
    fetch: async (url) => ({
      ok: true,
      json: async () => (String(url).includes("/pulls?state=closed") ? merged(env.count) : []),
    }),
    AbortSignal,
    sessionStorage: undefined,
    document: {
      createElement: (tag) => {
        const node = new Node(tag);
        node.focus = () => env.focused.push(node);
        return node;
      },
      getElementById: getById,
      addEventListener: (name, fn) => (env[name] = fn),
      hidden: false,
    },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext("Date.now = () => __env.now", context);
  vm.runInContext(source, context);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  const list = getById("activity-list");
  const reload = async (next) => {
    env.count = next;
    env.now += 3600000;
    env.visibilitychange();
    await settle();
  };
  return { env, list, reload };
}

const find = (node, tag) => (node.tag === tag ? node : (node.children ?? []).map((c) => find(c, tag)).find(Boolean));
const hrefs = (list) => list.children.map((li) => find(li, "a")?.href);
const buttons = (list) => list.children.map((li) => find(li, "button")).filter(Boolean);
const upTo = (n) => Array.from({ length: n }, (_, i) => "u" + (i + 1));

test("12 merged pull requests show 8 rows then a Show more button naming the other 4", async () => {
  const { list } = await run(12);
  assert.equal(list.children.length, 9);
  assert.deepEqual(hrefs(list).slice(0, 8), upTo(8));
  const [button] = buttons(list);
  assert.equal(list.children[8].className, "more");
  assert.equal(list.children[8].children[0], button);
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "Show more (4 more loaded)");
});

test("pressing it lists all 12 in the same format, drops the button and focuses the ninth link", async () => {
  const { env, list } = await run(12);
  buttons(list)[0].listeners.click();
  assert.deepEqual(hrefs(list), upTo(12));
  assert.equal(buttons(list).length, 0);
  const shape = (node) => (typeof node === "string" ? "text" : [node.tag, node.className, node.children.map(shape)]);
  assert.deepEqual(list.children.slice(8).map(shape), list.children.slice(0, 4).map(shape));
  assert.deepEqual(env.focused, [find(list.children[8], "a")]);
});

for (const count of [0, 1, 8]) {
  test(count + " merged pull requests show no button", async () => {
    const { list } = await run(count);
    assert.equal(list.children.length, count || 1);
    assert.equal(buttons(list).length, 0);
  });
}

test("9 merged pull requests offer the one that is left", async () => {
  const { list } = await run(9);
  assert.equal(buttons(list)[0].textContent, "Show more (1 more loaded)");
});

test("a reload after expanding collapses the list again with a single button from the new data", async () => {
  const { list, reload } = await run(12);
  buttons(list)[0].listeners.click();
  await reload(15);
  assert.equal(list.children.length, 9);
  assert.equal(buttons(list).length, 1);
  assert.equal(buttons(list)[0].textContent, "Show more (7 more loaded)");
});
