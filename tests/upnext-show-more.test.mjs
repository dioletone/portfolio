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
  // As in the DOM, appending a node that is already a child moves it.
  append(...nodes) {
    this.children = this.children.filter((c) => typeof c === "string" || !nodes.includes(c));
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
}

// `count` open issues numbered from 1, each with a Value line; `building` are the issue numbers with a loop pull request.
async function run(count, building = []) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const focused = [];
  const issues = Array.from({ length: count }, (_, i) => ({
    number: i + 1, title: "t" + (i + 1), html_url: "u" + (i + 1), body: "Value: v" + (i + 1),
  }));
  const pulls = building.map((n) => ({ html_url: "pr" + n, head: { ref: "loop/issue-" + n, repo: { full_name: "dioletone/portfolio" } } }));
  const context = vm.createContext({
    fetch: async (url) => ({
      ok: true,
      json: async () => (String(url).includes("/issues?state=open") ? issues : String(url).includes("/pulls?state=open") ? pulls : []),
    }),
    AbortSignal,
    sessionStorage: undefined,
    document: {
      createElement: (tag) => {
        const node = new Node(tag);
        node.focus = () => focused.push(node);
        return node;
      },
      getElementById: getById,
      addEventListener() {},
      hidden: false,
    },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { list: getById("upnext-list"), count: getById("upnext-count"), focused };
}

const find = (node, tag) => (node.tag === tag ? node : (node.children ?? []).map((c) => find(c, tag)).find(Boolean));
const buttons = (list) => list.children.map((li) => find(li, "button")).filter(Boolean);
const classes = (row) => row.children.map((c) => c.className).filter(Boolean);

test("8 open issues show 5 rows then a Show more button naming the other 3", async () => {
  const { list, count } = await run(8);
  assert.equal(list.children.length, 6);
  const [button] = buttons(list);
  assert.equal(list.children[5].className, "more");
  assert.equal(list.children[5].children[0], button);
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "Show more (3 more loaded)");
  assert.equal(count.textContent, "(8)");
});

test("pressing it lists all 8 in order, drops the button and focuses the sixth link", async () => {
  const { list, focused } = await run(8, [7]);
  buttons(list)[0].listeners.click();
  assert.deepEqual(list.children.map((li) => find(li, "a").href), ["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"]);
  assert.equal(buttons(list).length, 0);
  assert.deepEqual(focused, [find(list.children[5], "a")]);
});

test("expanded rows carry In progress markers and Value lines, the marker above the value", async () => {
  const { list } = await run(8, [7]);
  buttons(list)[0].listeners.click();
  for (const row of list.children) assert.ok(classes(row).includes("value"));
  assert.deepEqual(classes(list.children[6]).slice(-2), ["in-progress status status-building", "value"]);
  assert.equal(classes(list.children[7]).includes("in-progress status status-building"), false);
});

for (const count of [0, 1, 5]) {
  test(count + " open issues show no button", async () => {
    const { list } = await run(count);
    assert.equal(list.children.length, count || 1);
    assert.equal(buttons(list).length, 0);
  });
}

test("6 open issues offer the one that is left", async () => {
  const { list } = await run(6);
  assert.equal(buttons(list)[0].textContent, "Show more (1 more loaded)");
});
