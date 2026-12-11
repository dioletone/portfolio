import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const GENERIC = "Some GitHub data is unavailable (error or rate limit). Try again later.";
const limited = (time) => "GitHub rate limit reached; try again after " + time + ".";

class Node {
  constructor() {
    Object.assign(this, { children: [], textContent: "", hidden: true, style: {} });
  }
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
}

// Local wall-clock time today, as the Unix seconds the header carries.
const unix = (hours, minutes) => String(new Date(2026, 11, 11, hours, minutes, 30).getTime() / 1000);

const failure = (status, remaining, reset) => ({
  ok: false,
  status,
  headers: { get: (name) => ({ "x-ratelimit-remaining": remaining, "x-ratelimit-reset": reset })[name] ?? null },
});

// `respond` maps a GitHub URL to its response. Returns the stats note once all requests settle.
async function noteFor(respond) {
  const byId = new Map();
  const getById = (id) => {
    if (!byId.has(id)) byId.set(id, new Node());
    return byId.get(id);
  };
  const context = vm.createContext({
    fetch: async (url) =>
      String(url).startsWith("https://api.github.com/") ? respond(String(url)) : { ok: true, json: async () => [] },
    AbortSignal,
    sessionStorage: undefined,
    document: { createElement: () => new Node(), getElementById: getById, addEventListener() {} },
    setInterval: () => 1,
    clearInterval() {},
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return getById("stats-note");
}

test("a rate-limited response names the local reset time, for 403 and 429", async () => {
  for (const status of [403, 429]) {
    const note = await noteFor(() => failure(status, "0", unix(9, 5)));
    assert.equal(note.textContent, limited("09:05"));
    assert.equal(note.hidden, false);
  }
});

test("other failures keep the generic note", async () => {
  const responses = [
    () => ({ ok: false, status: 500 }),
    () => ({ ok: false, status: 403 }),
    () => { throw new TypeError("network"); },
    () => failure(500, "0", unix(9, 5)),
    () => failure(403, "12", unix(9, 5)),
    () => failure(403, "0", null),
    () => failure(403, "0", "soon"),
    () => failure(429, null, unix(9, 5)),
  ];
  for (const respond of responses) {
    assert.equal((await noteFor(respond)).textContent, GENERIC);
  }
});

test("the latest reset time wins, whichever request fails last", async () => {
  const later = (url) => url.includes("/issues?state=open");
  const earlier = (url) => url.includes("is%3Apr");
  for (const pick of [later, earlier]) {
    const note = await noteFor((url) => failure(403, "0", pick(url) ? unix(23, 40) : unix(14, 0)));
    assert.equal(note.textContent, limited("23:40"));
  }
});

test("a failure without headers does not replace a known reset time", async () => {
  for (const match of ["/search/", "/repos/"]) {
    const note = await noteFor((url) =>
      url.includes(match) ? failure(403, "0", unix(14, 0)) : { ok: false, status: 500 }
    );
    assert.equal(note.textContent, limited("14:00"));
  }
});
