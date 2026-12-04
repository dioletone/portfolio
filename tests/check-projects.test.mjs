// Runs scripts/check-projects.mjs against the real projects.json and against broken copies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const real = JSON.parse(readFileSync(join(root, "projects.json"), "utf8"));

function check(projects) {
  const dir = mkdtempSync(join(tmpdir(), "pj-"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(join(root, "scripts/check-projects.mjs"), join(dir, "scripts/check-projects.mjs"));
  writeFileSync(join(dir, "projects.json"), JSON.stringify(projects));
  try {
    execFileSync("node", [join(dir, "scripts/check-projects.mjs")], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

test("real projects.json passes", () => assert.equal(check(real), true));
test("unknown status fails", () => assert.equal(check([{ ...real[0], status: "bogus" }]), false));
test("non-github repo URL fails", () => assert.equal(check([{ ...real[0], repo: "http://example.com/x" }]), false));
test("duplicate names fail", () => assert.equal(check([real[0], real[0]]), false));
test("empty list fails", () => assert.equal(check([]), false));
