import type { Details } from "./garment.ts";

export type Row = Details & {
  id: string; owner: string; status: "draft" | "saved";
  original_key: string; clean_key: string | null; created_at: string;
  image_kind: "pending" | "pressed" | "cutout" | "failed"; image_note: string; detail_box: string;
  is_read: 0 | 1; batch: string; position: number;
};

export const find = (env: Env, id: string, owner: string) =>
  env.DB.prepare("SELECT * FROM items WHERE id = ? AND owner = ?").bind(id, owner).first<Row>();

export async function remove(env: Env, item: Row) {
  await env.DB.prepare("DELETE FROM items WHERE id = ? AND owner = ?").bind(item.id, item.owner).run();
  await env.PHOTOS.delete([item.original_key, item.clean_key].filter((k) => k !== null));
}
