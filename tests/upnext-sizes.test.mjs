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
  addEventListener() {}
}

async function run(issues) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) => {
      const body = String(url).includes("/issues?state=open") ? issues : [];
      return body instanceof Error ? { ok: false, status: 500 } : { ok: true, json: async () => body };
    },
    AbortSignal,
    sessionStorage: undefined,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {}, hidden: false },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { getById, context };
}

const issue = (n, size) => ({ number: n, title: "t" + n, html_url: "u" + n, body: size ? "Size: " + size : "no size" });
const text = (node) => node.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");

test("sizeCounts counts each size and the unsized", async () => {
  const { context } = await run([]);
  const result = vm.runInContext(
    `JSON.stringify(sizeCounts([{size:"XS"},{size:"S"},{size:"XS"},{size:null},{}]))`,
    context
  );
  assert.deepEqual(JSON.parse(result), { counts: { XS: 2, S: 1 }, unsized: 2 });
});

test("sizeCounts always totals the number of items (property)", async () => {
  const { context } = await run([]);
  for (let round = 0; round < 50; round++) {
    const sizes = Array.from({ length: Math.floor(Math.random() * 20) }, () => ["XS", "S", null, "L"][Math.floor(Math.random() * 4)]);
    context.sizes = sizes.map((size) => ({ size }));
    const { counts, unsized } = JSON.parse(vm.runInContext("JSON.stringify(sizeCounts(sizes))", context));
    assert.equal(counts.XS + counts.S + unsized, sizes.length);
  }
});

test("renders the summary with a meaning title on each size", async () => {
  const items = [issue(1, "XS"), issue(2, "S"), issue(3, "XS"), issue(4)];
  const line = (await run(items)).getById("upnext-sizes");
  assert.equal(line.hidden, false);
  assert.equal(text(line), "2 XS · 1 S · 1 unsized");
  assert.equal(line.children[0].title, "≤50 changed lines");
  assert.equal(line.children[2].title, "≤150 changed lines");
});

test("omits unsized when every issue has a size", async () => {
  const line = (await run([issue(1, "S")])).getById("upnext-sizes");
  assert.equal(text(line), "1 S");
});

test("is hidden for an empty queue and for a failed load", async () => {
  assert.equal((await run([])).getById("upnext-sizes").hidden, true);
  assert.equal((await run(new Error("x"))).getById("upnext-sizes").hidden, true);
});
