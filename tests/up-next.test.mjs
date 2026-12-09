import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// `issues` is the open-issues response: an array, or an Error for an HTTP 500.
async function run(issues) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) =>
      String(url).includes("/issues?state=open")
        ? issues instanceof Error ? { ok: false, status: 500 } : { ok: true, json: async () => issues }
        : { ok: true, json: async () => [] },
    AbortSignal,
    sessionStorage: undefined,
    document: { createElement: (tag) => new Node(tag), getElementById: getById, addEventListener() {}, hidden: false },
    setInterval: () => 0,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById;
}

test("lists up to 5 open issues, dropping pull requests, linked", async () => {
  const raw = [];
  for (let n = 20; n >= 10; n--) raw.push({ number: n, title: "issue " + n, html_url: "u" + n, ...(n === 19 ? { pull_request: {} } : {}) });
  const rows = (await run(raw))("upnext-list").children;
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((li) => li.children[0].href), ["u20", "u18", "u17", "u16", "u15"]);
  const link = rows[0].children[0];
  assert.equal(link.tag, "a");
  assert.equal(link.children[0].textContent, "#20");
  assert.ok(link.children.includes("issue 20"));
});

test("no open issues shows the muted empty row", async () => {
  const getById = await run([{ number: 3, title: "a pr", html_url: "u", pull_request: {} }]);
  const rows = getById("upnext-list").children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].className, "empty");
  assert.equal(rows[0].textContent, "Nothing queued right now.");
});

test("failed request shows an error row and the unavailable note", async () => {
  const getById = await run(new Error("x"));
  const rows = getById("upnext-list").children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].className, "empty");
  assert.match(rows[0].textContent, /Could not load the queue/);
  const note = getById("stats-note");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /unavailable/);
});

test("rows end with a time element when created_at is known, and render without it otherwise", async () => {
  const created = new Date(Date.now() - 2 * 86400000).toISOString();
  const rows = (await run([
    { number: 2, title: "new", html_url: "u2", created_at: created },
    { number: 1, title: "old", html_url: "u1" },
  ]))("upnext-list").children;
  const time = rows[0].children.at(-1);
  assert.equal(time.tag, "time");
  assert.equal(time.dateTime, created);
  assert.equal(time.textContent, "2 days ago");
  assert.ok(time.title);
  assert.equal(rows[1].children.some((c) => c.tag === "time"), false);
});
