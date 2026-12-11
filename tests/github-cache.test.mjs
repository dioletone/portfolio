import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const NOW = Date.parse("2026-06-15T12:00:00Z");
const MINUTE = 60 * 1000;
const QUERY = "issues?state=closed&per_page=50";
const KEY = "gh:" + QUERY;

// Runs app.js with a fetch that never settles (so its top-level requests stay pending),
// then swaps in `fetch` for the calls a test makes itself.
function load({ fetch, storage = new Map(), blocked = false } = {}) {
  const note = { textContent: "", hidden: true, append() {} };
  const sessionStorage = {
    getItem: (k) => {
      if (blocked) throw new Error("SecurityError");
      return storage.has(k) ? storage.get(k) : null;
    },
    setItem: (k, v) => {
      if (blocked) throw new Error("SecurityError");
      storage.set(k, v);
    },
  };
  const context = vm.createContext({
    fetch: () => new Promise(() => {}),
    AbortSignal,
    sessionStorage,
    document: { createElement: () => ({}), getElementById: (id) => (id === "stats-note" ? note : null) },
  });
  vm.runInContext("Date.now = () => " + NOW, context);
  vm.runInContext(source, context);
  const calls = [];
  context.fetch = (...args) => {
    calls.push(args);
    return fetch(...args);
  };
  return { context, storage, note, calls };
}

const cached = (minutesAgo, items = [1, 2]) =>
  JSON.stringify({ at: NOW - minutesAgo * MINUTE, data: { items, full: false } });
const ok = (raw) => async () => ({ ok: true, json: async () => raw });
const rateLimited = async () => ({ ok: false, status: 403 });
const pick = (x) => x.number;
// Values from the vm context have another realm's prototypes; compare as plain JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("fresh cache is returned without fetching", async () => {
  const app = load({ fetch: rateLimited, storage: new Map([[KEY, cached(5)]]) });
  const data = await app.context.githubList(QUERY, pick);
  assert.deepEqual(plain(data), { items: [1, 2], full: false });
  assert.equal(app.calls.length, 0);
});

test("expired cache is refreshed when the fetch succeeds", async () => {
  const app = load({ fetch: ok([{ number: 7 }]), storage: new Map([[KEY, cached(20)]]) });
  const data = await app.context.githubList(QUERY, pick);
  assert.deepEqual(plain(data), { items: [7], full: false });
  assert.equal(app.calls.length, 1);
  assert.deepEqual(JSON.parse(app.storage.get(KEY)), { at: NOW, data: { items: [7], full: false } });
});

test("expired cache is returned marked stale when the fetch fails", async () => {
  for (const fetch of [rateLimited, async () => { throw new TypeError("network"); }]) {
    const app = load({ fetch, storage: new Map([[KEY, cached(25)]]) });
    const data = await app.context.githubList(QUERY, pick);
    assert.deepEqual(plain(data), { items: [1, 2], full: false, stale: true, at: NOW - 25 * MINUTE });
    // The stale entry keeps its original timestamp.
    assert.equal(JSON.parse(app.storage.get(KEY)).at, NOW - 25 * MINUTE);
  }
});

test("a failed fetch with no usable cache still throws", async () => {
  for (const options of [
    { storage: new Map() },
    { storage: new Map([[KEY, "not json"]]) },
    { storage: new Map([[KEY, JSON.stringify({ data: { items: [] } })]]) },
    { blocked: true },
  ]) {
    const app = load({ fetch: rateLimited, ...options });
    await assert.rejects(app.context.githubList(QUERY, pick), /HTTP 403/);
  }
});

test("stale data sets the note with its age; fresh data leaves it alone", () => {
  const app = load({ fetch: rateLimited });
  app.context.noteIfStale({ items: [], full: false });
  assert.equal(app.note.hidden, true);
  app.context.noteIfStale({ items: [], full: false, stale: true, at: NOW - 25 * MINUTE });
  assert.equal(app.note.hidden, false);
  assert.equal(app.note.textContent, "Showing cached GitHub data from 25 minutes ago; it may be out of date.");
  // With two stale lists the older age is shown, whichever arrives first.
  app.context.noteIfStale({ items: [], full: false, stale: true, at: NOW - 3 * 3600 * 1000 });
  app.context.noteIfStale({ items: [], full: false, stale: true, at: NOW - 15 * MINUTE });
  assert.equal(app.note.textContent, "Showing cached GitHub data from 3 hours ago; it may be out of date.");
});

test("missing data wins over stale data in the note", () => {
  const unavailable = "Some GitHub data is unavailable (error or rate limit). Try again later.";
  const app = load({ fetch: rateLimited });
  app.context.noteIfStale({ items: [], full: false, stale: true, at: NOW - 25 * MINUTE });
  app.context.showUnavailable();
  assert.equal(app.note.textContent, unavailable);
  app.context.noteIfStale({ items: [], full: false, stale: true, at: NOW - 40 * MINUTE });
  assert.equal(app.note.textContent, unavailable);
});
