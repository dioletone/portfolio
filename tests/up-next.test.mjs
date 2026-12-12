import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {} });
  }
  setAttribute(name, value) { (this.attrs ??= {})[name] = value; }
  // As in the DOM, appending a node that is already a child moves it.
  append(...nodes) {
    this.children = this.children.filter((c) => typeof c === "string" || !nodes.includes(c));
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener() {}
}

// `issues` is the open-issues response: an array, or an Error for an HTTP 500.
async function run(issues, env = {}) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) => {
      env.urls?.push(String(url));
      const body = String(url).includes("/issues?state=open") ? issues
        : String(url).includes("/pulls?state=open") ? env.pulls ?? []
        : [];
      return body instanceof Error ? { ok: false, status: 500 } : { ok: true, json: async () => body };
    },
    AbortSignal,
    sessionStorage: undefined,
    document: Object.assign(env, {
      createElement: (tag) => new Node(tag),
      getElementById: getById,
      addEventListener: (name, fn) => (env[name] = fn),
      hidden: false,
    }),
    setInterval: (fn, ms) => (env.timers?.push({ fn, ms }), 1),
    clearInterval() {},
  });
  if (env.now !== undefined) {
    context.__env = env;
    vm.runInContext("Date.now = () => __env.now", context);
  }
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById;
}

test("lists the 5 oldest open issues, oldest first, dropping pull requests, linked", async () => {
  const raw = [];
  for (let n = 10; n <= 20; n++) raw.push({ number: n, title: "issue " + n, html_url: "u" + n, ...(n === 11 ? { pull_request: {} } : {}) });
  const env = { urls: [] };
  const rows = (await run(raw, env))("upnext-list").children;
  const query = env.urls.find((u) => u.includes("/issues?state=open"));
  assert.equal(new URL(query).searchParams.get("sort"), "created");
  assert.equal(new URL(query).searchParams.get("direction"), "asc");
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.slice(0, 5).map((li) => li.children[0].href), ["u10", "u12", "u13", "u14", "u15"]);
  const link = rows[0].children[0];
  assert.equal(link.tag, "a");
  assert.equal(link.children[0].textContent, "#10");
  assert.ok(link.children.includes("issue 10"));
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

const queue = (length) => Array.from({ length }, (_, i) => ({ number: i + 1, title: "t", html_url: "u" }));

test("the heading counts all open issues, not the listed rows, excluding pull requests", async () => {
  const getById = await run([...queue(7), { number: 8, title: "a pr", html_url: "u", pull_request: {} }]);
  assert.equal(getById("upnext-count").textContent, "(7)");
  assert.equal(getById("upnext-list").children.length, 6);
});

test("a full first page shows the count as a lower bound", async () => {
  const getById = await run(queue(50));
  assert.equal(getById("upnext-count").textContent, "(50+)");
});

test("a failed request leaves the heading without a count", async () => {
  const getById = await run(new Error("x"));
  assert.equal(getById("upnext-count").textContent, "");
});

test("row times refresh every 60s from datetime, pausing while hidden", async () => {
  const start = Date.parse("2026-12-09T12:00:00Z");
  const env = { now: start, timers: [] };
  const getById = await run([
    { number: 2, title: "b", html_url: "u2", created_at: "2026-12-09T11:55:00Z" },
    { number: 1, title: "a", html_url: "u1", created_at: "2026-12-09T09:00:00Z" },
  ], env);
  const times = getById("upnext-list").children.map((li) => li.children.at(-1));
  const texts = () => times.map((t) => t.textContent);
  const titles = times.map((t) => t.title);
  assert.deepEqual(texts(), ["5 minutes ago", "3 hours ago"]);
  assert.deepEqual(env.timers.map((t) => t.ms), [60000]);

  env.now = start + 3600 * 1000;
  env.timers[0].fn();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);

  env.hidden = true;
  env.now = start + 2 * 3600 * 1000;
  env.timers[0].fn();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);
  env.visibilitychange();
  assert.deepEqual(texts(), ["1 hour ago", "4 hours ago"]);

  env.hidden = false;
  env.visibilitychange();
  assert.deepEqual(texts(), ["2 hours ago", "5 hours ago"]);
  assert.deepEqual(times.map((t) => t.title), titles);
  assert.deepEqual(times.map((t) => t.dateTime), ["2026-12-09T11:55:00Z", "2026-12-09T09:00:00Z"]);
});

const pull = (ref, url, repo = "dioletone/portfolio") => ({ html_url: url, head: { ref, repo: repo && { full_name: repo } } });
const marker = (row) => row.children.find((c) => c.className?.startsWith("in-progress"));

test("marks only the listed issue that has an open loop pull request, linking to it", async () => {
  const env = { urls: [], pulls: [pull("loop/issue-2", "pr2"), pull("loop/issue-99", "pr99"), pull("feature/issue-1", "x")] };
  const rows = (await run(queue(3), env))("upnext-list").children;
  const link = marker(rows[1]);
  assert.equal(link.tag, "a");
  assert.equal(link.href, "pr2");
  assert.equal(link.textContent, "In progress");
  assert.equal(link.className, "in-progress status status-building");
  assert.deepEqual(rows.map((row) => Boolean(marker(row))), [false, true, false]);
  const query = env.urls.filter((u) => u.includes("/pulls?state=open"));
  assert.equal(query.length, 1);
  assert.equal(new URL(query[0]).searchParams.get("per_page"), "50");
});

test("no matching pull request, or one from a fork or deleted repository, marks nothing", async () => {
  const pulls = [pull("loop/issue-12", "a"), pull("loop/issue-1-retry", "b"), pull("loop/issue-2", "c", "someone/portfolio"), pull("loop/issue-3", "d", null)];
  const rows = (await run(queue(3), { pulls }))("upnext-list").children;
  assert.equal(rows.length, 3);
  assert.equal(rows.some(marker), false);
});

test("a failed open-pulls request leaves all rows unmarked and adds no error row or note", async () => {
  const getById = await run(queue(3), { pulls: new Error("x") });
  const rows = getById("upnext-list").children;
  assert.equal(rows.length, 3);
  assert.equal(rows.some(marker), false);
  assert.equal(rows.some((row) => row.className === "empty"), false);
  // The mock search responses already set the note; the failure must not change it.
  assert.equal(getById("stats-note").textContent, (await run(queue(3)))("stats-note").textContent);
  assert.equal(getById("upnext-count").textContent, "(3)");
});

test("loopIssue reads the number from any loop branch and nothing from other names", () => {
  const context = vm.createContext({});
  vm.runInContext(source.match(/function loopIssue[\s\S]*?\n}/)[0], context);
  for (let i = 0; i < 500; i++) {
    const n = Math.floor(Math.random() * 1e9);
    assert.equal(context.loopIssue("loop/issue-" + n), n);
    for (const ref of ["x/loop/issue-" + n, "loop/issue-" + n + "-x", "loop/issue--" + n, "issue-" + n]) {
      assert.equal(context.loopIssue(ref), null, ref);
    }
  }
});

const chip = (row) => row.children.find((c) => c.className === "size");

// Checks the chip's hidden prefix and title, and returns its visible text.
function chipSize(row) {
  const size = chip(row);
  if (!size) return null;
  const [prefix, visible, ...rest] = size.children;
  assert.deepEqual([prefix.className, prefix.textContent, rest.length], ["visually-hidden", "Size ", 0]);
  assert.equal(size.title, { XS: "≤50 changed lines", S: "≤150 changed lines" }[visible]);
  return visible;
}

test("a row shows the size from its issue body, and no chip without one", async () => {
  const bodies = ["Value: x\r\nSize: XS (≤50 changed lines)\r\n", "Size: S", "no size line", null, undefined, "Size: M", "The Size: XS"];
  for (let i = 0; i < bodies.length; i += 5) {
    const raw = bodies.slice(i, i + 5).map((body, n) => ({ number: n + 1, title: "t", html_url: "u", body }));
    const rows = (await run(raw))("upnext-list").children;
    assert.equal(rows.length, raw.length);
    assert.deepEqual(rows.map(chipSize), i === 0 ? ["XS", "S", null, null, null] : [null, null]);
  }
});

test("the size chip is kept alongside the time and the In progress marker", async () => {
  const raw = [{ number: 1, title: "t", html_url: "u", created_at: "2026-12-09T09:00:00Z", body: "Size: S" }];
  const [row] = (await run(raw, { pulls: [pull("loop/issue-1", "pr1")] }))("upnext-list").children;
  assert.equal(chip(row).tag, "span");
  assert.equal(chipSize(row), "S");
  assert.ok(row.children.some((c) => c.tag === "time"));
  assert.equal(marker(row).href, "pr1");
});

test("the cached queue keeps the size but not the issue body", async () => {
  const stored = new Map();
  const context = vm.createContext({
    fetch: async () => ({ ok: true, json: async () => [{ number: 1, title: "t", html_url: "u", body: "Size: XS\nDepends-on: #42\nsecret-body-text" }] }),
    AbortSignal,
    sessionStorage: { getItem: () => null, setItem: (k, v) => stored.set(k, v) },
    document: { createElement: (tag) => new Node(tag), getElementById: () => new Node("div"), addEventListener() {} },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const [, value] = [...stored].find(([key]) => key.includes("issues?state=open"));
  assert.equal(JSON.parse(value).data.items[0].size, "XS");
  assert.equal(JSON.parse(value).data.items[0].dependsOn, 42);
  assert.equal(value.includes("secret-body-text"), false);
});

test("issueSize reads XS or S from a Size line anywhere in a body, and nothing otherwise", () => {
  const context = vm.createContext({});
  vm.runInContext(source.match(/function issueSize[\s\S]*?\n}/)[0], context);
  const noise = () => Array.from({ length: Math.floor(Math.random() * 4) }, () => "line " + Math.random()).join("\n");
  for (let i = 0; i < 500; i++) {
    const size = Math.random() < 0.5 ? "XS" : "S";
    const spaces = " ".repeat(Math.floor(Math.random() * 3));
    assert.equal(context.issueSize(noise() + "\nSize:" + spaces + size + "\n" + noise()), size);
    assert.equal(context.issueSize(noise() + "\nSize:" + spaces + size + "x\n" + noise()), null);
    assert.equal(context.issueSize(noise()), null);
  }
});

const waits = (row) => row.children.find((c) => c.className === "waits-on");

test("a row with a Depends-on line says which issue it waits on, linking to it", async () => {
  const blocked = { number: 43, title: "t", html_url: "u", body: "Value: x\r\nDepends-on: #42\r\n" };
  const [row] = (await run([blocked, { number: 42, title: "blocker", html_url: "u42" }]))("upnext-list").children;
  const link = waits(row);
  assert.equal(link.tag, "a");
  assert.equal(link.textContent, "#42");
  assert.equal(link.href, "https://github.com/dioletone/portfolio/issues/42");
  assert.equal(row.children[row.children.indexOf(link) - 1], " · waits on ");
  assert.equal(link.title, "Waits on #42: blocker");
  assert.equal(link.attrs["aria-label"], "Waits on #42: blocker");
});

test("a blocker missing from a single page is closed, so the row does not wait on it", async () => {
  const [row] = (await run([{ number: 43, title: "t", html_url: "u", body: "Depends-on: #42" }, ...queue(3)]))("upnext-list").children;
  assert.equal(waits(row), undefined);
  assert.equal(row.children.includes(" · waits on "), false);
});

test("a full page keeps the wait on a blocker that is not loaded", async () => {
  const raw = [{ number: 100, title: "t", html_url: "u", body: "Depends-on: #99" }, ...queue(49)];
  assert.equal(raw.length, 50);
  const [row] = (await run(raw))("upnext-list").children;
  assert.equal(waits(row).textContent, "#99");
  assert.equal(waits(row).title, undefined);
  assert.equal(waits(row).attrs, undefined);
});

test("a row without a Depends-on line is unchanged", async () => {
  const bodies = [undefined, null, "no dependency", "This Depends-on: #42", "Depends-on: 42"];
  const raw = bodies.map((body, n) => ({ number: n + 1, title: "t", html_url: "u", body }));
  const rows = (await run(raw))("upnext-list").children;
  assert.equal(rows.length, bodies.length);
  for (const row of rows) assert.deepEqual(row.children.map((c) => c.tag), ["a"]);
});

test("issueDependsOn reads the number from a Depends-on line anywhere in a body, and nothing otherwise", () => {
  const context = vm.createContext({});
  vm.runInContext(source.match(/function issueDependsOn[\s\S]*?\n}/)[0], context);
  const noise = () => Array.from({ length: Math.floor(Math.random() * 4) }, () => "line " + Math.random()).join("\n");
  for (let i = 0; i < 500; i++) {
    const n = 1 + Math.floor(Math.random() * 1e9);
    const spaces = " ".repeat(Math.floor(Math.random() * 3));
    assert.equal(context.issueDependsOn(noise() + "\nDepends-on:" + spaces + "#" + n + "\n" + noise()), n);
    assert.equal(context.issueDependsOn(noise() + "\nsee Depends-on: #" + n + "\n" + noise()), null);
    assert.equal(context.issueDependsOn(noise()), null);
  }
});

const valueLine = (row) => row.children.find((c) => c.className === "value");

test("a row shows its Value line as plain text, last in the row", async () => {
  const raw = [{ number: 1, title: "t", html_url: "u", created_at: "2026-12-09T09:00:00Z", body: "Value: <b>faster</b> pages\r\nSize: S" }];
  const [row] = (await run(raw))("upnext-list").children;
  const line = valueLine(row);
  assert.equal(line.tag, "span");
  assert.equal(line.textContent, "<b>faster</b> pages");
  assert.equal(line.children.length, 0);
  assert.equal(row.children.at(-1), line);
});

test("the In progress marker stays above the Value line", async () => {
  const raw = [{ number: 1, title: "t", html_url: "u", body: "Value: v" }];
  const [row] = (await run(raw, { pulls: [pull("loop/issue-1", "pr1")] }))("upnext-list").children;
  assert.deepEqual(row.children.slice(1).map((c) => c.className ?? c), [" · ", "in-progress status status-building", "value"]);
});

test("a row without a Value line is unchanged", async () => {
  const raw = [undefined, null, "no value", "The Value: x", "Value:   \nnext"].map((body, n) => ({ number: n + 1, title: "t", html_url: "u", body }));
  const rows = (await run(raw))("upnext-list").children;
  assert.equal(rows.length, raw.length);
  for (const row of rows) assert.deepEqual(row.children.map((c) => c.tag), ["a"]);
});

test("an entry cached before the value was kept renders without a Value line", async () => {
  const data = { items: [{ number: 1, title: "t", url: "u" }], full: false };
  const sessionStorage = { getItem: (k) => (k.includes("issues?state=open") ? JSON.stringify({ at: Date.now(), data }) : null), setItem() {} };
  const list = new Node("ol");
  const context = vm.createContext({
    fetch: async () => ({ ok: true, json: async () => [] }),
    AbortSignal,
    sessionStorage,
    document: { createElement: (tag) => new Node(tag), getElementById: (id) => (id === "upnext-list" ? list : new Node("div")), addEventListener() {} },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(list.children[0].children.map((c) => c.tag), ["a"]);
});

test("issueValue reads the trimmed rest of a Value line, and nothing otherwise", () => {
  const context = vm.createContext({});
  vm.runInContext(source.match(/function issueValue[\s\S]*?\n}/)[0], context);
  for (const body of [null, undefined, "", "Value:", "Value: \r\nnext line", "see Value: x", " Value: x"]) {
    assert.equal(context.issueValue(body), null, JSON.stringify(body));
  }
  const noise = () => Array.from({ length: Math.floor(Math.random() * 4) }, () => "line " + Math.random()).join("\n");
  for (let i = 0; i < 500; i++) {
    const text = "v " + Math.random() + " <i>&";
    const pad = " ".repeat(Math.floor(Math.random() * 3));
    const eol = Math.random() < 0.5 ? "\n" : "\r\n";
    assert.equal(context.issueValue(noise() + eol + "Value:" + pad + text + pad + eol + noise()), text);
    assert.equal(context.issueValue(noise()), null);
  }
});

const text = (node) => (typeof node === "string" ? node : node.textContent + node.children.map(text).join(""));

test("an in-progress issue below the five rows gets a Building now line linking the issue and the pull request", async () => {
  const raw = queue(7).map((issue) => ({ ...issue, title: "title " + issue.number, html_url: "u" + issue.number }));
  const getById = await run(raw, { pulls: [pull("loop/issue-7", "pr7")] });
  const line = getById("upnext-now");
  assert.equal(line.hidden, false);
  assert.equal(text(line), "Building now: #7 title 7 · In progress");
  const [, issue, , link] = line.children;
  assert.equal(issue.href, "u7");
  assert.equal(link.href, "pr7");
  assert.equal(link.className, "in-progress status status-building");
  const rows = getById("upnext-list").children;
  assert.deepEqual(rows.slice(0, 5).map((row) => row.children[0].href), ["u1", "u2", "u3", "u4", "u5"]);
  assert.equal(rows.some(marker), false);
  assert.equal(getById("upnext-count").textContent, "(7)");
});

test("the Building now line stays hidden for a listed, closed or unmatched issue and for failed requests", async () => {
  const cases = [
    { pulls: [pull("loop/issue-5", "pr")] },
    { pulls: [pull("loop/issue-99", "pr")] },
    { pulls: [pull("loop/issue-7", "pr", "someone/portfolio")] },
    { pulls: [] },
    { pulls: new Error("x") },
    { issues: new Error("x"), pulls: [pull("loop/issue-7", "pr")] },
  ];
  for (const { issues = queue(7), pulls } of cases) {
    const line = (await run(issues, { pulls }))("upnext-now");
    assert.equal(line.hidden, true);
    assert.deepEqual(line.children, []);
  }
});

test("a listed in-progress issue does not hide the line for one below the rows", async () => {
  const getById = await run(queue(7), { pulls: [pull("loop/issue-1", "pr1"), pull("loop/issue-6", "pr6")] });
  assert.equal(getById("upnext-now").children.at(-1).href, "pr6");
  assert.equal(marker(getById("upnext-list").children[0]).href, "pr1");
});

test("a reload that no longer finds a loop pull request removes the Building now line", async () => {
  const env = { now: Date.parse("2026-12-09T12:00:00Z"), pulls: [pull("loop/issue-7", "pr7")] };
  const getById = await run(queue(7), env);
  assert.equal(getById("upnext-now").hidden, false);
  env.pulls = [];
  env.now += 3600 * 1000;
  env.visibilitychange();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(getById("upnext-now").hidden, true);
  assert.deepEqual(getById("upnext-now").children, []);
});

test("the page ships the Building now line hidden, above the list", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<p id="upnext-now" class="upnext-now" hidden><\/p>\s*<ol id="upnext-list"/);
});

test("a queued issue with a conventional-commit title shows its type between the number and the title", async () => {
  const raw = [{ number: 5, title: "feat(seo): describe the site", html_url: "u5" }, { number: 6, title: "plain title", html_url: "u6" }];
  const [typed, plain] = (await run(raw))("upnext-list").children;
  const link = typed.children[0];
  assert.equal(text(link), "#5 feat feat(seo): describe the site");
  assert.equal(link.children[2].className, "commit-type");
  assert.equal(link.children[2].textContent, "feat");
  assert.equal(link.href, "u5");
  assert.equal(plain.children[0].children.some((c) => c.className === "commit-type"), false);
  assert.equal(text(plain.children[0]), "#6 plain title");
});

test("the Building now line shows the commit type of the issue", async () => {
  const raw = queue(7).map((issue) => ({ ...issue, title: issue.number === 7 ? "fix(x): y" : "title " + issue.number, html_url: "u" + issue.number }));
  const line = (await run(raw, { pulls: [pull("loop/issue-7", "pr7")] }))("upnext-now");
  assert.equal(text(line), "Building now: #7 fix fix(x): y · In progress");
  assert.equal(line.children[1].children[2].className, "commit-type");
});
