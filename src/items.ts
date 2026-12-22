import type { Details } from "./garment.ts";

export type Row = Details & {
  id: string; owner: string; status: "draft" | "saved";
  original_key: string; clean_key: string | null; created_at: string;
  image_kind: "pending" | "pressed" | "cutout" | "failed"; image_note: string; detail_box: string;
  is_read: 0 | 1; batch: string; position: number; job: string;
};

export const find = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM items WHERE id = ? AND owner = ?").bind(id, owner).first<Row>();

export async function remove(env: Env, item: Row) {
  await env.DB.prepare("DELETE FROM items WHERE id = ? AND owner = ?").bind(item.id, item.owner).run();
  await env.PHOTOS.delete([item.original_key, item.clean_key].filter((k) => k !== null));
}

export const WENT_WRONG = "Something went wrong with this photo. Try “Redo image”, or delete it and add it again.";

export async function giveUp(env: Env, item: { id: string; owner: string }, note: string) {
  await env.DB.prepare(
    "UPDATE items SET is_read = 1, image_note = ?, image_kind = CASE WHEN clean_key IS NULL THEN 'failed' ELSE 'pressed' END WHERE id = ? AND owner = ?",
  ).bind(note, item.id, item.owner).run();
}

/** Marks items whose background job died before it could say so. Returns true if there were any. */
export async function giveUpOnDead(env: Env, rows: Row[]): Promise<boolean> {
  const working = rows.filter((row) => row.job && (!row.is_read || row.image_kind === "pending"));
  const dead = await Promise.all(working.map(async (row) => {
    // A job that cannot be found yet may only just have been created.
    const state = await env.ITEMS.get(row.job).then((job) => job.status()).catch(() => null);
    if (state?.status !== "errored" && state?.status !== "terminated") return false;
    console.error("job died", row.id, JSON.stringify(state.error ?? state.status));
    await giveUp(env, row, WENT_WRONG);
    return true;
  }));
  return dead.includes(true);
}
