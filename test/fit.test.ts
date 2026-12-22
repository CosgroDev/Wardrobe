import assert from "node:assert/strict";
import { test } from "node:test";
import { closest, groupOf, guessType, normaliseModelChart, similar, tidyMeasures, verdictFor, type Yardstick } from "../src/fit.ts";

const chart = (keys: string[], rows: [string, ...number[]][]) => normaliseModelChart({
  unit: "cm", notes: [], warnings: [],
  columns: keys.map((key) => ({ key, label_original: key, label_en: key, basis: "unknown" })),
  rows: rows.map(([size, ...values]) => ({ size, values })),
});
const hoodie = chart(["shoulder", "chest", "length", "sleeve"],
  [["S", 45, 50, 62, 60], ["M", 47, 52, 65, 62], ["L", 49, 55, 68, 65], ["XL", 52, 59, 71, 67], ["XXL", 54, 63, 73, 69]]);
const y = (id: string, type: string, measures: Yardstick["measures"]): Yardstick => ({ id, item_id: null, name: id, type, measures });
const long = y("long", "T-shirt", { shoulder: 50, chest: 57, length: 70, sleeve: 64 });
const short = y("short", "T-shirt", { shoulder: 51, chest: 58, length: 70, sleeve: 22 });

test("a full waist typed as a flat width is halved, and real flat widths are kept", () => {
  assert.deepEqual(tidyMeasures({ waist: 90, hip: 104, length: 100 }), { waist: 45, hip: 52, length: 100 });
  assert.deepEqual(tidyMeasures({ chest: 58, shoulder: 50, waist: 45, bogus: 4, hem: "x" }), { shoulder: 50, chest: 58, waist: 45 });
});

test("the closest measured item is chosen", () => {
  assert.equal(closest(hoodie, "hoodie", [short, long])?.id, "long"); // sleeves are comparable
  assert.equal(closest(hoodie, "hoodie", [long, y("mine", "hoodie", { chest: 60 })])?.id, "mine"); // same type wins
  assert.equal(closest(hoodie, "hoodie", [y("jeans", "jeans", { waist: 46 })]), null);
});

test("the verdict picks a size, and short sleeves are not held against long ones", () => {
  const exact = verdictFor(hoodie, "hoodie", "regular", y("fits", "hoodie", { shoulder: 49, chest: 55, length: 68, sleeve: 65 }));
  assert.equal(exact.verdict, "buy");
  assert.equal(exact.size, "L");
  assert.ok(!verdictFor(hoodie, "hoodie", "regular", short).keys.includes("sleeve"));
  assert.equal(verdictFor(hoodie, "hoodie", "regular", null).status, "needs-profile");
});

test("trousers are judged on the full circumference", () => {
  const trousers = chart(["waist", "hip"], [["M", 74, 104], ["L", 92, 112]]);
  const v = verdictFor(trousers, "chinos", "regular", y("t", "trousers", tidyMeasures({ waist: 92, hip: 112 })));
  assert.equal(v.size, "L");
  assert.equal(v.verdict, "buy");
});

test("a bare table is recognised from its headings", () => {
  assert.equal(guessType("other", hoodie), "T-shirt");
  assert.equal(guessType("hoodie", hoodie), "hoodie");
  assert.equal(guessType("other", chart(["waist", "thigh"], [["M", 74, 62]])), "trousers");
  assert.equal(guessType("other", chart(["chest", "waist", "hip"], [["M", 88, 70, 94]])), null);
});

test("only tops, trousers and shorts can be checked", () => {
  assert.equal(groupOf("jacket"), "top");
  assert.equal(groupOf("shorts"), "bottom");
  for (const type of ["trainers", "cap", "dress", "item", ""]) assert.equal(groupOf(type), null);
});

test("similar things already owned are found by type and colour together", () => {
  const own = (id: string, type: string, colour: string) => ({ id, type, colour });
  const items = [own("blue", "hoodie", "blue"), own("sweat", "sweatshirt", "black and white"), own("same", "hoodie", "black"), own("cap", "cap", "black"), own("tee", "T-shirt", "black")];
  assert.deepEqual(similar({ type: "hoodie", colour: "black" }, items).map((i) => i.id), ["same", "sweat"]);
  assert.deepEqual(similar({ type: "hoodie", colour: "navy" }, items).map((i) => i.id), ["blue"]);
  assert.deepEqual(similar({ type: "hoodie", colour: "" }, items), []); // the screenshots did not show the item
});
