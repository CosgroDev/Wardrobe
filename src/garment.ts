import { outcomes } from "./fit.ts";
import { ALL_TYPES, categoryOf, standardName, tidyBrand, tidyTeam } from "./names.ts";

export const FITS = ["", "skinny", "slim", "regular", "relaxed", "oversized"] as const;
/** Things that are tidied up rather than ironed flat. The backup image model is no good at these. */
export const NOT_IRONED = ["shoes", "accessories"];
const hasFit = (category: string) => !NOT_IRONED.includes(category);

const LIMITS = {
  name: 100, colour: 60, pattern: 100, material: 60, brand: 60, team: 60, size: 30, description: 1000,
} as const;
type TextField = keyof typeof LIMITS;
const TEXT_FIELDS = Object.keys(LIMITS) as TextField[];

export type Field = TextField | "type" | "category" | "fit" | "fits";
export type Details = Record<Field, string>;
/** [top, left, bottom, right], each 0-1000. */
export type Box = [number, number, number, number];
export type Reading = Omit<Details, "fits"> & { kind: "item" | "label" | "none"; box: Box | null; badge: Box | null };

const oneOf = (list: readonly string[], v: unknown): v is string => typeof v === "string" && list.includes(v);

/** Validates user edits. Returns only the fields supplied, or an error message. */
export function parseEdits(input: unknown): Partial<Details> | string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Expected a JSON object";
  const body = input as Record<string, unknown>;
  const out: Partial<Details> = {};
  for (const field of TEXT_FIELDS) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== "string") return `${field} must be text`;
    if (value.trim().length > LIMITS[field]) return `${field} must be ${LIMITS[field]} characters or fewer`;
    out[field] = value.trim();
  }
  if (out.name === "") return "Please give the item a name";
  if (body.type !== undefined) {
    if (!oneOf(ALL_TYPES, body.type)) return "Unknown type";
    out.type = body.type;
    out.category = categoryOf(body.type);
  }
  if (body.fit !== undefined) {
    if (!oneOf(FITS, body.fit)) return "Unknown fit";
    out.fit = body.fit;
  }
  if (body.fits !== undefined) {
    if (!oneOf(["", ...outcomes], body.fits)) return "Unknown answer";
    out.fits = body.fits;
  }
  return out;
}

function parseBox(value: unknown): Box | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)) return null;
  const [top, left, bottom, right] = value as Box;
  return bottom > top && right > left ? [top, left, bottom, right] : null;
}

/** Turns the vision model's reply into usable details, whatever it sent back. */
export function parseReading(reply: unknown): Reading {
  let raw: Record<string, unknown> = {};
  try {
    const parsed = typeof reply === "string" ? JSON.parse(reply) : reply;
    if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
  } catch { /* fall through to blank details the user can fill in */ }
  const text = Object.fromEntries(TEXT_FIELDS.map((f) => {
    const value = typeof raw[f] === "string" ? raw[f].trim().slice(0, LIMITS[f]) : "";
    return [f, /^(unknown|none|n\/a|not visible)$/i.test(value) ? "" : value];
  })) as Record<TextField, string>;
  // The model guesses brands from styling, so keep a brand or size only if it also transcribed it from the photo.
  const squash = (v: unknown) => (typeof v === "string" ? v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") : "");
  const seen = squash(raw.legible_text);
  for (const field of ["brand", "team", "size"] as const) if (!seen.includes(squash(text[field]))) text[field] = "";
  if (/\bfit$/i.test(text.brand)) text.brand = ""; // "Slim fit" on a label is not a brand
  const type = oneOf(ALL_TYPES, raw.type) ? raw.type : "";
  // Small logos on clothes get misread; on shoes they are large enough to trust.
  const logo = typeof raw.logo_brand === "string" ? raw.logo_brand.replace(/\s+(swoosh|logo|symbol)$/i, "").trim() : "";
  if (!text.brand && categoryOf(type) === "shoes" && !/^(unknown|none|n\/a)$/i.test(logo)) text.brand = logo.slice(0, LIMITS.brand);
  text.brand = tidyBrand(text.brand);
  text.team = tidyTeam(text.team);
  const plain = (v: unknown) => (typeof v === "string" && v !== "none" ? v : "");
  text.colour = [...new Set([plain(raw.colour), plain(raw.second_colour)])].filter(Boolean).join(" and ");
  const fibre = typeof raw.fibre_content === "string" && /\d\s*%/.test(raw.fibre_content) ? raw.fibre_content.trim().slice(0, LIMITS.material) : "";
  // A label close-up says nothing reliable about fabric unless it prints the fibre content.
  text.material = fibre || (raw.kind === "label" ? "" : text.material);
  const printedFit = String(raw.legible_text ?? "").match(/\b(skinny|slim|regular|relaxed|oversized)\s+fit\b/i)?.[1].toLowerCase();
  return {
    ...text,
    name: type ? standardName({ ...text, type }) : "New item",
    type: type || "item",
    category: categoryOf(type),
    fit: hasFit(categoryOf(type)) ? printedFit ?? (oneOf(FITS, raw.fit) ? raw.fit : "") : "",
    kind: raw.kind === "label" || raw.kind === "none" ? raw.kind : "item",
    box: parseBox(raw.detail_box),
    badge: parseBox(raw.badge_box),
  };
}

/** A square crop, in pixels, around a detail with some context. Null when it would be most of the photo anyway. */
export function cropFor(box: Box | null, width: number, height: number) {
  if (!box) return null;
  const [top, left, bottom, right] = box;
  const shortest = Math.min(width, height);
  const wanted = 1.35 * Math.max(((right - left) / 1000) * width, ((bottom - top) / 1000) * height);
  const size = Math.round(Math.min(Math.max(wanted, shortest * 0.25), shortest));
  if (size > shortest * 0.85) return null;
  const place = (centre: number, full: number) => Math.round(Math.min(Math.max(centre - size / 2, 0), full - size));
  return {
    left: place(((left + right) / 2000) * width, width),
    top: place(((top + bottom) / 2000) * height, height),
    width: size, height: size,
  };
}

/** The part of a shop's screenshot that shows the item, in pixels, with a little room round it. Null if it is too small to be of use. */
export function shopCrop(picture: unknown, width: number, height: number) {
  const p = (picture ?? {}) as Record<string, unknown>;
  const box = parseBox([p.top, p.left, p.bottom, p.right]);
  if (!box) return null;
  const [top, left, bottom, right] = box;
  const room = 0.08 * Math.max(((right - left) / 1000) * width, ((bottom - top) / 1000) * height);
  const x = Math.max(0, Math.round((left / 1000) * width - room));
  const y = Math.max(0, Math.round((top / 1000) * height - room));
  const crop = {
    left: x, top: y,
    width: Math.min(width, Math.round((right / 1000) * width + room)) - x,
    height: Math.min(height, Math.round((bottom / 1000) * height + room)) - y,
  };
  return Math.min(crop.width, crop.height) < 150 ? null : crop;
}

/** For the main model, which sees the photo well enough that describing clothes in words only misleads it. */
export function editPrompt({ category, name }: Pick<Details, "category" | "name">, corrections = "", shop = false): string {
  let subject = "item of clothing";
  let pose = "Remove the background, lay the item flat, front-facing and symmetrical, freshly ironed with no creases";
  if (category === "shoes") {
    subject = "footwear";
    pose = "Show only the main shoe, or both if the photo clearly shows the pair together. Take it off the foot: remove every leg, " +
      "foot, sock, hand and other object, and show the empty opening and inner lining where the foot was. Stand it upright and level " +
      "on its sole in a side view, showing the side that is most visible in the photo, clean and in good shape with the laces neat";
  } else if (category === "accessories") {
    // The photo often holds other things too, such as a bag behind a hat, so say which one is meant.
    subject = `accessory (${name})`;
    pose = "Show only that accessory: remove every hand, person, bag and other object, and complete any part they were covering to match " +
      "the rest. Show it upright and level, clean and in its natural shape. A hat or cap is empty, facing the front and turned very " +
      "slightly to the side, with its crown rounded and its brim level";
  }
  return `Edit this photo into a product catalogue image of the exact same ${subject}. ${pose}, the whole item visible, large and ` +
    "centred with a clear margin on every side, on a pure white background with soft even light. " +
    "This must be recognisably the same physical item: keep the exact type, cut, shape, sleeve or leg length, colours, pattern scale " +
    "and spacing, fabric texture, stitching, buttons, pockets, patches, panels, logos, lettering, labels, fading, wear and rips, " +
    "each with the same count, side, size and position. Do not add anything that is not visible in the photo: no extra rips, " +
    "labels, logos or pockets. Correct for dim or tinted lighting. No hanger, no mannequin, no person." +
    (shop ? " The photo is from a shop's listing: leave out everything laid over it, such as shop logos, banners, prices, watermarks, stickers and " +
      "inset pictures, and complete whatever they covered to match the rest. Keep logos and lettering that are part of the garment." : "") +
    (corrections ? ` An earlier attempt had these mistakes, avoid them: ${corrections}` : "");
}

/** For the backup model, which sees only a small photo and needs the details spelled out. */
export function pressedPrompt(d: Omit<Details, "fits">, hasCloseUp: boolean): string {
  const facts = [d.name, d.colour, d.pattern, d.material].filter(Boolean).join(", ");
  return `Photo retouch of the exact item in image 0: ${facts}. ${d.description} ` +
    (hasCloseUp ? "Image 1 is a close-up of a detail on the same item: copy that detail exactly, at its original size and position. " : "") +
    "Clean, freshly ironed and pressed, no wrinkles or creases, neatly fastened if it has fastenings, laid flat, " +
    "front-facing and symmetrical, whole item visible and centred with a margin on every side. " +
    "Keep the same type, cut, sleeve or leg length and neckline. Reproduce colours, pattern scale and spacing, " +
    "fabric texture, seams, buttons, pockets, wear, logos and lettering exactly; do not add, remove or restyle anything. " +
    "Correct for dim or tinted lighting. Pure plain white background, soft even studio lighting. " +
    "No hanger, no mannequin, no person.";
}

/** True when the item touches the frame: a real margin is near-white all the way round. */
export function touchesEdge(rgba: Uint8Array, width: number, height: number): boolean {
  let dark = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) continue;
      const i = (y * width + x) * 4;
      if (Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) < 200) dark++;
    }
  }
  return dark > 2;
}
