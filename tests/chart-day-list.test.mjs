import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

process.env.TZ = "Asia/Bangkok"; // UTC+7, no DST
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);
vm.runInContext("Date.now = () => globalThis.__now", context);

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], style: {} });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
}

const chart = new Node("div");
context.document = { createElement: (tag) => new Node(tag), getElementById: () => chart };

function render(now, merged, full = false) {
  context.__now = Date.parse(now);
  context.renderChart({ items: merged.map((m) => ({ merged: m })), full });
  const lists = chart.children.filter((c) => c.className === "visually-hidden");
  assert.equal(lists.length, 1);
  assert.deepEqual([lists[0].tag, ...new Set(lists[0].children.map((c) => c.tag))], ["ol", "li"]);
  return lists[0].children.map((c) => c.textContent);
}

const MERGES = ["2026-12-10T09:00:00+07:00", "2026-12-09T11:00:00+07:00", "2026-12-09T10:00:00+07:00"];

test("lists all 14 days oldest first, the last one as Today", () => {
  assert.deepEqual(render("2026-12-10T12:00:00+07:00", MERGES), [
    "27 Nov: 0 merged", "28 Nov: 0 merged", "29 Nov: 0 merged", "30 Nov: 0 merged",
    "1 Dec: 0 merged", "2 Dec: 0 merged", "3 Dec: 0 merged", "4 Dec: 0 merged",
    "5 Dec: 0 merged", "6 Dec: 0 merged", "7 Dec: 0 merged", "8 Dec: 0 merged",
    "9 Dec: 2 merged", "Today: 1 merged",
  ]);
});

test("days older than a full page's oldest merge read as not loaded", () => {
  const items = render("2026-12-10T12:00:00+07:00", MERGES, true);
  assert.equal(items.length, 14);
  assert.deepEqual(items.slice(0, 12).map((t) => t.split(": ")[1]), Array(12).fill("not loaded"));
  assert.deepEqual(items.slice(11), ["8 Dec: not loaded", "9 Dec: 2 merged", "Today: 1 merged"]);
});

test("the list shifts by one day when the local day rolls over", () => {
  render("2026-12-10T23:59:00+07:00", MERGES);
  context.__now = Date.parse("2026-12-11T00:00:00+07:00");
  context.refreshTimes();
  const items = chart.children.at(-1).children.map((c) => c.textContent);
  assert.equal(items.length, 14);
  assert.equal(items[0], "28 Nov: 0 merged");
  assert.deepEqual(items.slice(11), ["9 Dec: 2 merged", "10 Dec: 1 merged", "Today: 0 merged"]);
});
