import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);
const perDay = (merged, now) => Array.from(context.mergesPerDay(merged, Date.parse(now)));

test("buckets by local calendar day across local midnight", () => {
  // Local 2026-12-09 00:30 (= 12-08T17:30Z) is today; local 12-08 23:59 is yesterday.
  const now = "2026-12-09T05:00:00+07:00";
  const counts = perDay(
    ["2026-12-09T00:30:00+07:00", "2026-12-08T23:59:59+07:00", "2026-12-08T00:00:00+07:00", "2026-11-26T00:00:00+07:00", "2026-11-25T23:59:59+07:00", "2026-12-09T12:00:00+07:00"],
    now,
  );
  assert.equal(counts.length, 14);
  assert.equal(counts[13], 2); // today, only merges that have happened by local day end
  assert.equal(counts[12], 2); // yesterday
  assert.equal(counts[0], 1); // 13 days ago starts 2026-11-26
  assert.equal(counts.reduce((a, b) => a + b, 0), 5); // 11-25 is outside the window
});

test("the same instant moves to the next bar once local midnight passes", () => {
  const merged = ["2026-12-08T23:30:00+07:00"];
  assert.equal(perDay(merged, "2026-12-08T23:45:00+07:00")[13], 1);
  const after = perDay(merged, "2026-12-09T00:15:00+07:00");
  assert.equal(after[13], 0);
  assert.equal(after[12], 1);
});

test("counts never exceed the input and the length is fixed", () => {
  for (let n = 0; n < 50; n++) {
    const now = Date.parse("2026-12-09T10:00:00Z") + n * 7 * 3600 * 1000;
    const merged = Array.from({ length: n }, (_, i) => new Date(now - i * 5 * 3600 * 1000).toISOString());
    const counts = perDay(merged, new Date(now).toISOString());
    assert.equal(counts.length, 14);
    assert.ok(counts.reduce((a, b) => a + b, 0) <= n);
  }
});

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], style: {} });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
}

// Renders the chart on 10 Dec (local), so the first chart day is 27 Nov.
// `full` is what githubList reports when the API returned a whole page.
function render(merged, full) {
  const chart = new Node("div");
  context.document = { createElement: (tag) => new Node(tag), getElementById: () => chart };
  context.__now = Date.parse("2026-12-10T12:00:00+07:00");
  vm.runInContext("Date.now = () => globalThis.__now", context);
  context.renderChart({ items: merged.map((m) => ({ merged: m })), full });
  const [bars, , summary] = chart.children;
  return { bars: bars.children, summary: summary.textContent };
}
const unknown = (bars) => bars.filter((bar) => bar.className.includes("chart-bar-unknown"));

test("a full page marks the days before its oldest merge as not loaded", () => {
  const { bars, summary } = render(["2026-12-10T09:00:00+07:00", "2026-12-08T23:59:59+07:00"], true);
  assert.equal(summary, "2+ pull requests merged in the last 14 days · 1 today · 1-day streak");
  assert.equal(unknown(bars).length, 11); // 27 Nov to 7 Dec
  assert.equal(bars[0].title, "27 Nov: not loaded");
  assert.equal(bars[10].title, "7 Dec: not loaded");
  assert.equal(bars[10].className, "chart-bar chart-bar-unknown");
  assert.equal(bars[11].title, "8 Dec: 1 merged");
  assert.equal(bars[12].className, "chart-bar chart-bar-zero");
});

test("a lower bound of one is still plural", () => {
  const { summary } = render(["2026-12-10T09:00:00+07:00"], true);
  assert.equal(summary, "1+ pull requests merged in the last 14 days · 1 today · 1+ day streak");
});

test("a full page with no merges at all loads no day", () => {
  const { bars, summary } = render([], true);
  assert.equal(unknown(bars).length, 14);
  assert.equal(summary, "0+ pull requests merged in the last 14 days · none today");
});

test("the first unmarked day is the oldest merge's local day", () => {
  const edge = render(["2026-11-28T00:00:00+07:00"], true);
  assert.equal(unknown(edge.bars).length, 1);
  assert.match(edge.summary, /^1\+ /);
});

test("nothing is marked for a short page or one reaching the first chart day", () => {
  for (const [merged, full] of [
    [["2026-12-08T12:00:00+07:00"], false],
    [["2026-11-27T23:59:59+07:00"], true],
    [["2026-12-08T12:00:00+07:00", "2026-11-01T12:00:00+07:00"], true],
  ]) {
    const { bars, summary } = render(merged, full);
    assert.equal(unknown(bars).length, 0);
    assert.match(summary, /^1 pull request merged/);
    assert.equal(bars[1].title, "28 Nov: 0 merged");
  }
});
