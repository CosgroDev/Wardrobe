import { CATEGORIES, FITS, cropFor, parseReading, pressedPrompt, touchesEdge, type Box, type Details, type Reading } from "./garment.ts";

const VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const ATTEMPTS = 3;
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

export async function read(env: Env, photo: Bytes): Promise<Reading> {
  return parseReading(await look(env,
    "Catalogue this photo for a digital wardrobe, in British English. " +
    "kind: 'item' if it shows an item of clothing, shoes or an accessory; 'label' if it is a close-up of a size, brand or care label " +
    "with no whole item in view; 'none' if it shows neither. Describe only the main item, not its surroundings or creases. " +
    "name: short, in sentence case. colour: specific, such as navy rather than blue, allowing for dim lighting. " +
    "description: two or three precise sentences covering sleeve or leg length, neckline or closure, every colour, " +
    "the stripe, check or motif layout, and where each logo, rip, patch or pocket sits. " +
    "legible_text: copy out every word and number you can actually read in the photo, or an empty string. " +
    "fibre_content: the fibre percentages if printed on a label, such as '98% cotton, 2% elastane', otherwise an empty string. " +
    "material: the likeliest main fabric of the item. " +
    "brand: only a brand name you can read as written words. Never infer it from stripes, a logo shape or style, and never use words about fit, size or fabric. Otherwise an empty string. " +
    "size: only if legible on a label or the item, otherwise an empty string. Give just the size, such as M, 32/34 or UK 9. " +
    "fit: if a label states the fit, use that; otherwise judge it from the cut and proportions; empty for shoes and accessories. " +
    "detail_box: [top, left, bottom, right] scaled 0-1000, tightly round the most distinctive logo, print, motif or feature, not a neck label.",
    [photo],
    {
      kind: { type: "string", enum: ["item", "label", "none"] }, legible_text: text, fibre_content: text,
      name: text, category: { type: "string", enum: CATEGORIES }, colour: text, pattern: text, material: text,
      brand: text, size: text, fit: { type: "string", enum: FITS }, description: text,
      detail_box: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 },
    }));
}

async function generate(env: Env, prompt: string, references: Bytes[]): Promise<Uint8Array<ArrayBuffer>> {
  const form = new FormData();
  form.append("prompt", prompt);
  references.forEach((image, i) => form.append(`input_image_${i}`, new Blob([image], { type: "image/jpeg" }), `${i}.jpg`));
  form.append("width", "1024");
  form.append("height", "1024");
  const encoded = new Response(form);
  const reply = (await env.AI.run(IMAGE_MODEL as any, {
    multipart: { body: encoded.body, contentType: encoded.headers.get("content-type") },
  } as any)) as { image?: string };
  if (!reply?.image) throw new Error("The image model returned no image");
  return new Uint8Array(Buffer.from(reply.image, "base64"));
}

type Attempt = { image: Uint8Array<ArrayBuffer>; score: number; differences: string };

/** Compares one attempt with the photo. One pair per request: given several at once the model mixes them up. */
async function check(env: Env, photo: Bytes, image: Uint8Array<ArrayBuffer>): Promise<Attempt> {
  const [reply, pixels] = await Promise.all([
    look(env,
      "The first image is a photo of a real item of clothing. The second is an attempt to show the same item ironed on a white background. " +
      "details_in_photo: list the distinctive details in the first image (logos, text, labels, rips, patches, pockets, stripes) with their count and side. " +
      "differences: check each one in the second image and list any missing, added, duplicated, blank or altered. " +
      "Ignore creases, lighting, background and pose. " +
      "score 0-10: 10 indistinguishable, 7 tiny differences only, 4 one noticeable detail missing, added or wrong, 0 a different item.",
      [photo, image], { details_in_photo: text, differences: text, score: { type: "integer" } }),
    open(env, image).transform({ width: 64, height: 64, fit: "squeeze" }).output({ format: "rgba" })
      .then((r) => r.response().arrayBuffer()),
  ]);
  const { score, differences } = JSON.parse(String(reply));
  const cut = touchesEdge(new Uint8Array(pixels), 64, 64);
  return {
    image,
    score: cut ? Math.min(score, 3) : score,
    differences: `${cut ? "Part of the item was cut off by the frame. " : ""}${differences}`
      .replace(/the second image/gi, "the new image").replace(/the first image/gi, "your photo").slice(0, 600),
  };
}

/** Makes several pressed images and returns the most faithful, trying again once with corrections if none is good. */
export async function press(env: Env, original: Bytes, details: Details, box: Box | null): Promise<Attempt | null> {
  const { width, height } = (await env.IMAGES.info(new Blob([original]).stream())) as { width: number; height: number };
  const crop = cropFor(box, width, height);
  // FLUX.2 on Workers AI only accepts reference images smaller than 512x512, hence the separate close-up.
  const [photo, ...references] = await Promise.all([
    forVision(env, original),
    jpeg(env, original, { width: 511, height: 511, fit: "scale-down" }),
    ...(crop ? [jpeg(env, original, { trim: crop, width: 511, height: 511, fit: "scale-down" })] : []),
  ]);
  let best: Attempt | null = null;
  for (let round = 0; round < 2; round++) {
    const prompt = pressedPrompt(details, crop !== null, (best as Attempt | null)?.differences);
    const results = await Promise.allSettled(Array.from({ length: ATTEMPTS }, async () =>
      check(env, photo, await generate(env, prompt, references))));
    for (const result of results) {
      if (result.status === "rejected") console.warn("attempt failed", String(result.reason));
      else if (!best || result.value.score > best.score) best = result.value;
    }
    console.log("press round", round, results.map((r) => (r.status === "fulfilled" ? r.value.score : "x")).join(" "));
    if (best && best.score >= GOOD_SCORE) break;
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
