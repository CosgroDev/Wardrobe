import { GOOD_SCORE, cutOut, forVision, press, read } from "./ai.ts";
import { signedInEmail } from "./auth.ts";
import { page } from "./pages.ts";
import { CUTOUT_CATEGORIES, parseEdits, parseReading, type Box, type Details } from "./garment.ts";

const MAX_UPLOAD = 10 * 1024 * 1024;

type Row = Details & {
  id: string; owner: string; status: "draft" | "saved";
  original_key: string; clean_key: string | null; created_at: string;
  image_kind: "pending" | "pressed" | "cutout" | "failed"; image_note: string; detail_box: string;
};

const fail = (status: number, error: string) => Response.json({ error }, { status });

const view = ({ owner, original_key, clean_key, detail_box, ...item }: Row) => ({
  ...item,
  original_url: `/api/items/${item.id}/original`,
  // The key changes with each regeneration, so it doubles as a cache-buster.
  clean_url: clean_key && `/api/items/${item.id}/clean?v=${clean_key.split("/").pop()}`,
});

const find = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM items WHERE id = ? AND owner = ?").bind(id, owner).first<Row>();

async function create(request: Request, env: Env, owner: string) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return fail(415, "Please upload a JPEG, PNG or WebP photo");
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");
  const photo = await request.arrayBuffer();
  if (!photo.byteLength) return fail(400, "The photo is empty");
  if (photo.byteLength > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");

  let small: ArrayBuffer;
  try {
    small = await forVision(env, photo);
  } catch (error) {
    console.error("unreadable photo", error);
    return fail(422, "That file could not be read as a photo");
  }
  let understood = true;
  const found = await read(env, small).catch((error) => {
    console.error("read failed", error);
    understood = false;
    return parseReading(null);
  });
  if (found.kind === "none") return fail(422, "No clothing found in that photo");
  if (found.kind === "label") return addLabel(request, env, owner, found);

  const id = crypto.randomUUID();
  const originalKey = `${id}/original`;
  await env.PHOTOS.put(originalKey, photo, { httpMetadata: { contentType: type } });
  const row = await env.DB.prepare(
    `INSERT INTO items (id, owner, status, name, category, colour, pattern, material, brand, size, fit, description, detail_box, original_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  ).bind(id, owner, understood ? "saved" : "draft", found.name, found.category, found.colour, found.pattern, found.material,
    found.brand, found.size, found.fit, found.description, found.box ? JSON.stringify(found.box) : "", originalKey).first<Row>();
  return Response.json(view(row!), { status: 201 });
}

/** A label photo adds its size, brand, fabric and fit to the item photographed just before it. */
async function addLabel(request: Request, env: Env, owner: string, label: Details) {
  const after = new URL(request.url).searchParams.get("after");
  const item = after && (await find(env, after, owner));
  if (!item) return fail(422, "That looks like a label. Add it together with, and after, a photo of the item");
  const row = await env.DB.prepare(
    "UPDATE items SET size = ?, brand = ?, material = ?, fit = ? WHERE id = ? AND owner = ? RETURNING *",
  ).bind(label.size || item.size, label.brand || item.brand, label.material || item.material, label.fit || item.fit,
    item.id, owner).first<Row>();
  return row ? Response.json(view(row)) : fail(404, "Item not found");
}

async function save(request: Request, env: Env, item: Row) {
  const edits = parseEdits(await request.json().catch(() => null));
  if (typeof edits === "string") return fail(400, edits);
  // Column names come from parseEdits' fixed list, never from the request.
  const fields = Object.keys(edits) as (keyof Details)[];
  const row = await env.DB.prepare(
    `UPDATE items SET ${["status = 'saved'", "image_note = ''", ...fields.map((f) => `${f} = ?`)].join(", ")} WHERE id = ? AND owner = ? RETURNING *`,
  ).bind(...fields.map((f) => edits[f]!), item.id, item.owner).first<Row>();
  return row ? Response.json(view(row)) : fail(404, "Item not found");
}

/** Makes the item's wardrobe image: pressed by AI, or the real photo cut out. */
async function makeImage(request: Request, env: Env, item: Row) {
  const { real, ...rest } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const edits = parseEdits(rest);
  if (typeof edits === "string") return fail(400, edits);
  const stored = await env.PHOTOS.get(item.original_key);
  if (!stored) return fail(404, "The original photo is missing");
  const original = await stored.arrayBuffer();
  const details = { ...item, ...edits };

  let image: ArrayBuffer | Uint8Array | null = null;
  let kind: Row["image_kind"] = "failed";
  let note = "";
  if (real !== true && !CUTOUT_CATEGORIES.includes(details.category)) {
    const box = item.detail_box ? (JSON.parse(item.detail_box) as Box) : null;
    const best = await press(env, original, details, box).catch((error) => {
      console.error("press failed", item.id, error);
      return null;
    });
    if (best) {
      image = best.image;
      kind = "pressed";
      if (best.score < GOOD_SCORE) note = best.differences;
    }
  }
  if (!image) {
    try {
      image = await cutOut(env, original);
      kind = "cutout";
    } catch (error) {
      console.error("cut-out failed", item.id, error);
    }
  }
  if (!image && item.clean_key) return fail(502, "A new image could not be made, so the current one was kept. Please try again.");

  const key = image && `${item.id}/clean/${crypto.randomUUID()}`;
  if (image && key) await env.PHOTOS.put(key, image, { httpMetadata: { contentType: "image/jpeg" } });
  const row = await env.DB.prepare(
    "UPDATE items SET clean_key = ?, image_kind = ?, image_note = ? WHERE id = ? AND owner = ? RETURNING *",
  ).bind(key, kind, note, item.id, item.owner).first<Row>();
  if (!row) {
    if (key) await env.PHOTOS.delete(key);
    return fail(404, "Item not found");
  }
  if (item.clean_key) await env.PHOTOS.delete(item.clean_key);
  return Response.json(view(row));
}

async function remove(env: Env, item: Row) {
  await env.DB.prepare("DELETE FROM items WHERE id = ? AND owner = ?").bind(item.id, item.owner).run();
  await env.PHOTOS.delete([item.original_key, item.clean_key].filter((k) => k !== null));
  return new Response(null, { status: 204 });
}

async function photo(env: Env, key: string | null) {
  const object = key && (await env.PHOTOS.get(key));
  if (!object) return fail(404, "Image not found");
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  // ctx.access also lets wrangler dev simulate a signed-in user.
  const owner = (await (ctx as any).access?.getIdentity())?.email?.toLowerCase()
    ?? (await signedInEmail(request, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD));
  if (!owner) return fail(401, "Please sign in. Cloudflare Access must be enabled for this app.");

  const url = new URL(request.url);
  const { method } = request;
  if (method !== "GET" && request.headers.get("origin") !== url.origin) return fail(403, "Cross-site request blocked");

  if (url.pathname === "/api/items") {
    if (method === "POST") return create(request, env, owner);
    if (method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM items WHERE owner = ? ORDER BY created_at DESC")
        .bind(owner).all<Row>();
      return Response.json(results.map(view));
    }
    return fail(405, "Method not allowed");
  }

  const match = url.pathname.match(/^\/api\/items\/([0-9a-f-]{36})(?:\/(original|clean|image))?$/);
  const item = match && (await find(env, match[1], owner));
  if (!item) return fail(404, "Item not found");
  switch (`${method} ${match[2] ?? ""}`) {
    case "PATCH ": return save(request, env, item);
    case "DELETE ": return remove(env, item);
    case "POST image": return makeImage(request, env, item);
    case "GET original": return photo(env, item.original_key);
    case "GET clean": return photo(env, item.clean_key);
    default: return fail(405, "Method not allowed");
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith("/api/")) return page(request.method, pathname);
      return await route(request, env, ctx);
    } catch (error) {
      console.error(error);
      return fail(500, "Something went wrong. Please try again.");
    }
  },
} satisfies ExportedHandler<Env>;
