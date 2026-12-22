import { CATEGORIES, parseDescription, pressedPrompt, type Details } from "./garment.ts";

const VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

/** FLUX.2 on Workers AI only accepts reference images smaller than 512x512. */
export async function shrink(env: Env, photo: ArrayBuffer): Promise<ArrayBuffer> {
  const result = await env.IMAGES.input(new Blob([photo]).stream())
    .transform({ width: 511, height: 511, fit: "scale-down" })
    .output({ format: "image/jpeg", quality: 92 });
  return result.response().arrayBuffer();
}

export async function describe(env: Env, jpeg: ArrayBuffer): Promise<Details> {
  const text = { type: "string" };
  const properties = {
    name: text, category: { type: "string", enum: CATEGORIES }, colour: text, pattern: text,
    material: text, brand: text, description: text,
  };
  const input = {
    messages: [
      {
        role: "system",
        content:
          "You catalogue clothing for a digital wardrobe. Describe only the main item, not its surroundings or creases. " +
          "Use British English. name is short, in sentence case. description is one or two factual sentences and states the sleeve or leg length where relevant. " +
          "colour is specific, such as navy rather than blue, allowing for dim lighting. " +
          "If material is uncertain give the likeliest. brand is an empty string unless it is clearly legible.",
      },
      {
        role: "user",
        content: [
          { type: "text", text: "Catalogue this item as JSON." },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}` } },
        ],
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "garment", strict: true,
        schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
      },
    },
    max_completion_tokens: 1500,
    chat_template_kwargs: { enable_thinking: false },
  };
  const reply = (await env.AI.run(VISION_MODEL as any, input as any)) as any;
  return parseDescription(reply?.choices?.[0]?.message?.content ?? reply?.response);
}

export async function press(env: Env, jpeg: ArrayBuffer, details: Details): Promise<Uint8Array> {
  const form = new FormData();
  form.append("prompt", pressedPrompt(details));
  form.append("input_image_0", new Blob([jpeg], { type: "image/jpeg" }), "item.jpg");
  form.append("width", "1024");
  form.append("height", "1024");
  const encoded = new Response(form);
  const reply = (await env.AI.run(IMAGE_MODEL as any, {
    multipart: { body: encoded.body, contentType: encoded.headers.get("content-type") },
  } as any)) as { image?: string };
  if (!reply?.image) throw new Error("The image model returned no image");
  return Buffer.from(reply.image, "base64");
}
