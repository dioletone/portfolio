import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { projectId, findIdCollisions } from "../scripts/lib/project-ids.mjs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const projects = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));

// Pulls projectId() out of app.js so the helper cannot drift from it.
const start = source.indexOf("function projectId(");
const appProjectId = vm.runInNewContext(`(${source.slice(start, source.indexOf("\n}\n", start) + 2)})`);

test("Foo Bar and foo-bar collide on project-foo-bar", () => {
  assert.deepEqual(findIdCollisions([{ name: "Foo Bar" }, { name: "other" }, { name: "foo-bar" }]), [
    { id: "project-foo-bar", names: ["Foo Bar", "foo-bar"], indexes: [0, 2] },
  ]);
});

test("precomposed and decomposed accents collide", () => {
  const found = findIdCollisions([{ name: "café" }, { name: "café" }]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].indexes, [0, 1]);
});

test("distinct names give no collisions", () => {
  assert.deepEqual(findIdCollisions([{ name: "a" }, { name: "b" }]), []);
  assert.deepEqual(findIdCollisions([]), []);
});

test("current projects.json has no collisions", () => {
  assert.deepEqual(findIdCollisions(projects), []);
});

test("three-way collision lists all entries once", () => {
  const found = findIdCollisions([{ name: "A b" }, { name: "a_b" }, { name: "A-B" }]);
  assert.deepEqual(found, [{ id: "project-a-b", names: ["A b", "a_b", "A-B"], indexes: [0, 1, 2] }]);
});

test("helper id rule matches projectId() in app.js", () => {
  for (const name of [...projects.map((p) => p.name), "Foo  Bar!", "café", "--x--", "Đà Nẵng", ""]) {
    assert.equal(projectId(name), appProjectId(name), name);
  }
});

// Property: names with equal ids always collide (seeded generator; fast-check is not installed here).
test("names giving the same id always collide", () => {
  let seed = 12345;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  const alphabet = ["a", "B", "z", "0", " ", "-", "_", "!", "é", "é", "Đ"];
  const gen = () => Array.from({ length: rand(8) }, () => alphabet[rand(alphabet.length)]).join("");
  for (let i = 0; i < 500; i++) {
    const a = gen();
    const b = gen();
    const found = findIdCollisions([{ name: a }, { name: b }]);
    assert.equal(found.length > 0, projectId(a) === projectId(b), JSON.stringify([a, b]));
  }
});
