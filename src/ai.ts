import { askClaude } from "./claude.ts";
import { FITS, NOT_IRONED, cropFor, editPrompt, parseReading, pressedPrompt, shopCrop, touchesEdge, type Box, type Details, type Reading } from "./garment.ts";
import { ALL_TYPES, COLOURS, standardName, tidyTeam } from "./names.ts";

const VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";
/** Paid from prepaid AI Gateway credits. Far more faithful than the backup. */
const IMAGE_MODEL = "openai/gpt-image-2.6-sunburst";
/** Billed as normal Workers AI usage. Used when the main model is unavailable, refuses, or credits run out. */
const BACKUP_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
/** Compares images made from shop pictures. Paid from AI Gateway credits, under a US cent each. */
const SHOP_CHECK_MODEL = "anthropic/claude-haiku-5.5";
const BACKUP_ATTEMPTS = 3;
/** The checker's score (0-10) at which an image counts as faithful. */
export const GOOD_SCORE = 7;

type Bytes = ArrayBuffer | Uint8Array<ArrayBuffer>;
const open = (env: Env, image: Bytes) => env.IMAGES.input(new Blob([image]).stream());

async function jpeg(env: Env, image: Bytes, transform: ImageTransform): Promise<ArrayBuffer> {
  const result = await open(env, image).transform(transform).output({ format: "image/jpeg", quality: 92 });
  return result.response().arrayBuffer();
}

/** Throws if the file is not a readable image. */
export const forVision = (env: Env, photo: Bytes) => jpeg(env, photo, { width: 1024, height: 1024, fit: "scale-down" });
/** Larger, so that small lettering such as a club badge can be read. */
export const forReading = (env: Env, photo: Bytes) => jpeg(env, photo, { width: 2048, height: 2048, fit: "scale-down" });

async function look(env: Env, prompt: string, images: Bytes[], properties: Record<string, unknown>): Promise<unknown> {
  const reply = (await env.AI.run(VISION_MODEL as any, {
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt },
        ...images.map((image) => ({
          type: "image_url",
          image_url: { url: `data:image/jpeg;base64,${Buffer.from(image as ArrayBuffer).toString("base64")}` },
        })),
      ],
    }],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "reply", strict: true,
        schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
      },
    },
    temperature: 0,
    max_completion_tokens: 1500,
    chat_template_kwargs: { enable_thinking: false },
  } as any)) as any;
  return reply?.choices?.[0]?.message?.content ?? reply?.response;
}

const text = { type: "string" };

export async function read(env: Env, photo: Bytes, shop = false): Promise<Reading> {
  const found = parseReading(await look(env,
    "Catalogue this photo for a digital wardrobe, in British English. " +
    (shop ? "It is from a shop's listing: ignore every logo, banner, price, watermark, sticker and inset picture laid over it, in every field, including legible_text. " : "") +
    "kind: 'item' if it shows an item of clothing, shoes or an accessory; 'label' if it is a close-up of a size, brand or care label " +
    "with no whole item in view; 'none' if it shows neither. Describe only the main item, not its surroundings or creases. " +
    "type: the closest match; a replica or team top is a football, rugby or cricket shirt. " +
    "colour: the main colour, allowing for dim or tinted lighting. second_colour: only if it covers a large part of the item, not trim or print; otherwise none. " +
    "team: the sports team or club, only if its name is readable as words, spelt exactly as printed; otherwise an empty string. " +
    "description: two or three precise sentences covering sleeve or leg length, neckline or closure, every colour, " +
    "the stripe, check or motif layout, and where each logo, rip, patch or pocket sits. " +
    "In every field, name a team, club or model only if you can read its name in the photo, spelt as printed; otherwise just say football crest or similar. " +
    "legible_text: copy out every word and number you can actually read in the photo, or an empty string. " +
    "fibre_content: the fibre percentages if printed on a label, such as '98% cotton, 2% elastane', otherwise an empty string. " +
    "material: the likeliest main fabric of the item. " +
    "brand: only a brand name you can read as written words. Never infer it from stripes, a logo shape or style, and never use words about fit, size or fabric. Otherwise an empty string. " +
    "logo_brand: the brand whose symbol is unmistakably visible, such as the Nike swoosh. Stripes, shape and style do not count. Otherwise an empty string. " +
    "size: only if legible on a label or the item, otherwise an empty string. Give just the size, such as M, 32/34 or UK 9. " +
    "fit: if a label states the fit, use that; otherwise judge it from the cut and proportions; empty for shoes and accessories. " +
    "detail_box: [top, left, bottom, right] scaled 0-1000, tightly round the most distinctive logo, print, motif or feature, not a neck label. " +
    "badge_box: the same, tightly round the club or team badge; all zeros if there is none.",
    [photo],
    {
      kind: { type: "string", enum: ["item", "label", "none"] }, legible_text: text, fibre_content: text,
      type: { type: "string", enum: ALL_TYPES }, colour: { type: "string", enum: COLOURS },
      second_colour: { type: "string", enum: ["none", ...COLOURS] }, pattern: text, material: text, brand: text, logo_brand: text, team: text, size: text, fit: { type: "string", enum: FITS }, description: text,
      detail_box: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 },
      badge_box: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 },
    }));
  if (found.category !== "sports shirts") return found;
  const team = await readBadge(env, photo, found.badge).catch((error) => {
    console.warn("badge not read", String(error));
    return "";
  });
  // Lettering on a badge is too small to trust in the full photo: similar club names get mixed up.
  const seen = team || (found.badge && /\bFC$/.test(found.team) ? "" : found.team);
  return { ...found, team: seen, name: standardName({ ...found, team: seen }) };
}

/** Reads the club name from an enlarged badge. */
async function readBadge(env: Env, photo: Bytes, badge: Box | null): Promise<string> {
  const { width, height } = (await env.IMAGES.info(new Blob([photo]).stream())) as { width: number; height: number };
  const crop = cropFor(badge, width, height);
  if (!crop) return "";
  const reply = await look(env,
    "This is a close-up of a team badge on a shirt. letters: spell out the name written on the badge one letter at a time, separated by hyphens, " +
    "exactly as printed, without guessing which club it is. name: those same letters joined into words. Both are empty strings if you cannot read a name.",
    [await jpeg(env, photo, { trim: crop, width: 1024, height: 1024, fit: "cover" })], { letters: text, name: text });
  return tidyTeam(String(JSON.parse(String(reply)).name ?? "").trim().slice(0, 60));
}

async function generateBackup(env: Env, prompt: string, references: Bytes[]): Promise<Uint8Array<ArrayBuffer>> {
  const form = new FormData();
  form.append("prompt", prompt);
  references.forEach((image, i) => form.append(`input_image_${i}`, new Blob([image], { type: "image/jpeg" }), `${i}.jpg`));
  form.append("width", "1024");
  form.append("height", "1024");
  const encoded = new Response(form);
  const reply = (await env.AI.run(BACKUP_IMAGE_MODEL as any, {
    multipart: { body: encoded.body, contentType: encoded.headers.get("content-type") },
  } as any)) as { image?: string };
  if (!reply?.image) throw new Error("The image model returned no image");
  return new Uint8Array(Buffer.from(reply.image, "base64"));
}

async function generate(env: Env, prompt: string, photo: Bytes): Promise<Uint8Array<ArrayBuffer>> {
  const reply = (await env.AI.run(IMAGE_MODEL as any, {
    prompt,
    images: [`data:image/jpeg;base64,${Buffer.from(photo as ArrayBuffer).toString("base64")}`],
    quality: "medium", size: "1024x1024", background: "opaque", output_format: "jpeg",
  } as any, { gateway: { id: "default" } })) as any;
  const image: unknown = reply?.result?.image ?? reply?.image;
  if (typeof image !== "string") throw new Error(`No image returned: ${JSON.stringify(reply).slice(0, 200)}`);
  if (!image.startsWith("http")) return new Uint8Array(Buffer.from(image.split(",").pop()!, "base64"));
  const file = await fetch(image);
  if (!file.ok) throw new Error(`Could not download the image: ${file.status}`);
  return new Uint8Array(await file.arrayBuffer());
}

type Attempt = { image: Uint8Array<ArrayBuffer>; score: number; differences: string };

/** The same comparison for a shop's picture. The usual model takes the shop's stickers for part of the item, or misses real logos. */
const checkShop = (env: Env, { name }: Details, picture: Bytes, image: Bytes): Promise<{ score: number; differences: string }> => askClaude(env, {
  model: SHOP_CHECK_MODEL, effort: "low", maxTokens: 2000, images: [picture, image],
  text: `The first image is a shop's listing picture of a real item (${name}). The second is an attempt to show the same item clean and neat, by itself, on a white background. ` +
    "The shop may have laid graphics over its picture, such as its logo, a banner, price, watermark, sticker, large lettering or inset picture. They are not part of the item, " +
    "so it is right that they are gone and that what they covered has been filled in. " +
    "details_in_photo: list the distinctive details of the item itself (logos, text, labels, rips, patches, pockets, stripes) with their count and side. " +
    "differences: check each one in the second image and list only those missing, added, duplicated, blank or altered. Empty if none. " +
    "Ignore creases, lighting, background, pose, viewing angle, people and props. If a person, hand, prop or shop graphic is still in the second image, score 3 at most. " +
    "score 0-10: 10 indistinguishable, 7 tiny differences only, 4 one noticeable detail missing, added or wrong, 0 a different item.",
  schema: {
    type: "object", additionalProperties: false, required: ["details_in_photo", "differences", "score"],
    properties: { details_in_photo: text, differences: text, score: { type: "integer" } },
  },
});

/** Compares one attempt with the photo. One pair per request: given several at once the model mixes them up. */
async function check(env: Env, details: Details, photo: Bytes, image: Uint8Array<ArrayBuffer>, shop = false): Promise<Attempt> {
  const [reply, pixels] = await Promise.all([
    shop ? checkShop(env, details, photo, image) : look(env,
      `The first image is a photo of a real item (${details.name}). The second is an attempt to show the same item clean and neat, by itself, on a white background. ` +
      "details_in_photo: list the distinctive details in the first image (logos, text, labels, rips, patches, pockets, stripes) with their count and side. " +
      "differences: check each one in the second image and list any missing, added, duplicated, blank or altered. " +
      "Ignore creases, lighting, background, pose and viewing angle, and anything in the first image that is not the item, such as people, socks and bags. " +
      "If a person, sock, hand or other object is still in the second image, score 3 at most. " +
      "score 0-10: 10 indistinguishable, 7 tiny differences only, 4 one noticeable detail missing, added or wrong, 0 a different item.",
      [photo, image], { details_in_photo: text, differences: text, score: { type: "integer" } }).then((reply) => JSON.parse(String(reply))),
    open(env, image).transform({ width: 64, height: 64, fit: "squeeze" }).output({ format: "rgba" })
      .then((r) => r.response().arrayBuffer()),
  ]);
  const { score, differences } = reply;
  const cut = touchesEdge(new Uint8Array(pixels), 64, 64);
  return {
    image,
    score: cut ? Math.min(score, 3) : score,
    differences: `${cut ? "Part of the item was cut off by the frame. " : ""}${differences}`
      .replace(/the second image/gi, "the new image").replace(/the first image/gi, shop ? "the shop's picture" : "your photo").slice(0, 600),
  };
}

/** Cuts the item's picture out of a shop's screenshot. Null if the screenshot does not really show it. */
export async function cropShop(env: Env, screenshot: Bytes, picture: unknown): Promise<ArrayBuffer | null> {
  const { width, height } = (await env.IMAGES.info(new Blob([screenshot]).stream())) as { width: number; height: number };
  const crop = shopCrop(picture, width, height);
  return crop && jpeg(env, screenshot, { trim: crop });
}

/** Makes a pressed image and checks it, trying once more with the mistakes pointed out if it is not good. */
export async function press(env: Env, original: Bytes, details: Details, box: Box | null, shop = false): Promise<Attempt | null> {
  const [photo, large] = await Promise.all([
    forVision(env, original),
    // A shop's picture is cropped close, which the image model copies by letting the item run off the edge. A margin stops that.
    jpeg(env, original, { width: 1536, height: 1536, fit: "scale-down", ...(shop && { border: { color: "#ffffff", width: 160 } }) }),
  ]);
  let best: Attempt | null = null;
  for (let round = 0; round < 2; round++) {
    try {
      const image = await generate(env, editPrompt(details, best?.differences, shop), large);
      // If only the checker fails, keep the image but ask the user to look at it.
      const attempt = await check(env, details, photo, image, shop).catch((error): Attempt => {
        console.warn("check failed", String(error));
        return { image, score: GOOD_SCORE - 1, differences: "It could not be checked automatically." };
      });
      console.log("press", round, attempt.score, attempt.differences);
      if (!best || attempt.score > best.score) best = attempt;
      if (best.score >= GOOD_SCORE) return best;
    } catch (error) {
      console.warn("main image model failed", String(error));
      break;
    }
  }
  if (best) return best;
  if (NOT_IRONED.includes(details.category)) return null;
  const backup = await pressBackup(env, original, photo, details, box);
  return backup && { ...backup, score: Math.min(backup.score, GOOD_SCORE - 1), differences: `The better image model was unavailable, so a simpler one was used. ${backup.differences}` };
}

/** Makes several images with the simpler model and keeps the most faithful. */
async function pressBackup(env: Env, original: Bytes, photo: Bytes, details: Details, box: Box | null): Promise<Attempt | null> {
  const { width, height } = (await env.IMAGES.info(new Blob([original]).stream())) as { width: number; height: number };
  const crop = cropFor(box, width, height);
  // This model only accepts reference images smaller than 512x512, hence the separate close-up.
  const references = await Promise.all([
    jpeg(env, original, { width: 511, height: 511, fit: "scale-down" }),
    ...(crop ? [jpeg(env, original, { trim: crop, width: 511, height: 511, fit: "scale-down" })] : []),
  ]);
  const prompt = pressedPrompt(details, crop !== null);
  const results = await Promise.allSettled(Array.from({ length: BACKUP_ATTEMPTS }, async () =>
    check(env, details, photo, await generateBackup(env, prompt, references))));
  let best: Attempt | null = null;
  for (const result of results) {
    if (result.status === "rejected") console.warn("backup attempt failed", String(result.reason));
    else if (!best || result.value.score > best.score) best = result.value;
  }
  return best;
}

/** The real photo with its background replaced by white: exact, but not ironed. */
export async function cutOut(env: Env, original: Bytes): Promise<ArrayBuffer> {
  const result = await open(env, original)
    .transform({ segment: "foreground" })
    .transform({ width: 1024, height: 1024, fit: "pad", background: "#ffffff" })
    .output({ format: "image/jpeg", quality: 92, background: "#ffffff" });
  return result.response().arrayBuffer();
}
