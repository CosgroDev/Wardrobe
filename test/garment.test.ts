import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDescription, parseEdits, pressedPrompt } from "../src/garment.ts";

test("edits are trimmed and unknown fields dropped", () => {
  assert.deepEqual(parseEdits({ name: " Blue shirt ", category: "shirts", owner: "x" }), { name: "Blue shirt", category: "shirts" });
});

test("bad edits are rejected", () => {
  for (const bad of [null, [], { name: " " }, { name: 3 }, { category: "hats" }, { size: "x".repeat(31) }])
    assert.equal(typeof parseEdits(bad), "string");
});

test("a usable description is kept", () => {
  const d = parseDescription('{"name":"Mustard tee","category":"t-shirts","colour":"mustard"}');
  assert.equal(d.name, "Mustard tee");
  assert.equal(d.category, "t-shirts");
  assert.equal(d.material, "");
});

test("a broken description falls back to blanks", () => {
  for (const bad of ["not json", null, undefined, '{"category":"hats"}']) {
    const d = parseDescription(bad);
    assert.equal(d.name, "New item");
    assert.equal(d.category, "other");
  }
});

test("the prompt names the item", () => {
  const prompt = pressedPrompt(parseDescription({ name: "Mustard tee", colour: "mustard", description: "Short-sleeved." }));
  assert.match(prompt, /\(Mustard tee, mustard\)\. Short-sleeved\./);
});
