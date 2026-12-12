import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", hidden: false, style: {}, listeners: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
}

// `count` merged pull requests numbered from `first`, newest first.
const merged = (count, first = 1) => Array.from({ length: count }, (_, i) => ({
  number: first + i,
  title: "pr " + (first + i),
  html_url: "u" + (first + i),
  created_at: "2026-11-01T00:00:00Z",
  merged_at: new Date(Date.parse("2026-12-01T00:00:00Z") - (first + i) * 3600000).toISOString(),
}));

async function run(pages) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node("div"));
    return byId.get(id);
  };
  const env = { focused: [], urls: [], pages };
  const context = vm.createContext({
    __env: env,
    fetch: async (url) => {
      url = String(url);
      env.urls.push(url);
      if (!url.includes("/pulls?state=closed")) return { ok: true, json: async () => [] };
      const page = Number(/&page=(\d+)/.exec(url)?.[1] ?? 1);
      const body = env.pages[page - 1];
      if (body instanceof Error) throw body;
      if (typeof body === "number") return { ok: false, status: body, json: async () => ({}) };
      return { ok: true, json: async () => body };
    },
    AbortSignal,
    sessionStorage: undefined,
    document: {
      createElement: (tag) => {
        const node = new Node(tag);
        node.focus = () => env.focused.push(node);
        return node;
      },
      getElementById: getById,
      addEventListener() {},
      hidden: false,
    },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext("Date.now = () => Date.parse('2026-12-12T12:00:00Z')", context);
  vm.runInContext(source, context);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  return { env, list: getById("activity-list"), settle, chart: () => getById("activity-chart"), context };
}

const find = (node, tag) => (node.tag === tag ? node : (node.children ?? []).map((c) => find(c, tag)).find(Boolean));
const hrefs = (list) => list.children.map((li) => find(li, "a")?.href).filter(Boolean);
const button = (list) => find(list.children.at(-1), "button");
const upTo = (n) => Array.from({ length: n }, (_, i) => "u" + (i + 1));

test("a short first page that was not full shows no Load older button", async () => {
  const { list } = await run([merged(12)]);
  assert.equal(list.children.filter((li) => li.className === "more").length, 1);
  assert.equal(button(list).textContent, "Show more (4 more loaded)");
  assert.equal(find(list, "button").textContent.includes("Load older"), false);
});

test("a full first page of 8 or fewer merged rows ends with Load older", async () => {
  const page = [...merged(5), ...Array.from({ length: 45 }, (_, i) => ({ number: 900 + i, closed_at: "2026-11-02T00:00:00Z" }))];
  const { list } = await run([page]);
  assert.equal(page.length, 50);
  assert.equal(list.children.length, 6);
  assert.equal(button(list).textContent, "Load older");
});

test("a full page with more than 8 rows offers Load older only after Show more", async () => {
  const { list } = await run([merged(50), merged(3, 51)]);
  assert.equal(list.children.length, 9);
  assert.equal(button(list).textContent, "Show more (42 more loaded)");
  button(list).listeners.click();
  assert.equal(list.children.length, 51);
  assert.equal(button(list).textContent, "Load older");
});

test("Load older appends page 2 rows, focuses the first, and goes away on a short page", async () => {
  const { env, list, settle } = await run([merged(50), merged(3, 51)]);
  button(list).listeners.click();
  button(list).onclick();
  await settle();
  assert.ok(env.urls.some((u) => u.endsWith("&per_page=50&page=2")));
  assert.deepEqual(hrefs(list), upTo(53));
  assert.equal(find(list.children.at(-1), "button"), undefined);
  assert.equal(env.focused.at(-1), list.children[50].link);
  assert.equal(list.children[50].link, find(list.children[50], "a"));
});

test("Load older skips pull requests already listed and focuses the first added row", async () => {
  const { env, list, settle } = await run([merged(50), [...merged(2, 49), ...merged(3, 51)]]);
  button(list).listeners.click();
  button(list).onclick();
  await settle();
  assert.deepEqual(hrefs(list), upTo(53));
  assert.equal(env.focused.at(-1), list.children[50].link);
  assert.equal(list.children[50].link.href, "u51");
});

test("Load older with only already listed pull requests adds nothing, focuses nothing, and keeps a full page's button", async () => {
  const dupes = merged(50);
  const { env, list, settle } = await run([merged(50), dupes]);
  button(list).listeners.click();
  const focusedBefore = env.focused.length;
  button(list).onclick();
  await settle();
  assert.deepEqual(hrefs(list), upTo(50));
  assert.equal(env.focused.length, focusedBefore);
  assert.equal(button(list).textContent, "Load older");
});

test("the button stays while the older page was also full", async () => {
  const { env, list, settle } = await run([merged(50), merged(50, 51), merged(1, 101)]);
  button(list).listeners.click();
  button(list).onclick();
  await settle();
  assert.equal(list.children.length, 101);
  assert.equal(button(list).textContent, "Load older");
  button(list).onclick();
  await settle();
  assert.ok(env.urls.some((u) => u.endsWith("&page=3")));
  assert.equal(hrefs(list).length, 101);
  assert.equal(find(list.children.at(-1), "button"), undefined);
});

for (const [name, failure, cause] of [
  ["HTTP error", 500, "HTTP 500"],
  ["network error", new TypeError("fail"), "network error"],
]) {
  test("a " + name + " on the older page shows a note with a retry and keeps the rows", async () => {
    const { env, list, settle } = await run([merged(50), failure]);
    button(list).listeners.click();
    button(list).onclick();
    await settle();
    const note = list.children.at(-1);
    assert.equal(note.children[0].textContent, "Could not load older pull requests");
    assert.equal(note.children[1], " (" + cause + ") ");
    assert.equal(hrefs(list).length, 50);
    env.pages[1] = merged(2, 51);
    note.children[2].onclick();
    await settle();
    assert.deepEqual(hrefs(list), upTo(52));
    assert.equal(find(list.children.at(-1), "button"), undefined);
  });
}

const DAY = 86400000;
const NOW = Date.parse("2026-12-12T12:00:00Z");
// `n` merged pull requests numbered from `first`, all `agoDays` days before the stubbed now.
const mergedAt = (n, agoDays, first) => Array.from({ length: n }, (_, i) => ({
  number: first + i, title: "p" + (first + i), html_url: "u" + (first + i),
  created_at: "2026-11-01T00:00:00Z", merged_at: new Date(NOW - agoDays * DAY - i * 60000).toISOString(),
}));
// Chart children: [bars, axis, summary, days].
const runWithChart = async (pages) => {
  const r = await run(pages);
  if (r.list.children.length >= 9) button(r.list).listeners.click();
  return r;
};

test("Load older fills the not-loaded days once a short page reaches back past 14 days", async () => {
  const first = [...mergedAt(5, 5, 1), ...Array.from({ length: 45 }, (_, i) => ({ number: 900 + i, closed_at: "2026-12-10T00:00:00Z" }))];
  const { list, settle, chart } = await runWithChart([first, [...mergedAt(1, 10, 101), ...mergedAt(1, 20, 102)]]);
  assert.ok(chart().children[4].children.some((li) => li.textContent.endsWith("not loaded")));
  assert.ok(/^\d+\+ pull requests/.test(chart().children[2].textContent));
  button(list).onclick();
  await settle();
  const [, , summary, , days] = chart().children;
  assert.ok(days.children.every((li) => /: \d+ merged$/.test(li.textContent)));
  assert.ok(summary.textContent.startsWith("6 pull requests merged in the last 14 days"));
});

test("a full older page leaves only the days before its oldest merge not loaded", async () => {
  const first = mergedAt(50, 2, 1);
  const older = mergedAt(50, 9, 101);
  const { list, settle, chart } = await runWithChart([first, older]);
  button(list).onclick();
  await settle();
  const days = chart().children[4].children.map((li) => li.textContent);
  assert.ok(days[0].endsWith("not loaded"));
  assert.ok(days.at(-1).endsWith("merged"));
  assert.ok(days.some((t) => t.endsWith("not loaded")) && days.some((t) => /: \d+ merged$/.test(t)));
  assert.ok(/^\d+\+ pull requests/.test(chart().children[2].textContent));
});

test("a page that arrives after a reload leaves the chart as it is", async () => {
  const { list, settle, chart, context } = await runWithChart([mergedAt(50, 2, 1), mergedAt(2, 20, 101)]);
  const before = chart().children;
  button(list).onclick();
  vm.runInContext("activityRender++", context);
  await settle();
  assert.equal(chart().children, before);
});
