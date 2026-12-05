// Runs scripts/check-projects.mjs against the real projects.json and against broken copies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const real = JSON.parse(readFileSync(join(root, "projects.json"), "utf8"));

function run(projects) {
  const dir = mkdtempSync(join(tmpdir(), "pj-"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(join(root, "scripts/check-projects.mjs"), join(dir, "scripts/check-projects.mjs"));
  writeFileSync(join(dir, "projects.json"), JSON.stringify(projects));
  return spawnSync("node", [join(dir, "scripts/check-projects.mjs")], { encoding: "utf8" });
}
const check = (projects) => run(projects).status === 0;
const without = (key) => Object.fromEntries(Object.entries(real[0]).filter(([k]) => k !== key));

test("real projects.json passes", () => assert.equal(check(real), true));
test("unknown status fails", () => assert.equal(check([{ ...real[0], status: "bogus" }]), false));
test("non-github repo URL fails", () => assert.equal(check([{ ...real[0], repo: "http://example.com/x" }]), false));
test("duplicate names fail", () => assert.equal(check([real[0], real[0]]), false));
test("empty list fails", () => assert.equal(check([]), false));

test("unknown key fails, naming the key and index", () => {
  const { status, stderr } = run([real[0], { ...real[1], summery: "typo" }]);
  assert.equal(status, 1);
  assert.match(stderr, /projects\[1\] has unknown key "summery"/);
});
test("duplicate tag fails", () => {
  const { status, stderr } = run([{ ...real[0], tags: ["html", "html"] }]);
  assert.equal(status, 1);
  assert.match(stderr, /projects\[0\]\.tags must not contain duplicates/);
});
test("same tag in two entries passes", () =>
  assert.equal(check([real[0], { ...real[1], tags: real[0].tags }]), true));
test("http url fails", () => assert.equal(check([{ ...real[0], url: "http://example.com" }]), false));
test("omitted url passes", () => assert.equal(check([without("url")]), true));
test("impossible started date fails", () => assert.equal(check([{ ...real[0], started: "2026-02-30" }]), false));
test("null started and repo pass", () => assert.equal(check([{ ...real[0], started: null, repo: null }]), true));
for (const key of ["started", "repo"]) {
  test(`missing ${key} fails as required`, () => {
    const { status, stderr } = run([without(key)]);
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`projects\\[0\\]\\.${key} is required`));
  });
}
test("whitespace-padded tag fails", () => assert.equal(check([{ ...real[0], tags: [" html "] }]), false));
