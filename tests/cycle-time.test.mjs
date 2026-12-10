import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const QUERY = "pulls?state=closed&sort=updated&direction=desc&per_page=50";

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

async function run(pulls, storage) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) => ({
      ok: true,
      json: async () => (String(url).includes("/pulls?state=closed") ? pulls : []),
    }),
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    sessionStorage: storage,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { context, rows: getById("activity-list").children };
}

test("a row shows the opened-to-merged duration after the title", async () => {
  const { rows } = await run([{
    number: 1,
    title: "fix thing",
    html_url: "u",
    created_at: "2026-12-09T10:00:00Z",
    merged_at: "2026-12-09T10:12:00Z",
  }]);
  assert.equal(rows[0].children.length, 2);
  const [link, duration] = rows[0].children[1].children;
  assert.equal(link.tag, "a");
  assert.equal(link.children.at(-1), "fix thing");
  assert.equal(duration.textContent, " · 12 min");
});

test("a cached entry without created renders without a duration", async () => {
  const cached = {
    at: Date.now(),
    data: { items: [{ number: 1, title: "old", url: "u", merged: "2026-12-09T10:12:00Z" }], full: false },
  };
  const storage = { getItem: (k) => (k === "gh:" + QUERY ? JSON.stringify(cached) : null), setItem() {} };
  const { rows } = await run([], storage);
  assert.equal(rows[0].children.length, 2);
  assert.equal(rows[0].children[1].tag, "a");
  assert.equal(rows[0].children[1].children.at(-1), "old");
});

test("durations switch unit at an hour and a day", async () => {
  const { context } = await run([]);
  const after = (seconds) =>
    context.formatDuration("2026-12-09T10:00:00Z", new Date(Date.UTC(2026, 11, 9, 10, 0, seconds)).toISOString());
  assert.equal(after(0), "<1 min");
  assert.equal(after(60), "1 min");
  assert.equal(after(59 * 60), "59 min");
  assert.equal(after(59 * 60 + 30), "1 h");
  assert.equal(after(3 * 3600), "3 h");
  assert.equal(after(23 * 3600), "23 h");
  assert.equal(after(23.5 * 3600), "1 d");
  assert.equal(after(2 * 86400), "2 d");
  assert.equal(after(-60), null);
  assert.equal(context.formatDuration(undefined, "2026-12-09T10:00:00Z"), null);
});

// Property check over many spans; the repo has no package manifest, so no fast-check.
test("every non-negative span formats within its unit's range", async () => {
  const { context } = await run([]);
  const from = "2026-01-01T00:00:00Z";
  for (let i = 0; i < 2000; i++) {
    const ms = (i * i * 7919) % (400 * 86400000);
    const text = context.formatDuration(from, new Date(Date.parse(from) + ms).toISOString());
    const match = /^(<1|\d+) (min|h|d)$/.exec(text);
    assert.ok(match, text);
    const n = match[1] === "<1" ? 0 : Number(match[1]);
    if (match[2] === "min") assert.ok(n < 60, text);
    if (match[2] === "h") assert.ok(n >= 1 && n < 24, text);
    if (match[2] === "d") assert.ok(n >= 1, text);
  }
});
