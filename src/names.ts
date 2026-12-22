/** Every type of item, under the category it belongs to. The first in each list is the general one. */
export const TYPES = {
  shirts: ["shirt", "blouse", "overshirt"],
  "t-shirts": ["T-shirt", "polo shirt", "vest"],
  "sports shirts": ["sports shirt", "football shirt", "rugby shirt", "cricket shirt"],
  knitwear: ["jumper", "cardigan", "hoodie", "sweatshirt"],
  outerwear: ["jacket", "coat", "gilet"],
  trousers: ["trousers", "jeans", "chinos", "joggers", "leggings"],
  shorts: ["shorts", "swim shorts"],
  dresses: ["dress", "jumpsuit"],
  skirts: ["skirt"],
  shoes: ["shoes", "trainers", "boots", "sandals", "heels", "slippers"],
  accessories: ["accessory", "cap", "hat", "beanie", "belt", "bag", "scarf", "gloves", "tie", "socks", "sunglasses", "watch", "jewellery"],
  other: ["item", "suit", "swimwear", "underwear", "nightwear"],
} as const satisfies Record<string, readonly string[]>;

export const CATEGORIES = Object.keys(TYPES) as (keyof typeof TYPES)[];
export const ALL_TYPES: readonly string[] = Object.values(TYPES).flat();
export const categoryOf = (type: string) => CATEGORIES.find((c) => (TYPES[c] as readonly string[]).includes(type)) ?? "other";

export const COLOURS = [
  "black", "white", "grey", "navy", "blue", "light blue", "green", "khaki", "red", "maroon", "orange", "yellow",
  "pink", "purple", "brown", "tan", "beige", "cream", "gold", "silver", "multicoloured",
] as const;

/** "OXEN" and "oxen" both become "Oxen"; short initials and mixed case such as "H&M" or "McQ" are left alone. */
export function tidyBrand(brand: string): string {
  const letters = brand.replace(/[^\p{L}]/gu, "");
  const shouting = letters.length > 3 && letters === letters.toUpperCase();
  if (!shouting && letters !== letters.toLowerCase()) return brand;
  return brand.toLowerCase().replace(/(^|[\s&-])\p{L}/gu, (start) => start.toUpperCase());
}

/** "BARNSLEY FC" becomes "Barnsley FC", and "SRI LANKA FOOTBALL" becomes "Sri Lanka". */
export const tidyTeam = (team: string) =>
  tidyBrand(team.replace(/\s+(football|cricket|rugby)$/i, "")).replace(/\b(a?fc|rfc|cc)\b/gi, (initials) => initials.toUpperCase());

/** The one naming rule: team or brand, then main colour, then type. For example "Vans black trainers". */
export function standardName({ team, brand, colour, type }: { team: string; brand: string; colour: string; type: string }): string {
  const lead = team || brand;
  const name = [lead, colour.toLowerCase().split(" and ")[0], type || "item"].filter(Boolean).join(" ");
  return (name[0].toUpperCase() + name.slice(1)).slice(0, 100);
}
