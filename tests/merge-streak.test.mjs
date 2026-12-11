import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);

const NOW = "2026-12-10T12:00:00+07:00";
// A merge at 09:00 local, `ago` days before 10 Dec.
const at = (ago) => new Date(Date.parse("2026-12-10T09:00:00+07:00") - ago * 86400000).toISOString();
const streak = (agos, full = false) => ({ ...context.mergeStreak(agos.map(at), Date.parse(NOW), full) });

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], style: {} });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
}

function summary(agos, full = false) {
  const chart = new Node("div");
  context.document = { createElement: (tag) => new Node(tag), getElementById: () => chart };
  context.__now = Date.parse(NOW);
  vm.runInContext("Date.now = () => globalThis.__now", context);
  context.renderChart({ items: agos.map((ago) => ({ merged: at(ago) })), full });
  return chart.children[2].textContent;
}

test("the summary ends with the streak, today included", () => {
  assert.match(summary([0, 1, 2, 3, 5]), / · 4-day streak$/);
});

test("today without a merge does not break the streak yet", () => {
  assert.match(summary([1, 2, 3]), / · 3-day streak$/);
});

test("no merge today or yesterday shows no streak text", () => {
  assert.doesNotMatch(summary([2, 3, 4]), /streak/);
  assert.doesNotMatch(summary([]), /streak/);
  assert.doesNotMatch(summary([], true), /streak/);
});

test("a streak reaching a not loaded day is a lower bound", () => {
  assert.match(summary([0, 1, 2, 3, 4, 5], true), / · 6\+ day streak$/);
});

test("a full page with a real gap after the streak is exact", () => {
  assert.deepEqual(streak([0, 1, 3], true), { days: 2, atLeast: false });
});

test("the streak is not capped at the chart window", () => {
  assert.deepEqual(streak(Array.from({ length: 20 }, (_, i) => i)), { days: 20, atLeast: false });
});

test("several merges on one day count once, in any order", () => {
  assert.deepEqual(streak([1, 0, 1, 0]), { days: 2, atLeast: false });
});

test("days are local calendar days", () => {
  // 00:30 local on 10 Dec and 23:30 local on 9 Dec are both 9 Dec in UTC.
  const merged = ["2026-12-10T00:30:00+07:00", "2026-12-09T23:30:00+07:00"];
  assert.equal(context.mergeStreak(merged, Date.parse(NOW), false).days, 2);
});

test("property: any unbroken run, in any order, is counted whatever lies beyond the gap", () => {
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 200; run++) {
    const first = random(2); // the run ends today or yesterday
    const length = 1 + random(30);
    const agos = Array.from({ length }, (_, i) => first + i);
    for (let i = random(5); i > 0; i--) agos.push(first + length + 1 + random(20));
    agos.sort(() => random(3) - 1);
    assert.deepEqual(streak(agos), { days: length, atLeast: false });
  }
});
