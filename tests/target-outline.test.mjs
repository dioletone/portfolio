import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");

test("the card named by the fragment has a 2px signal outline, with no shadow or gradient", () => {
  const rules = [...css.matchAll(/^\.project:target\s*\{([^}]*)\}/gm)];
  assert.equal(rules.length, 1);
  assert.equal(rules[0][1].trim(), "outline: 2px solid var(--signal);");
});

// Both selectors have the same specificity, so the later rule wins while the linked card is hovered.
test("the :target rule comes after the hover outline, so hovering keeps the signal colour", () => {
  assert.ok(css.indexOf(".project:target {") > css.indexOf(".project:hover {"));
});
