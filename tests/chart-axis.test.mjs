import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Runs app.js with a fixed clock; `ok: false` makes every request fail.
async function chart(now, ok = true) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, Object.assign(new Node("div"), { hidden: id === "activity-chart" }));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async () => ({ ok, status: ok ? 200 : 500, json: async () => [] }),
    AbortSignal,
    sessionStorage: undefined,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {}, hidden: false },
    setInterval: () => 0,
    clearInterval() {},
  });
  context.__now = Date.parse(now);
  vm.runInContext("Date.now = () => globalThis.__now", context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById("activity-chart");
}

test("axis row under the bars runs from the local date 13 days ago to Today", async () => {
  // Already 10 Dec in local time, still 9 Dec in UTC.
  const { children, hidden } = await chart("2026-12-09T20:00:00Z");
  assert.equal(hidden, false);
  assert.deepEqual(children.map((c) => c.className), ["chart-bars", "chart-axis", "chart-summary"]);
  assert.deepEqual(children[1].children.map((c) => c.textContent), ["27 Nov", "Today"]);
});

test("left label crosses a year boundary", async () => {
  const { children } = await chart("2027-01-05T12:00:00+07:00");
  assert.equal(children[1].children[0].textContent, "23 Dec");
});

test("a failed request leaves the chart hidden with no axis row", async () => {
  const { children, hidden } = await chart("2026-12-09T12:00:00Z", false);
  assert.equal(hidden, true);
  assert.equal(children.length, 0);
});
