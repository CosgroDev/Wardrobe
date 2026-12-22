import type { Details } from "./garment.ts";

export type Row = Details & {
  id: string; owner: string; status: "draft" | "saved";
  original_key: string; clean_key: string | null; previous_key: string | null; created_at: string;
  image_kind: "pending" | "pressed" | "cutout" | "failed"; image_note: string; detail_box: string;
  is_read: 0 | 1; batch: string; position: number; job: string; fits: string;
};

export const find = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM items WHERE id = ? AND owner = ?").bind(id, owner).first<Row>();

export async function remove(env: Env, item: Row) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM items WHERE id = ? AND owner = ?").bind(item.id, item.owner),
    env.DB.prepare("DELETE FROM yardsticks WHERE item_id = ? AND owner = ?").bind(item.id, item.owner),
    env.DB.prepare("UPDATE checks SET item_id = NULL WHERE item_id = ? AND owner = ?").bind(item.id, item.owner),
  ]);
  await env.PHOTOS.delete([item.original_key, item.clean_key, item.previous_key].filter((k) => k !== null));
}

export const WENT_WRONG = "Something went wrong with this photo. Try again, or delete it and add it again.";

/** Swaps back to the image before this one. Returns null if there is none, or one is being made. */
export async function restore(env: Env, item: Row): Promise<Row | null> {
  // Where an image is stored says how it was made.
  const kind = item.previous_key?.includes("/cutout/") ? "cutout" : "pressed";
  return env.DB.prepare(
    `UPDATE items SET clean_key = previous_key, previous_key = clean_key, image_kind = ?, image_note = ''
     WHERE id = ? AND owner = ? AND previous_key = ? AND image_kind != 'pending' RETURNING *`,
  ).bind(kind, item.id, item.owner, item.previous_key).first<Row>();
}

export async function giveUp(env: Env, item: { id: string; owner: string }, note: string) {
  await env.DB.prepare(
    "UPDATE items SET is_read = 1, image_note = ?, image_kind = CASE WHEN clean_key IS NULL THEN 'failed' WHEN clean_key LIKE '%/cutout/%' THEN 'cutout' ELSE 'pressed' END WHERE id = ? AND owner = ?",
  ).bind(note, item.id, item.owner).run();
}

/** True if a background job stopped without saying so. One that cannot be found yet may only just have been created. */
export async function isDead(jobs: Workflow<any>, id: string): Promise<boolean> {
  const state = await jobs.get(id).then((job) => job.status()).catch(() => null);
  if (state?.status !== "errored" && state?.status !== "terminated") return false;
  console.error("job died", id, JSON.stringify(state.error ?? state.status));
  return true;
}

/** Marks items whose background job died before it could say so. Returns true if there were any. */
export async function giveUpOnDead(env: Env, rows: Row[]): Promise<boolean> {
  const working = rows.filter((row) => row.job && (!row.is_read || row.image_kind === "pending"));
  const dead = await Promise.all(working.map(async (row) => {
    if (!(await isDead(env.ITEMS, row.job))) return false;
    await giveUp(env, row, WENT_WRONG);
    return true;
  }));
  return dead.includes(true);
}
