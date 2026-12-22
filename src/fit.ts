import { ALL_TYPES, COLOURS, categoryOf } from "./names.ts";

// Size chart checking.
// The AI only reads and translates a chart (src/chart.ts). Every comparison happens here in plain code, so it is
// exact, free to repeat, and never sends anyone's measurements anywhere.

export const fitCategories = ["top", "bottom"] as const;
export type FitCategory = (typeof fitCategories)[number];
export const fitPrefs = ["slim", "regular", "oversized"] as const;
export type FitPref = (typeof fitPrefs)[number];
export const checkStatuses = ["considering", "bought", "skipped"] as const;
export type CheckStatus = (typeof checkStatuses)[number];
export const outcomes = [
  "too_small",
  "slightly_small",
  "good",
  "slightly_large",
  "too_large",
] as const;
export type Outcome = (typeof outcomes)[number];
export type MeasureKey =
  | "shoulder"
  | "chest"
  | "length"
  | "sleeve"
  | "waist"
  | "hip"
  | "thigh"
  | "rise"
  | "inseam"
  | "hem";
export const measureKeys: readonly MeasureKey[] = [
  "shoulder",
  "chest",
  "length",
  "sleeve",
  "waist",
  "hip",
  "thigh",
  "rise",
  "inseam",
  "hem",
];
export type ColumnKey = MeasureKey | "other";
export type Basis = "flat" | "round" | "linear" | "body" | "unknown";
const bases: readonly Basis[] = ["flat", "round", "linear", "body", "unknown"];

type MeasureDef = {
  label: string;
  /** Garment girths are listed either laid flat (half) or all the way round. */
  girth: boolean;
  /** Girth values up to this are flat widths; above it they are full circumferences. */
  flatMax: number;
  /** How far off still counts as a good match (cm, on the full circumference for girths). */
  tolerance: number;
  weight: number;
  /** Primary measurements decide the verdict more strictly than secondary ones. */
  primary: boolean;
};
export const measures: Record<MeasureKey, MeasureDef> = {
  shoulder: { label: "Shoulder", girth: false, flatMax: 0, tolerance: 2, weight: 2, primary: true },
  chest: { label: "Chest", girth: true, flatMax: 75, tolerance: 4, weight: 3, primary: true },
  length: { label: "Length", girth: false, flatMax: 0, tolerance: 3, weight: 1.5, primary: false },
  sleeve: { label: "Sleeve", girth: false, flatMax: 0, tolerance: 2.5, weight: 1, primary: false },
  waist: { label: "Waist", girth: true, flatMax: 53, tolerance: 4, weight: 3, primary: true },
  hip: { label: "Hip", girth: true, flatMax: 72, tolerance: 4, weight: 2.5, primary: true },
  thigh: { label: "Thigh", girth: true, flatMax: 42, tolerance: 4, weight: 1.5, primary: false },
  rise: { label: "Rise", girth: false, flatMax: 0, tolerance: 2, weight: 1, primary: false },
  inseam: { label: "Inseam", girth: false, flatMax: 0, tolerance: 3, weight: 1.5, primary: false },
  hem: { label: "Leg opening", girth: true, flatMax: 32, tolerance: 4, weight: 0.5, primary: false },
};
export const categoryKeys: Record<FitCategory, readonly MeasureKey[]> = {
  top: ["shoulder", "chest", "length", "sleeve"],
  bottom: ["waist", "hip", "thigh", "rise", "inseam", "length", "hem"],
};

// ---------------------------------------------------------------- the chart

export type ChartColumn = {
  key: ColumnKey;
  /** English heading. */
  label: string;
  /** Heading as printed on the chart. */
  original: string;
  basis: Basis;
};
export type ChartRow = {
  size: string;
  /** One value per column, in cm. */
  values: (number | null)[];
  /** The seller's recommended height and weight for this size, when printed. */
  height: [number, number] | null;
  weight: [number, number] | null;
};
export type Chart = {
  title: string;
  titleOriginal: string;
  columns: ChartColumn[];
  rows: ChartRow[];
  /** Translated seller remarks (fit, stretch, sizing standard, tolerance…). */
  notes: string[];
  warnings: string[];
};

export const maxChartRows = 20;
export const maxChartColumns = 12;
const maxCm = 400;

/** The kinds of clothing a chart can be checked for. */
export function groupOf(type: string): FitCategory | null {
  const category = categoryOf(type);
  if (["shirts", "t-shirts", "sports shirts", "knitwear", "outerwear"].includes(category)) return "top";
  return category === "trousers" || category === "shorts" ? "bottom" : null;
}
const chartTypes = [...ALL_TYPES.filter((type) => groupOf(type)), "other"];

const nullableNumber = { anyOf: [{ type: "number" }, { type: "null" }] };
/** JSON schema the model must follow when it reads a chart (structured output). */
export const chartJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "garment_type",
    "colour",
    "picture",
    "title_original",
    "title_en",
    "unit",
    "columns",
    "rows",
    "notes",
    "warnings",
  ],
  properties: {
    garment_type: { type: "string", enum: chartTypes, description: "What is being sold. Use other for anything that is not a top, outerwear, trousers or shorts." },
    colour: { type: "string", enum: [...COLOURS, "unknown"], description: "Main colour of the item in the picture chosen below. unknown if no picture shows it." },
    picture: {
      type: "object",
      description: "The one picture that shows the item for sale best: whole, front-facing, largest. All zeros if none shows it.",
      additionalProperties: false,
      required: ["image", "top", "left", "bottom", "right"],
      properties: {
        image: { type: "integer", description: "Which image it is in, counting from 1." },
        top: { type: "integer", description: "Edges of the item within that image, 0 to 1000. Keep the whole item in, and leave tables and other items out." },
        left: { type: "integer" }, bottom: { type: "integer" }, right: { type: "integer" },
      },
    },
    title_original: { type: "string", description: "Chart or product title as printed, or empty." },
    title_en: { type: "string", description: "Short English title for the garment, or empty." },
    unit: { type: "string", enum: ["cm", "inch"] },
    columns: {
      type: "array",
      description: "The measurement columns, left to right. Do not include the size column.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label_original", "label_en", "basis"],
        properties: {
          key: { type: "string", enum: [...measureKeys, "other"] },
          label_original: { type: "string" },
          label_en: { type: "string" },
          basis: { type: "string", enum: bases },
        },
      },
    },
    rows: {
      type: "array",
      description: "One entry per size, top to bottom.",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "size",
          "values",
          "height_min_cm",
          "height_max_cm",
          "weight_min_kg",
          "weight_max_kg",
        ],
        properties: {
          size: { type: "string" },
          values: {
            type: "array",
            description: "One number per column, in the same order as columns. null if blank or unreadable.",
            items: nullableNumber,
          },
          height_min_cm: nullableNumber,
          height_max_cm: nullableNumber,
          weight_min_kg: nullableNumber,
          weight_max_kg: nullableNumber,
        },
      },
    },
    notes: {
      type: "array",
      description: "English translation of every seller remark about fit, sizing standard, stretch, fabric or tolerance.",
      items: { type: "string" },
    },
    warnings: {
      type: "array",
      description: "Anything uncertain: unreadable cells, ambiguous headings, a missing chart.",
      items: { type: "string" },
    },
  },
} as const;

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}
function cm(value: unknown, factor = 1) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const converted = Math.round(value * factor * 10) / 10;
  return converted <= maxCm ? converted : null;
}
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function range(min: unknown, max: unknown, factor = 1): [number, number] | null {
  const lo = cm(min, factor);
  const hi = cm(max, factor);
  if (lo === null && hi === null) return null;
  const a = lo ?? (hi as number);
  const b = hi ?? (lo as number);
  return a <= b ? [a, b] : [b, a];
}
const isKey = (value: unknown): value is ColumnKey =>
  value === "other" || measureKeys.includes(value as MeasureKey);

/**
 * Decides whether a girth column is flat or full circumference from the size of
 * its numbers, because charts are inconsistent about saying so. A column the
 * chart says is body size is left alone.
 */
export function resolveBasis(
  key: ColumnKey,
  claimed: Basis,
  values: (number | null)[],
): { basis: Basis; disagrees: boolean } {
  if (claimed === "body") return { basis: "body", disagrees: false };
  if (key === "other") return { basis: claimed === "unknown" ? "linear" : claimed, disagrees: false };
  const def = measures[key];
  if (!def.girth) return { basis: "linear", disagrees: false };
  const present = values.filter((v): v is number => v !== null);
  if (!present.length) return { basis: claimed === "round" ? "round" : "flat", disagrees: false };
  const basis: Basis = median(present) <= def.flatMax ? "flat" : "round";
  return { basis, disagrees: (claimed === "flat" || claimed === "round") && claimed !== basis };
}

/** Turns the model's structured output into a Chart in centimetres. Throws a readable message if there is no chart. */
export function normaliseModelChart(raw: unknown): Chart {
  if (!raw || typeof raw !== "object") throw new Error("The chart could not be read.");
  const input = raw as Record<string, unknown>;
  const factor = input.unit === "inch" ? 2.54 : 1;
  const warnings: string[] = [];
  if (factor !== 1) warnings.push("The chart was in inches; everything has been converted to cm.");

  const rawColumns = (Array.isArray(input.columns) ? input.columns : []).slice(0, maxChartColumns);
  const rawRows = (Array.isArray(input.rows) ? input.rows : []).slice(0, maxChartRows);
  if (!rawColumns.length || !rawRows.length)
    throw new Error(
      "No size chart was found in those images. Check they show the sizing table, then try again.",
    );

  const rows: ChartRow[] = rawRows.map((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const values = Array.isArray(row.values) ? row.values : [];
    return {
      size: clean(row.size, 20),
      values: rawColumns.map((_, i) => cm(values[i], factor)),
      height: range(row.height_min_cm, row.height_max_cm),
      weight: range(row.weight_min_kg, row.weight_max_kg),
    };
  });
  const columns: ChartColumn[] = rawColumns.map((entry, i) => {
    const col = (entry ?? {}) as Record<string, unknown>;
    const key = isKey(col.key) ? col.key : "other";
    const claimed = bases.includes(col.basis as Basis) ? (col.basis as Basis) : "unknown";
    const label = clean(col.label_en, 40) || clean(col.label_original, 40) || `Column ${i + 1}`;
    const { basis, disagrees } = resolveBasis(
      key,
      claimed,
      rows.map((r) => r.values[i]),
    );
    if (disagrees)
      warnings.push(
        `"${label}" was described as ${claimed === "flat" ? "laid flat" : "a full circumference"}, but the numbers look like ${basis === "flat" ? "flat widths" : "full circumferences"}. I went with the numbers; check this column.`,
      );
    return { key, label, original: clean(col.label_original, 40), basis };
  });
  for (const row of rows)
    if (!row.size) row.size = "?";

  const textList = (value: unknown, max: number) =>
    (Array.isArray(value) ? value : [])
      .map((item) => clean(item, 400))
      .filter(Boolean)
      .slice(0, max);
  return {
    title: clean(input.title_en, 160),
    titleOriginal: clean(input.title_original, 160),
    columns,
    rows,
    notes: textList(input.notes, 12),
    warnings: [...warnings, ...textList(input.warnings, 10)],
  };
}

/** Checks a chart (edited in the browser, or loaded from the database) is well formed. Throws a readable message. */
export function validateChart(value: unknown): Chart {
  const fail = (what: string): never => {
    throw new Error(`The chart is not valid: ${what}.`);
  };
  if (!value || typeof value !== "object") return fail("it is empty");
  const chart = value as Chart;
  if (!Array.isArray(chart.columns) || !chart.columns.length || chart.columns.length > maxChartColumns)
    return fail("it needs between 1 and 12 columns");
  if (!Array.isArray(chart.rows) || !chart.rows.length || chart.rows.length > maxChartRows)
    return fail("it needs between 1 and 20 sizes");
  for (const column of chart.columns)
    if (!isKey(column?.key) || !bases.includes(column.basis) || typeof column.label !== "string")
      return fail("a column is malformed");
  for (const row of chart.rows) {
    if (typeof row?.size !== "string" || !row.size.trim() || row.size.length > 20)
      return fail("every size needs a name of up to 20 characters");
    if (!Array.isArray(row.values) || row.values.length !== chart.columns.length)
      return fail(`size ${row.size} has the wrong number of values`);
    for (const v of row.values)
      if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > maxCm))
        return fail(`size ${row.size} has a value outside 0 to ${maxCm} cm`);
  }
  return {
    title: clean(chart.title, 160),
    titleOriginal: clean(chart.titleOriginal, 160),
    columns: chart.columns.map((c) => ({
      key: c.key,
      label: clean(c.label, 40) || c.key,
      original: clean(c.original, 40),
      basis: c.basis,
    })),
    rows: chart.rows.map((r) => ({
      size: r.size.trim(),
      values: r.values,
      height: r.height ?? null,
      weight: r.weight ?? null,
    })),
    notes: (Array.isArray(chart.notes) ? chart.notes : []).map((n) => clean(n, 400)).filter(Boolean).slice(0, 12),
    warnings: (Array.isArray(chart.warnings) ? chart.warnings : []).map((n) => clean(n, 400)).filter(Boolean).slice(0, 12),
  };
}

/** Parses a stored chart; null when it is empty or damaged. */
export function parseChart(text: string): Chart | null {
  if (!text) return null;
  try {
    return validateChart(JSON.parse(text));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ profile

export type Body = {
  height_cm: number | null;
  weight_kg: number | null;
  chest_cm: number | null;
  waist_cm: number | null;
  hips_cm: number | null;
  shoulder_cm: number | null;
  inseam_cm: number | null;
};
export const emptyBody: Body = {
  height_cm: null,
  weight_kg: null,
  chest_cm: null,
  waist_cm: null,
  hips_cm: null,
  shoulder_cm: null,
  inseam_cm: null,
};
/** Girth measurements of a reference garment are entered laid flat, straight across. */
export type GarmentMeasures = Partial<Record<MeasureKey, number>>;
export type Garment = { name: string; category: FitCategory; measures: GarmentMeasures };

export function parseMeasures(text: string): GarmentMeasures {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const out: GarmentMeasures = {};
    for (const key of measureKeys) {
      const v = raw?.[key];
      if (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= maxCm) out[key] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Tidies measurements typed in by hand. Widths are meant to be taken flat, but a waist of 90 can only be the full
 * circumference, and doubling it again would make every size look far too small.
 */
export function tidyMeasures(input: unknown): GarmentMeasures {
  const out = parseMeasures(JSON.stringify(input ?? {}));
  for (const key of measureKeys) {
    const value = out[key];
    if (value === undefined) continue;
    out[key] = Math.round((measures[key].girth && value > measures[key].flatMax ? value / 2 : value) * 10) / 10;
  }
  return out;
}

/** The type the reader gave, or one its headings make plain. A chest and hips together could be a dress, so that stays unknown. */
export function guessType(claimed: unknown, chart: Chart): string | null {
  if (typeof claimed === "string" && groupOf(claimed)) return claimed;
  const has = (...keys: MeasureKey[]) => chart.columns.some((c) => keys.includes(c.key as MeasureKey));
  const top = has("chest", "shoulder", "sleeve");
  const bottom = has("waist", "hip", "thigh", "rise", "inseam");
  return top === bottom ? null : top ? "T-shirt" : "trousers";
}

export type Yardstick = { id: string; item_id: string | null; name: string; type: string; measures: GarmentMeasures };

const typical = (chart: Chart, key: MeasureKey) => {
  const index = chart.columns.findIndex((c) => c.key === key);
  const values = index < 0 ? [] : chart.rows.map((r) => r.values[index]).filter((v) => v !== null);
  return values.length ? median(values) : null;
};
/** Long sleeves cannot be judged against short ones, or trouser legs against shorts. */
function comparable(chart: Chart, type: string, y: Yardstick): GarmentMeasures {
  const out = { ...y.measures };
  const sleeve = typical(chart, "sleeve");
  if (sleeve !== null && out.sleeve !== undefined && Math.abs(sleeve - out.sleeve) > 20) delete out.sleeve;
  if (groupOf(type) === "bottom" && (categoryOf(type) === "shorts") !== (categoryOf(y.type) === "shorts"))
    for (const key of ["length", "inseam", "hem"] as const) delete out[key];
  return out;
}

/** The measured item most like the one for sale: same type first, then the most measurements in common. */
export function closest(chart: Chart, type: string, list: Yardstick[]): Yardstick | null {
  const score = (y: Yardstick) => {
    const shared = Object.keys(comparable(chart, type, y)).filter((key) => typical(chart, key as MeasureKey) !== null).length;
    return shared ? shared + (y.type === type ? 10 : categoryOf(y.type) === categoryOf(type) ? 5 : 0) : -1;
  };
  return list.filter((y) => groupOf(y.type) === groupOf(type) && score(y) > 0).sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Types different enough to have their own name, but close enough that owning one is worth knowing before buying the other. */
const ALIKE = [["hoodie", "sweatshirt", "jumper"], ["shirt", "overshirt"], ["jacket", "coat"], ["trousers", "chinos"], ["sports shirt", "football shirt"]];
/** Colours that are easily taken for each other in photos. */
const CLOSE_COLOURS = [["navy", "blue"], ["tan", "beige", "cream"], ["green", "khaki"], ["grey", "silver"], ["red", "maroon"]];
const together = (groups: string[][], a: string, b: string) => a === b || groups.some((g) => g.includes(a) && g.includes(b));

/** What is already owned that is much like the item for sale, closest first. Needs a known colour: type alone says too little. */
export function similar<T extends { type: string; colour: string }>(sale: { type: string; colour: string }, items: T[]): T[] {
  if (!sale.colour) return [];
  const colour = (item: T) => item.colour.toLowerCase().split(" and ")[0];
  const exact = (item: T) => Number(item.type === sale.type) + Number(colour(item) === sale.colour);
  return items.filter((item) => together(ALIKE, item.type, sale.type) && together(CLOSE_COLOURS, colour(item), sale.colour))
    .sort((a, b) => exact(b) - exact(a));
}

/** The answer for a chart, against one measured item. */
export function verdictFor(chart: Chart, type: string, pref: FitPref, y: Yardstick | null): Verdict {
  const group = groupOf(type) ?? "top";
  return judge(chart, group, pref, y && { name: y.name, category: group, measures: comparable(chart, type, y) }, emptyBody);
}

const bodyValue: Partial<Record<MeasureKey, keyof Body>> = {
  chest: "chest_cm",
  shoulder: "shoulder_cm",
  waist: "waist_cm",
  hip: "hips_cm",
  inseam: "inseam_cm",
};
/** How much bigger than the body the garment should be, by fit (cm, garment girth minus body girth). */
const bodyEase: Record<FitCategory, Record<FitPref, Partial<Record<MeasureKey, number>>>> = {
  top: {
    slim: { chest: 6, shoulder: 0 },
    regular: { chest: 12, shoulder: 1 },
    oversized: { chest: 22, shoulder: 4 },
  },
  bottom: {
    slim: { waist: 2, hip: 4, inseam: 0 },
    regular: { waist: 4, hip: 8, inseam: 0 },
    oversized: { waist: 8, hip: 14, inseam: 0 },
  },
};
/** Change from your reference garment's size, by fit. */
const garmentShift: Record<FitPref, Partial<Record<MeasureKey, number>>> = {
  slim: { chest: -4, waist: -3, hip: -3, thigh: -2, hem: -1, shoulder: -1 },
  regular: {},
  oversized: { chest: 6, waist: 4, hip: 5, thigh: 3, hem: 1, shoulder: 3, length: 2 },
};

// ------------------------------------------------------------------ verdict

export type Level = "good" | "near" | "off";
export type Comparison = {
  key: MeasureKey;
  label: string;
  /** The chart's value as a full circumference where it is a girth. */
  chart: number;
  target: number;
  delta: number;
  level: Level;
  /** True when the target came from body measurements instead of the reference garment. */
  fromBody: boolean;
};
export type SizeVerdict = "buy" | "maybe" | "skip";
export type SizeResult = {
  size: string;
  comparisons: Comparison[];
  score: number;
  verdict: SizeVerdict;
  /** Whether your height and weight sit inside the seller's own guide for this size (null if not printed or not known). */
  inSellerGuide: boolean | null;
};
export type Verdict = {
  status: "ready" | "needs-profile" | "no-overlap";
  verdict: SizeVerdict | null;
  size: string | null;
  confidence: "high" | "medium" | "low" | null;
  headline: string;
  reasons: string[];
  warnings: string[];
  sizes: SizeResult[];
  /** Measurements that were compared, in display order. */
  keys: MeasureKey[];
  /** What the chart was compared to. */
  source: string;
};

export const fmt = (n: number) => String(Math.round(n * 10) / 10);
const words: Record<MeasureKey, [string, string]> = {
  shoulder: ["wider", "narrower"],
  chest: ["roomier", "tighter"],
  length: ["longer", "shorter"],
  sleeve: ["longer", "shorter"],
  waist: ["roomier", "tighter"],
  hip: ["roomier", "tighter"],
  thigh: ["roomier", "tighter"],
  rise: ["higher", "lower"],
  inseam: ["longer", "shorter"],
  hem: ["wider", "narrower"],
};
/** "chest 1.5cm tighter", or "chest about the same". */
export function describeDelta(key: MeasureKey, delta: number) {
  const label = measures[key].label.toLowerCase();
  if (Math.abs(delta) < 0.5) return `${label} about the same`;
  return `${label} ${fmt(Math.abs(delta))}cm ${words[key][delta > 0 ? 0 : 1]}`;
}

const level = (n: number): Level => (n <= 1 ? "good" : n <= 2 ? "near" : "off");

/** Does the user's height and weight fall inside the seller's guide for this row? */
function inGuide(row: ChartRow, body: Body): boolean | null {
  const checks: boolean[] = [];
  if (row.height && body.height_cm !== null)
    checks.push(body.height_cm >= row.height[0] && body.height_cm <= row.height[1]);
  if (row.weight && body.weight_kg !== null)
    checks.push(body.weight_kg >= row.weight[0] && body.weight_kg <= row.weight[1]);
  return checks.length ? checks.every(Boolean) : null;
}

/**
 * Compares every size on the chart with your reference garment (or, without
 * one, your body plus the ease that fit calls for) and picks the best size.
 */
export function judge(
  chart: Chart,
  category: FitCategory,
  pref: FitPref,
  garment: Garment | null,
  body: Body,
): Verdict {
  const usable = categoryKeys[category];
  const source = garment ? garment.name : "your body measurements";
  const base = { sizes: [], keys: [], source, reasons: [], warnings: [] as string[] };
  const bodyHas = usable.some((k) => bodyValue[k] && body[bodyValue[k]!] !== null);
  if (!garment && !bodyHas)
    return {
      ...base,
      status: "needs-profile",
      verdict: null,
      size: null,
      confidence: null,
      headline: `Measure a ${category === "top" ? "top" : "pair of trousers"} that fits you, so there is something to compare with.`,
    };

  const columns = chart.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => column.key !== "other" && usable.includes(column.key as MeasureKey));
  const fellBack = new Set<MeasureKey>();
  const unchecked = new Set<MeasureKey>();

  const target = (key: MeasureKey, basis: Basis): { value: number; fromBody: boolean } | null => {
    const field = bodyValue[key];
    const bodyNumber = field ? body[field] : null;
    if (basis === "body") return bodyNumber === null ? null : { value: bodyNumber, fromBody: true };
    const fromGarment = garment?.measures[key];
    if (garment && fromGarment !== undefined) {
      const round = measures[key].girth ? fromGarment * 2 : fromGarment;
      return { value: round + (garmentShift[pref][key] ?? 0), fromBody: false };
    }
    const ease = bodyEase[category][pref][key];
    if (bodyNumber !== null && ease !== undefined) {
      if (garment) fellBack.add(key);
      return { value: bodyNumber + ease, fromBody: true };
    }
    return null;
  };

  const sizes: SizeResult[] = chart.rows.map((row) => {
    const comparisons: Comparison[] = [];
    for (const { column, index } of columns) {
      const raw = row.values[index];
      if (raw === null) continue;
      const key = column.key as MeasureKey;
      const aim = target(key, column.basis);
      if (!aim) {
        unchecked.add(key);
        continue;
      }
      const value = measures[key].girth && column.basis === "flat" ? raw * 2 : raw;
      const delta = Math.round((value - aim.value) * 10) / 10;
      comparisons.push({
        key,
        label: measures[key].label,
        chart: value,
        target: Math.round(aim.value * 10) / 10,
        delta,
        level: level(Math.abs(delta) / measures[key].tolerance),
        fromBody: aim.fromBody,
      });
    }
    let weight = 0;
    let total = 0;
    let worstPrimary = 0;
    let worstOther = 0;
    for (const c of comparisons) {
      const def = measures[c.key];
      const n = Math.abs(c.delta) / def.tolerance;
      total += def.weight * n;
      weight += def.weight;
      if (def.primary) worstPrimary = Math.max(worstPrimary, n);
      else worstOther = Math.max(worstOther, n);
    }
    const verdict: SizeVerdict =
      worstPrimary <= 1 && worstOther <= 1.5
        ? "buy"
        : worstPrimary <= 2 && worstOther <= 3
          ? "maybe"
          : "skip";
    return {
      size: row.size,
      comparisons,
      score: weight ? total / weight : Infinity,
      verdict,
      inSellerGuide: inGuide(row, body),
    };
  });

  const most = Math.max(0, ...sizes.map((s) => s.comparisons.length));
  if (!most)
    return {
      ...base,
      status: "no-overlap",
      verdict: null,
      size: null,
      confidence: null,
      sizes,
      headline: `This chart has none of the measurements that can be compared with ${source}. Check the columns are mapped correctly.`,
    };

  const shown = columns
    .map(({ column }) => column.key as MeasureKey)
    .filter((k, i, all) => all.indexOf(k) === i && sizes.some((s) => s.comparisons.some((c) => c.key === k)));
  // A size that is missing most of its numbers should not win by default.
  const candidates = sizes
    .map((s, index) => ({ s, index }))
    .filter(({ s }) => s.comparisons.length >= Math.ceil(most * 0.6));
  // A clean fit beats a closer-on-average one that has a measurement out of tolerance.
  const rank: Record<SizeVerdict, number> = { buy: 0, maybe: 1, skip: 2 };
  const best = candidates.reduce((a, b) =>
    rank[b.s.verdict] < rank[a.s.verdict] ||
    (rank[b.s.verdict] === rank[a.s.verdict] && b.s.score < a.s.score)
      ? b
      : a,
  );
  const pick = best.s;

  const warnings = [...chart.warnings];
  if (fellBack.size)
    warnings.push(
      `${source} has no ${Array.from(fellBack).map((k) => measures[k].label.toLowerCase()).join(" or ")} measurement, so ${fellBack.size > 1 ? "those were" : "that was"} judged from your body measurements instead.`,
    );
  const missing = Array.from(unchecked).filter((k) => !shown.includes(k));
  if (missing.length)
    warnings.push(
      `Not checked: ${missing.map((k) => measures[k].label.toLowerCase()).join(", ")}. ${garment ? `Measure ${missing.length > 1 ? "them" : "it"} on your ${garment.name}` : "Add a reference garment"} for a fuller answer.`,
    );
  const guided = sizes.filter((s) => s.inSellerGuide === true).map((s) => s.size);
  if (guided.length && !guided.includes(pick.size))
    warnings.push(
      `The seller's own height and weight guide points to ${guided.join(" or ")} for you, not ${pick.size}. Measurements usually beat a guide, but it is worth a second look.`,
    );

  const tally = pick.comparisons.length;
  let confidence: Verdict["confidence"] = tally >= 3 ? "high" : tally === 2 ? "medium" : "low";
  if (confidence === "high" && (chart.warnings.length || fellBack.size)) confidence = "medium";

  const phrase = pick.comparisons.map((c) => describeDelta(c.key, c.delta)).join(", ");
  const reasons = [`Against ${source}: ${phrase}.`];
  for (const offset of [-1, 1]) {
    const next = sizes[best.index + offset];
    if (!next || next.verdict === "skip" || !next.comparisons.length) continue;
    const worst = next.comparisons.reduce((a, b) =>
      Math.abs(b.delta) / measures[b.key].tolerance > Math.abs(a.delta) / measures[a.key].tolerance ? b : a,
    );
    reasons.push(
      `${next.size} is also close if you want it ${offset > 0 ? "roomier" : "closer fitting"} (${describeDelta(worst.key, worst.delta)}).`,
    );
  }

  const headline =
    pick.verdict === "buy"
      ? `Buy size ${pick.size}.`
      : pick.verdict === "maybe"
        ? `Size ${pick.size} is the closest, but it is not a clean fit.`
        : `Skip it. Even the closest size (${pick.size}) is a poor fit.`;
  return {
    status: "ready",
    verdict: pick.verdict,
    size: pick.size,
    confidence,
    headline,
    reasons,
    warnings,
    sizes,
    keys: shown,
    source,
  };
}
