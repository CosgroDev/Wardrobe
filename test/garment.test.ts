import assert from "node:assert/strict";
import { test } from "node:test";
import { cropFor, shopCrop, editPrompt, parseEdits, parseReading, pressedPrompt, touchesEdge } from "../src/garment.ts";

test("edits are trimmed and unknown fields dropped", () => {
  assert.deepEqual(parseEdits({ name: " Blue shirt ", type: "shirt", fit: "slim", owner: "x" }),
    { name: "Blue shirt", type: "shirt", category: "shirts", fit: "slim" });
});

test("bad edits are rejected", () => {
  for (const bad of [null, [], { name: " " }, { name: 3 }, { type: "hats" }, { fit: "baggy" }, { size: "x".repeat(31) }])
    assert.equal(typeof parseEdits(bad), "string");
});

test("a usable reading is kept", () => {
  const r = parseReading('{"kind":"item","type":"T-shirt","colour":"yellow","second_colour":"none","fit":"slim","brand":"Unknown","size":"M","legible_text":"M","detail_box":[10,20,30,40]}');
  assert.equal(r.name, "Yellow T-shirt");
  assert.equal(r.fit, "slim");
  assert.equal(r.size, "M");
  assert.equal(r.brand, "");
  assert.deepEqual(r.box, [10, 20, 30, 40]);
});

test("brand and size only count if they were read from the photo", () => {
  const brand = (brand: string, legible_text: string) => parseReading({ brand, legible_text }).brand;
  assert.equal(brand("Adidas", ""), "");
  assert.equal(brand("Slim Fit", "M SLIM FIT"), "");
  assert.equal(brand("Levin & Co", "LEVIN & CO W32 L34"), "Levin & Co");
  assert.equal(parseReading({ size: "W32 L34", legible_text: "LEVIN & CO\nW32 L34" }).size, "W32 L34");
  assert.equal(parseReading({ size: "L", legible_text: "" }).size, "");
});

test("a fit printed on the label beats the model's guess", () => {
  assert.equal(parseReading({ fit: "regular", legible_text: "M SLIM\nFIT" }).fit, "slim");
  assert.equal(parseReading({ fit: "relaxed", legible_text: "M" }).fit, "relaxed");
});

test("printed fibre content wins, and a label's own fabric is ignored", () => {
  assert.equal(parseReading({ kind: "label", material: "polyester" }).material, "");
  assert.equal(parseReading({ kind: "label", material: "polyester", fibre_content: "98% cotton" }).material, "98% cotton");
  assert.equal(parseReading({ kind: "item", material: "wool", fibre_content: "" }).material, "wool");
});

test("a broken reading falls back to blanks", () => {
  for (const bad of ["not json", null, undefined, '{"type":"hats","fit":7,"detail_box":[5,5,1,1]}']) {
    const r = parseReading(bad);
    assert.equal(r.name, "New item");
    assert.equal(r.category, "other");
    assert.equal(r.fit, "");
    assert.equal(r.kind, "item");
    assert.equal(r.box, null);
  }
});

test("crops stay square and inside the photo", () => {
  for (const box of [[0, 0, 50, 50], [950, 950, 1000, 1000], [400, 500, 480, 620]] as [number, number, number, number][]) {
    const c = cropFor(box, 1200, 1600)!;
    assert.equal(c.width, c.height);
    assert.ok(c.left >= 0 && c.top >= 0 && c.left + c.width <= 1200 && c.top + c.height <= 1600);
  }
  assert.equal(cropFor([0, 0, 1000, 1000], 1200, 1600), null);
  assert.equal(cropFor(null, 1200, 1600), null);
});

test("an item running off the frame is spotted", () => {
  const white = new Uint8Array(8 * 8 * 4).fill(255);
  assert.equal(touchesEdge(white, 8, 8), false);
  const cut = white.slice();
  for (let x = 2; x < 6; x++) cut.fill(40, (7 * 8 + x) * 4, (7 * 8 + x) * 4 + 3);
  assert.equal(touchesEdge(cut, 8, 8), true);
});

test("prompts carry the description, close-up and corrections", () => {
  const p = pressedPrompt(parseReading({ type: "T-shirt", colour: "yellow", description: "Short-sleeved." }), true);
  assert.match(p, /Yellow T-shirt, yellow\. Short-sleeved\. Image 1 is a close-up/);
  const shirt = { category: "shirts", name: "Shirt" };
  assert.match(editPrompt(shirt, "Logo missing."), /avoid them: Logo missing\./);
  assert.doesNotMatch(editPrompt(shirt), /earlier attempt/);
  assert.match(editPrompt(shirt), /freshly ironed/);
  assert.match(editPrompt({ category: "shoes", name: "Boots" }), /remove every leg/);
  assert.match(editPrompt({ category: "accessories", name: "Green cap" }), /accessory \(Green cap\)/);
  assert.doesNotMatch(editPrompt({ category: "shoes", name: "Boots" }), /ironed/);
});

test("a shop's picture is cropped with a little room, inside the screenshot", () => {
  assert.deepEqual(shopCrop({ image: 1, top: 0, left: 100, bottom: 500, right: 900 }, 1000, 2000), { left: 20, top: 0, width: 960, height: 1080 });
  assert.equal(shopCrop({ image: 0, top: 0, left: 0, bottom: 0, right: 0 }, 1000, 1000), null); // no picture
  assert.equal(shopCrop({ image: 1, top: 0, left: 0, bottom: 100, right: 100 }, 1000, 1000), null); // a thumbnail
  assert.equal(shopCrop("nonsense", 1000, 1000), null);
});

test("only a shop's picture is told what to leave out", () => {
  const item = { category: "knitwear", name: "Black hoodie" };
  assert.ok(!editPrompt(item).includes("shop"));
  assert.match(editPrompt(item, "", true), /laid over it, such as shop logos/);
});
