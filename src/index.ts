import { signedInEmail } from "./auth.ts";
import { checkRoute, createCheck, findCheck, listFit, saveYardstick } from "./checks.ts";
import { parseEdits, type Details } from "./garment.ts";
import { WENT_WRONG, find, giveUp, giveUpOnDead, remove, restore, type Row } from "./items.ts";
import { standardName } from "./names.ts";
import { page } from "./pages.ts";
import type { Job } from "./workflow.ts";
export { CheckWorkflow, ItemWorkflow } from "./workflow.ts";

const MAX_UPLOAD = 10 * 1024 * 1024;

const fail = (status: number, error: string) => Response.json({ error }, { status });

const view = ({ owner, original_key, clean_key, previous_key, detail_box, batch, position, job, ...item }: Row) => ({
  ...item,
  can_restore: previous_key !== null,
  original_url: `/api/items/${item.id}/original`,
  // The key changes with each regeneration, so it doubles as a cache-buster.
  clean_url: clean_key && `/api/items/${item.id}/clean?v=${clean_key.split("/").pop()}`,
});

/** Starts the background job already recorded on the item. */
async function start(env: Env, item: Row, options: Partial<Job> = {}) {
  try {
    await env.ITEMS.create({ id: item.job, params: { ...options, id: item.id, owner: item.owner } });
  } catch (error) {
    await giveUp(env, item, WENT_WRONG);
    throw error;
  }
}

async function create(request: Request, env: Env, owner: string) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return fail(415, "Please upload a JPEG, PNG or WebP photo");
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");
  const photo = await request.arrayBuffer();
  if (!photo.byteLength) return fail(400, "The photo is empty");
  if (photo.byteLength > MAX_UPLOAD) return fail(413, "That photo is over 10 MB");

  try {
    await env.IMAGES.info(new Blob([photo]).stream());
  } catch (error) {
    console.error("unreadable photo", String(error));
    return fail(422, "That file could not be read as a photo");
  }
  const params = new URL(request.url).searchParams;
  // Something bought after a fit check arrives with its size already known.
  const bought = params.get("check") ? await findCheck(env, params.get("check")!, owner) : null;
  const id = crypto.randomUUID();
  const originalKey = `${id}/original`;
  await env.PHOTOS.put(originalKey, photo, { httpMetadata: { contentType: type } });
  const row = await env.DB.prepare(
    `INSERT INTO items (id, owner, status, name, category, original_key, is_read, batch, position, job, size)
     VALUES (?, ?, 'saved', 'New item', 'other', ?, 0, ?, ?, ?, ?) RETURNING *`,
  ).bind(id, owner, originalKey, (params.get("batch") ?? "").slice(0, 36) || id, Number(params.get("position")) || 0, `${id}-new`, bought?.bought_size ?? "").first<Row>();
  if (bought) await env.DB.prepare("UPDATE checks SET item_id = ? WHERE id = ? AND owner = ?").bind(id, bought.id, owner).run();
  await start(env, row!);
  return Response.json(view(row!), { status: 201 });
}

async function save(request: Request, env: Env, item: Row) {
  if (!item.is_read) return fail(409, "This photo is still being read");
  const body = await request.json().catch(() => null);
  const edits = parseEdits(body);
  if (typeof edits === "string") return fail(400, edits);
  // Keep the standard name in step with the details, unless the user has given the item a name of their own.
  const automatic = item.name === "New item" || item.name === standardName(item);
  if (automatic && (edits.name ?? item.name) === item.name) edits.name = standardName({ ...item, ...edits });
  // Only an explicit confirmation settles a flagged image; adding a size to it does not.
  const checked = (body as { checked?: unknown }).checked === true;
  // Column names come from parseEdits' fixed list, never from the request.
  const fields = Object.keys(edits) as (keyof Details)[];
  if (!fields.length && !checked) return Response.json(view(item));
  const row = await env.DB.prepare(
    `UPDATE items SET ${[...(checked ? ["status = 'saved'", "image_note = ''"] : []), ...fields.map((f) => `${f} = ?`)].join(", ")} WHERE id = ? AND owner = ? RETURNING *`,
  ).bind(...fields.map((f) => edits[f]!), item.id, item.owner).first<Row>();
  return row ? Response.json(view(row)) : fail(404, "Item not found");
}

/** Starts making a new wardrobe image in the background. */
async function remake(request: Request, env: Env, item: Row) {
  const { real, previous, ...rest } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (previous === true) {
    const row = await restore(env, item);
    return row ? Response.json(view(row)) : fail(409, "There is no earlier image to go back to");
  }
  const edits = parseEdits(rest);
  if (typeof edits === "string") return fail(400, edits);
  // A photo that was never understood is read again first.
  const unread = item.name === "New item" && item.category === "other";
  const row = await env.DB.prepare(
    "UPDATE items SET image_kind = 'pending', image_note = '', is_read = ?, job = ? WHERE id = ? AND owner = ? AND is_read = 1 AND image_kind != 'pending' RETURNING *",
  ).bind(unread ? 0 : 1, `${item.id}-${crypto.randomUUID().slice(0, 8)}`, item.id, item.owner).first<Row>();
  if (!row) return fail(409, "This item's image is already being made");
  await start(env, row, { edits: unread ? {} : edits, real: real === true });
  return Response.json(view(row), { status: 202 });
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
      const list = env.DB.prepare("SELECT * FROM items WHERE owner = ? ORDER BY created_at DESC, position DESC").bind(owner);
      let { results } = await list.all<Row>();
      if (await giveUpOnDead(env, results)) ({ results } = await list.all<Row>());
      return Response.json(results.map(view));
    }
    return fail(405, "Method not allowed");
  }

  if (url.pathname === "/api/fit" && method === "GET") return listFit(env, owner);
  if (url.pathname === "/api/yardsticks" && method === "PUT") return saveYardstick(request, env, owner);
  if (url.pathname === "/api/checks" && method === "POST") return createCheck(request, env, owner);
  const check = url.pathname.match(/^\/api\/checks\/([0-9a-f-]{36})(\/.*)?$/);
  if (check) return checkRoute(request, env, owner, check[1], check[2] ?? "");

  const match = url.pathname.match(/^\/api\/items\/([0-9a-f-]{36})(?:\/(original|clean|image))?$/);
  const item = match && (await find(env, match[1], owner));
  if (!item) return fail(404, "Item not found");
  switch (`${method} ${match[2] ?? ""}`) {
    case "PATCH ": return save(request, env, item);
    case "DELETE ": await remove(env, item);
      return new Response(null, { status: 204 });
    case "POST image": return remake(request, env, item);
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
