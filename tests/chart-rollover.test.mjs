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

// Runs app.js at local time `now` with the given merge timestamps; the clock and timer are driven by `env`.
async function run(now, merged) {
  const env = { now: Date.parse(now), timers: [], fetches: 0 };
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  env.document = {
    createElement: (tag) => new Node(tag),
    getElementById: getById,
    addEventListener: (name, fn) => (env[name] = fn),
    hidden: false,
  };
  const context = vm.createContext({
    fetch: async (url) => {
      env.fetches++;
      const body = String(url).includes("/pulls?state=closed")
        ? merged.map((merged_at, i) => ({ number: i + 1, title: "t", html_url: "u", merged_at }))
        : [];
      return { ok: true, json: async () => body };
    },
    AbortSignal,
    sessionStorage: undefined,
    document: env.document,
    setInterval: (fn, ms) => env.timers.push({ fn, ms }),
    clearInterval() {},
  });
  context.__env = env;
  vm.runInContext("Date.now = () => __env.now", context);
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  env.chart = getById("activity-chart");
  return env;
}

const view = ({ chart }) => {
  const [bars, axis, summary] = chart.children;
  return {
    last: bars.children.at(-1).title,
    from: axis.children[0].textContent,
    summary: summary.textContent,
  };
};
const MERGES = Array(3).fill("2026-12-09T10:00:00+07:00");

test("the chart rolls over to the new day after local midnight without refetching", async () => {
  const env = await run("2026-12-09T23:59:00+07:00", MERGES);
  assert.deepEqual(view(env), {
    last: "9 Dec: 3 merged",
    from: "26 Nov",
    summary: "3 pull requests merged in the last 14 days · 3 today · 1-day streak",
  });
  assert.deepEqual(env.timers.map((t) => t.ms), [60000]);
  const { fetches } = env;

  env.now = Date.parse("2026-12-10T00:00:00+07:00");
  env.timers[0].fn();
  assert.deepEqual(view(env), {
    last: "10 Dec: 0 merged",
    from: "27 Nov",
    summary: "3 pull requests merged in the last 14 days · none today · 1-day streak",
  });
  assert.equal(env.fetches, fetches);
});

test("the chart DOM is not rebuilt on the same local day", async () => {
  // 06:59 local is the previous day in UTC; the local day is what counts.
  const env = await run("2026-12-10T06:59:00+07:00", MERGES);
  const before = env.chart.children;
  env.now = Date.parse("2026-12-10T23:59:59+07:00");
  env.timers[0].fn();
  assert.equal(env.chart.children, before);
});

test("a hidden tab rolls over only once it is visible again", async () => {
  const env = await run("2026-12-09T23:59:00+07:00", MERGES);
  env.document.hidden = true;
  env.now = Date.parse("2026-12-10T08:00:00+07:00");
  env.timers[0].fn();
  assert.equal(view(env).last, "9 Dec: 3 merged");
  env.document.hidden = false;
  env.visibilitychange();
  assert.equal(view(env).last, "10 Dec: 0 merged");
});
