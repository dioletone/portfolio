import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// app.js is a plain browser script: run it with a fetch that never settles and a frozen clock.
const NOW = Date.parse("2026-06-15T12:00:00Z");
const context = vm.createContext({ fetch: () => new Promise(() => {}), AbortSignal, sessionStorage: undefined });
vm.runInContext("Date.now = () => " + NOW, context);
vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), context);

const ago = (seconds) => context.relativeTime(new Date(NOW - seconds * 1000).toISOString());
const DAY = 86400;

test("relativeTime uses the largest unit that fits", () => {
  for (const [seconds, expected] of [
    [30, "just now"],
    [60, "1 minute ago"],
    [3 * 3600, "3 hours ago"],
    [2 * DAY, "2 days ago"],
    [7 * DAY, "last week"],
    [10 * DAY, "last week"],
    [14 * DAY, "2 weeks ago"],
    [30 * DAY, "last month"],
    [45 * DAY, "last month"],
    [365 * DAY, "last year"],
    [400 * DAY, "last year"],
    [800 * DAY, "2 years ago"],
  ]) {
    assert.equal(ago(seconds), expected, seconds + "s ago");
  }
});
