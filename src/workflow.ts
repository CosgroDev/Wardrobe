import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { ChartError, readChart } from "./chart.ts";
import { findCheck, notRead } from "./checks.ts";
import { GOOD_SCORE, cropShop, cutOut, forReading, press, read } from "./ai.ts";
import { parseReading, type Box, type Details } from "./garment.ts";
import { standardName } from "./names.ts";
import { WENT_WRONG, find, fromShop, giveUp, remove, type Row } from "./items.ts";

export type Job = { id: string; owner: string; edits?: Partial<Details>; real?: boolean };

const STEP = { retries: { limit: 1, delay: "5 seconds" }, timeout: "5 minutes" } as const;

/** Reads a new photo if needed, then makes its wardrobe image. Keeps going whether or not the page is open. */
export class ItemWorkflow extends WorkflowEntrypoint<Env, Job> {
  async run({ payload: job }: Readonly<WorkflowEvent<Job>>, step: WorkflowStep) {
    try {
      const kind = await step.do("read photo", STEP, () => readPhoto(this.env, job));
      if (kind === "label") {
        // The item this label belongs to may still be being read.
        for (let i = 0; i < 24 && !(await step.do(`earlier photos read ${i}`, () => earlierRead(this.env, job))); i++) {
          await step.sleep(`wait ${i}`, "5 seconds");
        }
        await step.do("add label to item", () => addLabel(this.env, job));
      }
      if (kind === "item") await step.do("make image", STEP, () => makeImage(this.env, job));
    } catch (error) {
      console.error("item failed", job.id, String(error));
      await step.do("mark failed", () => giveUp(this.env, job, WENT_WRONG));
    }
  }
}

async function original(env: Env, item: Row): Promise<ArrayBuffer> {
  const stored = await env.PHOTOS.get(item.original_key);
  if (!stored) throw new Error("The original photo is missing");
  return stored.arrayBuffer();
}

async function readPhoto(env: Env, job: Job): Promise<"item" | "label" | "none"> {
  const item = await find(env, job.id, job.owner);
  if (!item) return "none"; // deleted meanwhile
  if (item.is_read) return "item";
  let understood = true;
  const found = await read(env, await forReading(env, await original(env, item)), fromShop(item)).catch((error) => {
    console.error("read failed", item.id, String(error));
    understood = false;
    return parseReading(null);
  });
  if (found.kind === "none") {
    await giveUp(env, job, "No clothing was found in this photo.");
    return "none";
  }
  // A label stays unread until it has been matched up, so it is never mistaken for an item.
  await env.DB.prepare(
    `UPDATE items SET is_read = ?, status = ?, name = ?, type = ?, category = ?, colour = ?, pattern = ?, material = ?, brand = ?, team = ?, size = ?,
     fit = ?, description = ?, detail_box = ? WHERE id = ? AND owner = ?`,
  ).bind(found.kind === "item" ? 1 : 0, understood ? "saved" : "draft", found.kind === "label" ? "Label" : found.name,
    found.type, found.category, found.colour, found.pattern, found.material, found.brand, found.team, item.size || found.size, found.fit, found.description,
    found.box ? JSON.stringify(found.box) : "", item.id, item.owner).run();
  return found.kind;
}

/** True once every earlier photo in the same upload has been dealt with. */
async function earlierRead(env: Env, job: Job): Promise<boolean> {
  const waiting = await env.DB.prepare(
    `SELECT 1 FROM items a JOIN items me ON me.id = ? WHERE a.owner = ? AND a.owner = me.owner AND a.batch = me.batch
     AND a.position < me.position AND a.is_read = 0 LIMIT 1`,
  ).bind(job.id, job.owner).first();
  return waiting === null;
}

/** A label adds its size, brand, fabric and fit to the item photographed just before it, then goes away. */
async function addLabel(env: Env, job: Job) {
  const label = await find(env, job.id, job.owner);
  if (!label) return;
  const item = await env.DB.prepare(
    `SELECT * FROM items WHERE owner = ? AND batch = ? AND position < ? AND is_read = 1 AND image_kind != 'failed'
     ORDER BY position DESC LIMIT 1`,
  ).bind(label.owner, label.batch, label.position).first<Row>();
  if (!item) return giveUp(env, job, "This looks like a label, but there was no item before it. Add the item and its label together.");
  const brand = label.brand || item.brand;
  const name = item.name === standardName(item) ? standardName({ ...item, brand }) : item.name;
  await env.DB.prepare("UPDATE items SET name = ?, size = ?, brand = ?, material = ?, fit = ? WHERE id = ? AND owner = ?")
    .bind(name, label.size || item.size, brand, label.material || item.material, label.fit || item.fit,
      item.id, item.owner).run();
  await remove(env, label);
}

/** Pressed by AI, or the real photo cut out. */
async function makeImage(env: Env, job: Job) {
  const item = await find(env, job.id, job.owner);
  if (!item) return;
  const photo = await original(env, item);
  const details = { ...item, ...job.edits };
  let image: ArrayBuffer | Uint8Array | null = null;
  let kind: Row["image_kind"] = "failed";
  let note = "";
  if (!job.real) {
    const best = await press(env, photo, details, item.detail_box ? (JSON.parse(item.detail_box) as Box) : null, fromShop(item)).catch((error) => {
      console.error("press failed", item.id, String(error));
      return null;
    });
    if (best) {
      image = best.image;
      kind = "pressed";
      if (best.score < GOOD_SCORE) note = best.differences;
    }
  }
  if (!image) {
    image = await cutOut(env, photo);
    kind = "cutout";
    if (!job.real) note = `The wardrobe image could not be made, so ${fromShop(item) ? "the shop's picture" : "your real photo"} is shown.`;
  }
  const key = `${item.id}/${kind}/${crypto.randomUUID()}`;
  await env.PHOTOS.put(key, image, { httpMetadata: { contentType: "image/jpeg" } });
  const updated = await env.DB.prepare("UPDATE items SET previous_key = clean_key, clean_key = ?, image_kind = ?, image_note = ? WHERE id = ? AND owner = ? RETURNING id")
    .bind(key, kind, note, item.id, item.owner).first();
  const unused = updated ? item.previous_key : key;
  if (unused) await env.PHOTOS.delete(unused).catch((error) => console.warn("old image not deleted", String(error)));
}

/** Reads the size chart in a fit check. */
export class CheckWorkflow extends WorkflowEntrypoint<Env, { id: string; owner: string }> {
  async run({ payload: { id, owner } }: Readonly<WorkflowEvent<{ id: string; owner: string }>>, step: WorkflowStep) {
    await step.do("read chart", { retries: { limit: 0, delay: 0 }, timeout: "3 minutes" }, async () => {
      const check = await findCheck(this.env, id, owner);
      if (!check) return;
      try {
        const images = await Promise.all((JSON.parse(check.images) as string[]).map(async (key) => {
          const stored = await this.env.PHOTOS.get(key);
          if (!stored) throw new Error("A picture is missing");
          return stored.arrayBuffer();
        }));
        const { chart, type, colour, picture } = await readChart(this.env, images);
        const crop = picture && (await cropShop(this.env, images[picture.image - 1], picture).catch((error) => {
          console.warn("picture not cropped", id, String(error)); // the chart matters more
          return null;
        }));
        const key = crop ? `checks/${id}/${crypto.randomUUID()}` : "";
        if (crop) await this.env.PHOTOS.put(key, crop, { httpMetadata: { contentType: "image/jpeg" } });
        const saved = await this.env.DB.prepare(
          "UPDATE checks SET state = 'read', confirmed = 0, chart = ?, type = ?, name = ?, colour = ?, picture = ? WHERE id = ? AND owner = ? RETURNING id",
        ).bind(JSON.stringify(chart), type, chart.title || type[0].toUpperCase() + type.slice(1), colour, key, id, owner).first();
        // Clears up the picture this one replaces, or this one if the check was deleted meanwhile.
        const unused = saved ? check.picture : key;
        if (unused && !check.images.includes(unused)) await this.env.PHOTOS.delete(unused);
      } catch (error) {
        console.error("chart not read", id, String(error));
        const reason = error instanceof ChartError ? error.message : "The chart could not be read. Try again, or use a sharper screenshot.";
        await notRead(this.env, id, owner, reason);
      }
    });
  }
}
