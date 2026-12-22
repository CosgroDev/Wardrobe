export const CATEGORIES = [
  "shirts", "t-shirts", "knitwear", "outerwear", "trousers", "shorts",
  "dresses", "skirts", "shoes", "accessories", "other",
] as const;

const LIMITS = {
  name: 100, colour: 60, pattern: 100, material: 60, brand: 60, size: 30, description: 1000,
} as const;

export type Field = keyof typeof LIMITS | "category";
export type Details = Record<Field, string>;

const isCategory = (v: unknown) => (CATEGORIES as readonly unknown[]).includes(v);

/** Validates user edits. Returns only the fields supplied, or an error message. */
export function parseEdits(input: unknown): Partial<Details> | string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Expected a JSON object";
  const body = input as Record<string, unknown>;
  const out: Partial<Details> = {};
  for (const [field, max] of Object.entries(LIMITS) as [keyof typeof LIMITS, number][]) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== "string") return `${field} must be text`;
    const value = body[field].trim();
    if (value.length > max) return `${field} must be ${max} characters or fewer`;
    out[field] = value;
  }
  if (out.name === "") return "Please give the item a name";
  if (body.category !== undefined) {
    if (!isCategory(body.category)) return "Unknown category";
    out.category = body.category as string;
  }
  return out;
}

/** Turns the vision model's reply into usable details, whatever it sent back. */
export function parseDescription(reply: unknown): Details {
  let raw: Record<string, unknown> = {};
  try {
    const parsed = typeof reply === "string" ? JSON.parse(reply) : reply;
    if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
  } catch { /* fall through to blank details the user can fill in */ }
  const text = (f: keyof typeof LIMITS) =>
    typeof raw[f] === "string" ? raw[f].trim().slice(0, LIMITS[f]) : "";
  return {
    name: text("name") || "New item",
    category: isCategory(raw.category) ? (raw.category as string) : "other",
    colour: text("colour"), pattern: text("pattern"), material: text("material"),
    brand: text("brand"), size: text("size"), description: text("description"),
  };
}

export function pressedPrompt(d: Details): string {
  const facts = [d.name, d.colour, d.pattern, d.material].filter(Boolean).join(", ");
  return `Professional e-commerce product photograph of the exact item in image 0 (${facts}). ${d.description} ` +
    "Clean, freshly ironed and pressed with no wrinkles or creases, neatly fastened if it has fastenings, " +
    "displayed front-facing and symmetrical, whole item visible and centred with a margin on every side. " +
    "Keep the same type of item and the same cut, sleeve length and neckline; long sleeves stay full length to the cuff. Preserve the exact colour and shade, pattern, " +
    "fabric, buttons, pockets, logos and printed text of the original, and correct for dim or tinted lighting. " +
    "Remove the original background, any person and all other objects. " +
    "Pure plain white background, soft even studio lighting. No hanger, no mannequin, no added text.";
}
