import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const MERGED = "2026-12-06T23:30:00Z";

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

async function run(tz) {
  process.env.TZ = tz;
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const pulls = [{ number: 1, title: "t", html_url: "u", merged_at: MERGED }];
  const context = vm.createContext({
    fetch: async (url) => ({
      ok: true,
      json: async () => (String(url).includes("/pulls?") ? pulls : []),
    }),
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    sessionStorage: undefined,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {} },
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { row: getById("activity-list").children[0].children[0], last: getById("stat-last").children[0].children[0] };
}

test("activity and last-merge dates follow the visitor's time zone", async () => {
  const original = process.env.TZ;
  try {
    for (const [tz, text] of [["Asia/Bangkok", "7 Dec 2026"], ["UTC", "6 Dec 2026"]]) {
      const { row, last } = await run(tz);
      assert.equal(row.textContent, text, tz);
      assert.equal(row.dateTime, MERGED);
      assert.equal(last.title, text, tz);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
