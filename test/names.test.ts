import assert from "node:assert/strict";
import { test } from "node:test";
import { parseReading } from "../src/garment.ts";
import { ALL_TYPES, TYPES, categoryOf, standardName, tidyBrand, tidyTeam } from "../src/names.ts";

const name = (type: string, colour = "", brand = "", team = "") => standardName({ type, colour, brand, team });

test("names follow one pattern: team or brand, colour, type", () => {
  assert.equal(name("trainers", "black", "Vans"), "Vans black trainers");
  assert.equal(name("football shirt", "red", "Oxen", "Barnsley FC"), "Barnsley FC red football shirt");
  assert.equal(name("cap", "Green"), "Green cap");
  assert.equal(name("T-shirt"), "T-shirt");
});

test("each type belongs to exactly one category", () => {
  assert.equal(new Set(ALL_TYPES).size, ALL_TYPES.length);
  for (const [category, types] of Object.entries(TYPES)) for (const t of types) assert.equal(categoryOf(t), category);
});

test("brands are written consistently", () => {
  assert.equal(tidyBrand("OXEN"), "Oxen");
  assert.equal(tidyBrand("admiral"), "Admiral");
  assert.equal(tidyBrand("LEVIN & CO"), "Levin & Co");
  assert.equal(tidyBrand("H&M"), "H&M");
  assert.equal(tidyBrand("Von Dutch"), "Von Dutch");
  assert.equal(tidyTeam("BARNSLEY FC"), "Barnsley FC");
  assert.equal(tidyTeam("SRI LANKA FOOTBALL"), "Sri Lanka");
});

test("a reading is named from its details, and a clear logo can supply the brand", () => {
  const r = parseReading({ kind: "item", type: "trainers", colour: "white", second_colour: "green", logo_brand: "Nike swoosh", name: "Cool kicks" });
  assert.equal(r.name, "Nike white trainers");
  assert.equal(r.category, "shoes");
  assert.equal(parseReading({ type: "football shirt", colour: "red", team: "Burnley FC", legible_text: "OXEN", logo_brand: "Nike" }).name, "Red football shirt");
});
