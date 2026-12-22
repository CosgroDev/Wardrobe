import { describe, press, shrink } from "./ai.ts";
import { parseDescription, parseEdits, type Details } from "./garment.ts";

const MAX_UPLOAD = 10 * 1024 * 1024;

type Row = Details & {
  id: string; owner: string; status: "draft" | "saved";
  original_key: string; clean_key: string | null; created_at: string;
};

const fail = (status: number, error: string) => Response.json({ error }, { status });

const view = ({ owner, original_key, clean_key, ...item }: Row) => ({
  ...item,
  original_url: `/api/items/${item.id}/original`,
  // The key changes with each regeneration, so it doubles as a cache-buster.
  clean_url: clean_key && `/api/items/${item.id}/clean?v=${clean_key.split("/").pop()}`,
});

const find = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM items WHERE id = ? AND owner = ?").bind(id, owner).first<Row>();

/** Makes and stores a pressed image. Returns null if the model fails or refuses. */
async function makeClean(env: Env, id: string, small: ArrayBuffer, details: Details) {
  try {
    // The model's output filter sometimes flags ordinary clothes. Results vary per run, so try once more.
    const image = await press(env, small, details).catch((error) => {
      if (!String(error).includes("3030")) throw error;
      console.warn("press flagged, retrying once", id);
      return press(env, small, details);
    });
    const key = `${id}/clean/${crypto.randomUUID()}`;
    await env.PHOTOS.put(key, image, { httpMetadata: { contentType: "image/jpeg" } });
    return key;
  } catch (error) {
    console.error("press failed", id, error);
    return null;
  }
}

async function create(request: Request, env: Env, owner: string) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return fail(415, "Please upload a JPEG, PNG or WebP photo");
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");
  const photo = await request.arrayBuffer();
  if (!photo.byteLength) return fail(400, "The photo is empty");
  if (photo.byteLength > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");

  let small: ArrayBuffer;
  try {
    small = await shrink(env, photo);
  } catch (error) {
    console.error("shrink failed", error);
    return fail(422, "That file could not be read as a photo");
  }

  const id = crypto.randomUUID();
  const originalKey = `${id}/original`;
  await env.PHOTOS.put(originalKey, photo, { httpMetadata: { contentType: type } });

  const details = await describe(env, small).catch((error) => {
    console.error("describe failed", id, error);
    return parseDescription(null);
  });
  const cleanKey = await makeClean(env, id, small, details);

  const row = await env.DB.prepare(
    `INSERT INTO items (id, owner, name, category, colour, pattern, material, brand, description, original_key, clean_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  ).bind(id, owner, details.name, details.category, details.colour, details.pattern, details.material,
    details.brand, details.description, originalKey, cleanKey).first<Row>();
  return Response.json(view(row!), { status: 201 });
}

async function save(request: Request, env: Env, item: Row) {
  const edits = parseEdits(await request.json().catch(() => null));
  if (typeof edits === "string") return fail(400, edits);
  // Column names come from parseEdits' fixed list, never from the request.
  const fields = Object.keys(edits) as (keyof Details)[];
  const row = await env.DB.prepare(
    `UPDATE items SET ${["status = 'saved'", ...fields.map((f) => `${f} = ?`)].join(", ")} WHERE id = ? AND owner = ? RETURNING *`,
  ).bind(...fields.map((f) => edits[f]!), item.id, item.owner).first<Row>();
  return row ? Response.json(view(row)) : fail(404, "Item not found");
}

async function regenerate(request: Request, env: Env, item: Row) {
  const edits = parseEdits(await request.json().catch(() => null));
  if (typeof edits === "string") return fail(400, edits);
  const original = await env.PHOTOS.get(item.original_key);
  if (!original) return fail(404, "The original photo is missing");
  const small = await shrink(env, await original.arrayBuffer());
  const key = await makeClean(env, item.id, small, { ...item, ...edits });
  if (!key) return fail(502, "The AI could not make an image this time. Please try again.");
  const row = await env.DB.prepare("UPDATE items SET clean_key = ? WHERE id = ? AND owner = ? RETURNING *")
    .bind(key, item.id, item.owner).first<Row>();
  if (!row) {
    await env.PHOTOS.delete(key);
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
  // Fails closed: without Cloudflare Access in front, nobody gets in.
  const owner = (await (ctx as any).access?.getIdentity())?.email?.toLowerCase();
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

  const match = url.pathname.match(/^\/api\/items\/([0-9a-f-]{36})(?:\/(original|clean|regenerate))?$/);
  const item = match && (await find(env, match[1], owner));
  if (!item) return fail(404, "Item not found");
  switch (`${method} ${match[2] ?? ""}`) {
    case "PATCH ": return save(request, env, item);
    case "DELETE ": return remove(env, item);
    case "POST regenerate": return regenerate(request, env, item);
    case "GET original": return photo(env, item.original_key);
    case "GET clean": return photo(env, item.clean_key);
    default: return fail(405, "Method not allowed");
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (error) {
      console.error(error);
      return fail(500, "Something went wrong. Please try again.");
    }
  },
} satisfies ExportedHandler<Env>;
