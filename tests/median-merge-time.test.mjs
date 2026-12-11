import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);

const NOW = Date.parse("2026-12-10T12:00:00+07:00");
const MIN = 60000;

// A pull request merged at `merged` that was open for `minutes`.
const pr = (minutes, merged = "2026-12-09T12:00:00+07:00") => ({
  created: new Date(Date.parse(merged) - minutes * MIN).toISOString(),
  merged,
});

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], style: {} });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
}

function summary(items) {
  const chart = new Node("div");
  context.document = { createElement: (tag) => new Node(tag), getElementById: () => chart };
  context.__now = NOW;
  vm.runInContext("Date.now = () => globalThis.__now", context);
  context.renderChart({ items, full: false });
  return chart.children[2].textContent;
}

const BASE = "3 pull requests merged in the last 14 days · none today";
const STREAK = " · 1-day streak"; // every fixture merged yesterday

test("the summary ends with the median time to merge", () => {
  assert.equal(summary([pr(120), pr(10), pr(30)]), BASE + " · median 30 min to merge" + STREAK);
});

test("the summary is unchanged when no pull request has a created time", () => {
  const items = [pr(10), pr(30), pr(120)].map(({ merged }) => ({ merged }));
  assert.equal(summary(items), BASE + STREAK);
});

test("pull requests outside the window or without created are left out of the median", () => {
  const items = [pr(10), pr(30), { merged: "2026-12-09T12:00:00+07:00" }, pr(5000, "2026-11-26T23:59:59+07:00")];
  assert.match(summary(items), / · median 20 min to merge · 1-day streak$/);
  assert.match(summary([pr(45, "2026-11-27T00:00:00+07:00")]), / · median 45 min to merge$/);
});

test("medianMs averages the middle two and ignores unusable entries", () => {
  assert.equal(context.medianMs([]), null);
  assert.equal(context.medianMs([{ merged: "2026-12-09T12:00:00Z" }, pr(-5)]), null);
  assert.equal(context.medianMs([pr(0)]), 0);
  assert.equal(context.medianMs([pr(40), pr(10), pr(20), pr(1000)]), 30 * MIN);
});

// Property check over many lists; the repo has no package manifest, so no fast-check.
test("the median is order-independent, within range and splits the list in half", () => {
  for (let n = 1; n <= 60; n++) {
    const minutes = Array.from({ length: n }, (_, i) => (i * i * 7919 + n * 31) % 5000);
    const median = context.medianMs(minutes.map((m) => pr(m)));
    assert.equal(context.medianMs([...minutes].reverse().map((m) => pr(m))), median);
    assert.ok(median >= Math.min(...minutes) * MIN && median <= Math.max(...minutes) * MIN);
    assert.ok(minutes.filter((m) => m * MIN <= median).length * 2 >= n);
    assert.ok(minutes.filter((m) => m * MIN >= median).length * 2 >= n);
  }
});
