import {
  checkStatuses, closest, fitPrefs, groupOf, parseChart, parseMeasures, similar, tidyMeasures, validateChart, verdictFor,
  type CheckStatus, type FitPref, type Yardstick,
} from "./fit.ts";
import { add, find, isDead, view as viewItem } from "./items.ts";

const MAX_IMAGES = 4;
const MAX_TOTAL = 12 * 1024 * 1024;
const fail = (status: number, error: string) => Response.json({ error }, { status });

export type Check = {
  id: string; owner: string; state: "reading" | "read" | "failed"; status: CheckStatus; name: string; type: string; url: string;
  images: string; chart: string; confirmed: 0 | 1; error: string; yardstick_id: string | null; pref: FitPref;
  bought_size: string; item_id: string | null; job: string; created_at: string; colour: string; picture: string;
};

export const findCheck = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM checks WHERE id = ? AND owner = ?").bind(id, owner).first<Check>();

async function yardsticks(env: Env, owner: string): Promise<Yardstick[]> {
  const { results } = await env.DB.prepare(
    `SELECT y.id, y.item_id, coalesce(i.name, y.name) name, coalesce(i.type, y.type) type, y.measures
     FROM yardsticks y LEFT JOIN items i ON i.id = y.item_id AND i.owner = y.owner WHERE y.owner = ? ORDER BY y.rowid DESC`,
  ).bind(owner).all<Omit<Yardstick, "measures"> & { measures: string }>();
  return results.map((y) => ({ ...y, measures: parseMeasures(y.measures) }));
}

type Owned = { id: string; type: string; colour: string };
/** What the answers depend on: what has been measured, and what is already owned. */
async function belongings(env: Env, owner: string) {
  const [list, { results }] = await Promise.all([
    yardsticks(env, owner),
    env.DB.prepare("SELECT id, type, colour FROM items WHERE owner = ? AND is_read = 1 AND image_kind != 'failed' ORDER BY created_at DESC").bind(owner).all<Owned>(),
  ]);
  return { list, owned: results };
}

/** Records that a chart could not be read. Numbers from an earlier reading are kept. */
export const notRead = (env: Env, id: string, owner: string, reason: string) =>
  env.DB.prepare("UPDATE checks SET state = CASE WHEN chart = '' THEN 'failed' ELSE 'read' END, error = ? WHERE id = ? AND owner = ? AND state = 'reading' RETURNING *")
    .bind(reason, id, owner).first<Check>();

/** Worked out afresh each time, so changing a measurement updates every answer at no cost. */
function view(check: Check, { list, owned }: { list: Yardstick[]; owned: Owned[] }) {
  const { owner, job, images, picture, chart: stored, ...rest } = check;
  const link = (key: string) => `/api/checks/${check.id}/image/${key.split("/").pop()}`;
  const chart = parseChart(stored);
  const chosen = chart && (list.find((y) => y.id === check.yardstick_id && groupOf(y.type) === groupOf(check.type)) ?? closest(chart, check.type, list));
  return {
    ...rest, chart,
    images: (JSON.parse(images) as string[]).map(link),
    picture: picture && link(picture),
    similar: check.status === "bought" ? [] : similar(check, owned).map((item) => item.id),
    yardstick_id: chosen ? chosen.id : null,
    // A misread number could mean buying the wrong size, so there is no answer until the numbers are confirmed.
    verdict: chart && check.confirmed ? verdictFor(chart, check.type, check.pref, chosen) : null,
  };
}

const LOST = "Reading was interrupted. Try again.";

export async function listFit(env: Env, owner: string) {
  const query = env.DB.prepare("SELECT * FROM checks WHERE owner = ? ORDER BY created_at DESC").bind(owner);
  const [mine, { results }] = await Promise.all([belongings(env, owner), query.all<Check>()]);
  await Promise.all(results.filter((c) => c.state === "reading").map(async (c) => {
    if (!(await isDead(env.CHECKS, c.job))) return;
    Object.assign(c, await notRead(env, c.id, owner, LOST));
  }));
  return Response.json({ yardsticks: mine.list, checks: results.map((c) => view(c, mine)) });
}

const show = async (env: Env, check: Check | null, status = 200) =>
  check ? Response.json(view(check, await belongings(env, check.owner)), { status }) : fail(404, "This check no longer exists");

/** Sends the pictures to be read in the background. */
async function start(env: Env, check: Check): Promise<Check | null> {
  const job = `${check.id}-${crypto.randomUUID().slice(0, 8)}`;
  const row = await env.DB.prepare(
    "UPDATE checks SET state = 'reading', error = '', job = ? WHERE id = ? AND owner = ? RETURNING *",
  ).bind(job, check.id, check.owner).first<Check>();
  try {
    await env.CHECKS.create({ id: job, params: { id: check.id, owner: check.owner } });
  } catch (error) {
    await notRead(env, check.id, check.owner, LOST);
    throw error;
  }
  return row;
}

export async function createCheck(request: Request, env: Env, owner: string) {
  if (Number(request.headers.get("content-length")) > MAX_TOTAL) return fail(413, "Those pictures are too large");
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll("image") ?? []).filter((f): f is File => typeof f !== "string");
  if (!files.length) return fail(400, "Add a screenshot of the size chart");
  if (files.length > MAX_IMAGES) return fail(400, `Add up to ${MAX_IMAGES} pictures`);
  if (files.some((f) => f.type !== "image/jpeg")) return fail(415, "Please upload JPEG pictures");
  const id = crypto.randomUUID();
  const keys: string[] = [];
  for (const file of files) {
    const data = await file.arrayBuffer();
    try {
      await env.IMAGES.info(new Blob([data]).stream());
    } catch {
      return fail(422, "One of those files could not be read as a picture");
    }
    const key = `checks/${id}/${crypto.randomUUID()}`;
    await env.PHOTOS.put(key, data, { httpMetadata: { contentType: "image/jpeg" } });
    keys.push(key);
  }
  // Taobao's share button copies a whole message, so keep only the link.
  const url = String(form?.get("url") ?? "").match(/https?:\/\/[^\s「」【】<>"']+/i)?.[0].slice(0, 2000) ?? "";
  const row = await env.DB.prepare("INSERT INTO checks (id, owner, url, images) VALUES (?, ?, ?, ?) RETURNING *")
    .bind(id, owner, url, JSON.stringify(keys)).first<Check>();
  return show(env, await start(env, row!), 201);
}

async function change(request: Request, env: Env, check: Check) {
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const set: Record<string, string | number | null> = {};
  if (body.chart !== undefined) {
    if (check.state !== "read") return fail(409, "This chart has not been read yet");
    try {
      set.chart = JSON.stringify(validateChart(body.chart));
    } catch (error) {
      return fail(400, (error as Error).message);
    }
  }
  if (body.confirmed !== undefined) set.confirmed = body.confirmed === true ? 1 : 0;
  if (set.confirmed) set.error = "";
  if (set.confirmed && !(set.chart ?? check.chart)) return fail(409, "This chart has not been read yet");
  if (body.pref !== undefined) {
    if (!fitPrefs.includes(body.pref as FitPref)) return fail(400, "Unknown fit");
    set.pref = body.pref as FitPref;
  }
  if (body.status !== undefined) {
    if (!checkStatuses.includes(body.status as CheckStatus)) return fail(400, "Unknown status");
    set.status = body.status as CheckStatus;
  }
  if (body.bought_size !== undefined) {
    if (typeof body.bought_size !== "string" || body.bought_size.length > 20) return fail(400, "Check the size");
    set.bought_size = body.bought_size.trim();
  }
  if (body.yardstick_id !== undefined) {
    const known = body.yardstick_id === null || (await yardsticks(env, check.owner)).some((y) => y.id === body.yardstick_id);
    if (!known) return fail(400, "That item has no measurements");
    set.yardstick_id = body.yardstick_id as string | null;
  }
  // Column names come from the fixed list above, never from the request.
  const fields = Object.keys(set);
  if (!fields.length) return show(env, check);
  return show(env, await env.DB.prepare(`UPDATE checks SET ${fields.map((f) => `${f} = ?`).join(", ")} WHERE id = ? AND owner = ? RETURNING *`)
    .bind(...fields.map((f) => set[f]), check.id, check.owner).first<Check>());
}

/** Puts something bought into the wardrobe using the shop's own picture, so there is nothing to photograph. */
async function addToWardrobe(env: Env, check: Check) {
  if (check.status !== "bought") return fail(409, "Say which size you bought first");
  const stored = check.picture && (await env.PHOTOS.get(check.picture));
  if (!stored) return fail(409, "There is no picture of this item");
  // Claimed first, so that two taps cannot add it (and pay for it) twice.
  const id = crypto.randomUUID();
  const claimed = await env.DB.prepare("UPDATE checks SET item_id = ? WHERE id = ? AND owner = ? AND item_id IS NULL RETURNING id")
    .bind(id, check.id, check.owner).first();
  if (!claimed) return fail(409, "This is already in your wardrobe");
  try {
    return Response.json(viewItem(await add(env, check.owner, await stored.arrayBuffer(), "image/jpeg", { id, shop: true, size: check.bought_size })), { status: 201 });
  } catch (error) {
    if (!(await find(env, id, check.owner))) await env.DB.prepare("UPDATE checks SET item_id = NULL WHERE id = ?").bind(check.id).run();
    throw error;
  }
}

/** Everything under /api/checks/:id. */
export async function checkRoute(request: Request, env: Env, owner: string, id: string, rest: string): Promise<Response> {
  const check = await findCheck(env, id, owner);
  if (!check) return fail(404, "This check no longer exists");
  const images = [...(JSON.parse(check.images) as string[]), ...(check.picture ? [check.picture] : [])];
  if (request.method === "PATCH" && !rest) return change(request, env, check);
  if (request.method === "POST" && rest === "/read") return check.state === "reading" ? fail(409, "This is already being read") : show(env, await start(env, check));
  if (request.method === "POST" && rest === "/item") return addToWardrobe(env, check);
  if (request.method === "DELETE" && !rest) {
    await env.DB.prepare("DELETE FROM checks WHERE id = ? AND owner = ?").bind(id, owner).run();
    if (images.length) await env.PHOTOS.delete(images);
    return new Response(null, { status: 204 });
  }
  if (request.method === "GET" && rest.startsWith("/image/")) {
    const key = images.find((k) => k.endsWith(rest.slice("/image".length)));
    const object = key && (await env.PHOTOS.get(key));
    if (!object) return fail(404, "Picture not found");
    return new Response(object.body, {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
    });
  }
  return fail(405, "Method not allowed");
}

/** Saves an item's measurements, or attaches ones that had no wardrobe item yet. */
export async function saveYardstick(request: Request, env: Env, owner: string) {
  const body = ((await request.json().catch(() => null)) ?? {}) as { id?: unknown; item_id?: unknown; measures?: unknown };
  const item = typeof body.item_id === "string" ? await find(env, body.item_id, owner) : null;
  if (!item) return fail(404, "Item not found");
  if (!groupOf(item.type)) return fail(400, "Only tops, trousers and shorts can be measured");
  if (typeof body.id === "string") {
    const linked = await env.DB.prepare("UPDATE yardsticks SET item_id = ? WHERE id = ? AND owner = ? AND item_id IS NULL RETURNING id")
      .bind(item.id, body.id, owner).first();
    if (!linked) return fail(409, "Those measurements are already used");
  } else {
    const measures = tidyMeasures(body.measures);
    if (!Object.keys(measures).length) {
      await env.DB.prepare("DELETE FROM yardsticks WHERE item_id = ? AND owner = ?").bind(item.id, owner).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO yardsticks (id, owner, item_id, measures) VALUES (?, ?, ?, ?)
         ON CONFLICT (item_id) DO UPDATE SET measures = excluded.measures`,
      ).bind(crypto.randomUUID(), owner, item.id, JSON.stringify(measures)).run();
    }
  }
  await env.DB.prepare("UPDATE items SET fits = 'good' WHERE id = ? AND owner = ?").bind(item.id, owner).run();
  return listFit(env, owner);
}
