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
// `merged` lists the merge timestamps of the pull requests the API returns.
async function chart(now, ok = true, merged = []) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, Object.assign(new Node("div"), { hidden: id === "activity-chart" }));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => merged.map((merged_at, i) => ({ number: i + 1, title: "t", html_url: "u", merged_at })),
    }),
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
  assert.deepEqual(children.map((c) => c.className), ["chart-bars", "chart-axis", "chart-summary", "chart-summary", "visually-hidden"]);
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

test("each bar is titled with its local date and count, oldest to today", async () => {
  const { children } = await chart("2026-12-09T20:00:00Z", true, [
    "2026-12-09T18:00:00Z", // 10 Dec local, still 9 Dec in UTC
    "2026-12-03T05:00:00Z",
    "2026-12-03T06:00:00Z",
    "2026-11-27T05:00:00Z",
  ]);
  const [bars] = children;
  assert.deepEqual(bars.children.map((bar) => bar.title), [
    "27 Nov: 1 merged", "28 Nov: 0 merged", "29 Nov: 0 merged", "30 Nov: 0 merged",
    "1 Dec: 0 merged", "2 Dec: 0 merged", "3 Dec: 2 merged", "4 Dec: 0 merged",
    "5 Dec: 0 merged", "6 Dec: 0 merged", "7 Dec: 0 merged", "8 Dec: 0 merged",
    "9 Dec: 0 merged", "10 Dec: 1 merged",
  ]);
});

test("summary ends with the number merged today", async () => {
  const { children } = await chart("2026-12-09T20:00:00Z", true, [
    "2026-12-09T18:00:00Z", // both 10 Dec local
    "2026-12-09T19:00:00Z",
    ...Array(7).fill("2026-12-03T05:00:00Z"),
  ]);
  assert.equal(children[2].textContent, "9 pull requests merged in the last 14 days · 2 today · 1-day streak");
});

test("summary says none today when the last bucket is empty", async () => {
  // 9 Dec 23:59 local: yesterday, one minute before local midnight.
  const { children } = await chart("2026-12-09T20:00:00Z", true, ["2026-12-09T16:59:00Z"]);
  assert.equal(children[2].textContent, "1 pull request merged in the last 14 days · none today · 1-day streak");
});
