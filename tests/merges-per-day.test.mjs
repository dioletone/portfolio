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
