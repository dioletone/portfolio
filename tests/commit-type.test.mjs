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

async function run(pulls, storage, probe) {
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
  if (probe) return probe(context);
  return getById("activity-list").children;
}

const titled = (title) => ({
  number: 7,
  title,
  html_url: "u",
  created_at: "2026-12-09T10:00:00Z",
  merged_at: "2026-12-09T10:12:00Z",
  head: { ref: "x", repo: { full_name: "o/r" } },
});

const typeOf = (title) => vm.runInContext("commitType", ctx)(title);
let ctx;
await run([], undefined, (c) => (ctx = c));

test("parses the type before an optional scope and bang", () => {
  assert.equal(typeOf("feat(projects): add X"), "feat");
  assert.equal(typeOf("fix!: drop Y"), "fix");
  assert.equal(typeOf("chore(a)!: z"), "chore");
  assert.equal(typeOf("docs: y"), "docs");
});

test("returns null without a conventional prefix", () => {
  for (const t of ["Update README", "Feat: x", "feat add", "(x): y", ": y", "", undefined, "feat(a(b)): c"]) {
    assert.equal(typeOf(t), null, String(t));
  }
});

test("a parsed type is always the lowercase prefix of the title", () => {
  for (const word of ["a", "feat", "refactor", "ci"]) {
    for (const rest of ["", "(s)", "!", "(s)!"]) {
      assert.equal(typeOf(word + rest + ": t"), word);
    }
  }
});

test("a row shows the chip before the full title", async () => {
  const rows = await run([titled("feat(projects): add X")]);
  const link = rows[0].children[1].children[0];
  assert.equal(link.children[0].textContent, "#7");
  assert.equal(link.children[2].className, "commit-type");
  assert.equal(link.children[2].textContent, "feat");
  assert.equal(link.children.at(-1), "feat(projects): add X");
});

test("a row without a prefix has no chip", async () => {
  const rows = await run([titled("Update README")]);
  const link = rows[0].children[1].children[0];
  assert.deepEqual(
    link.children.map((c) => (typeof c === "string" ? c : c.className)),
    ["pr-number", " ", "Update README"],
  );
});
