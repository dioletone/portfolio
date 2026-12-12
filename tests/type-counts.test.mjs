import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);

const NOW = Date.parse("2026-12-10T12:00:00+07:00");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], style: {}, textContent: "", hidden: false });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
}

const pr = (title, merged = "2026-12-09T12:00:00+07:00") => ({ title, merged, created: merged });

// The line under the chart summary as [text, hidden].
function line(items) {
  const chart = new Node("div");
  context.document = { createElement: (tag) => new Node(tag), getElementById: () => chart };
  context.__now = NOW;
  vm.runInContext("Date.now = () => globalThis.__now", context);
  context.renderChart({ items, full: false });
  const node = chart.children[3];
  return [node.textContent, node.hidden];
}

test("typeCounts orders by count, then alphabetically, and skips untyped titles", () => {
  assert.deepEqual(
    [...context.typeCounts(["feat(x): a", "feat: b", "fix(y): c", "Update readme"])].map((p) => [...p]),
    [["feat", 2], ["fix", 1]],
  );
  assert.deepEqual(
    [...context.typeCounts(["test: a", "fix: b", "docs: c", "fix: d"])].map((p) => [...p]),
    [["fix", 2], ["docs", 1], ["test", 1]],
  );
  assert.deepEqual([...context.typeCounts([])], []);
  assert.deepEqual([...context.typeCounts(["Update", undefined])], []);
});

test("counts always sum to the number of typed titles", () => {
  const types = ["feat", "fix", "chore", "docs"];
  let seed = 7;
  for (let n = 0; n < 50; n++) {
    const titles = [];
    for (let i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      titles.push(seed % 5 === 4 ? "Plain title" : types[seed % 4] + ": t");
    }
    const pairs = [...context.typeCounts(titles)];
    assert.equal(pairs.reduce((a, p) => a + p[1], 0), titles.filter((t) => t !== "Plain title").length);
    for (let i = 1; i < pairs.length; i++) assert.ok(pairs[i - 1][1] >= pairs[i][1]);
  }
});

test("the chart line summarises typed merges in the window", () => {
  const items = [pr("feat(x): a"), pr("feat: b"), pr("fix(y): c"), pr("Update readme")];
  assert.deepEqual(line(items), ["2 feat · 1 fix", false]);
});

test("merges outside the 14-day window are not counted", () => {
  const old = "2026-11-26T23:59:59+07:00";
  assert.deepEqual(line([pr("fix: a"), pr("feat: old", old), pr("feat: old2", old)]), ["1 fix", false]);
});

test("the line is empty and hidden without typed titles", () => {
  assert.deepEqual(line([pr("Update readme")]), ["", true]);
  assert.deepEqual(line([pr("feat: old", "2026-11-26T23:59:59+07:00")]), ["", true]);
});
