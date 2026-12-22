type Request = { model: string; system?: string; effort: "low" | "medium"; maxTokens: number; schema: object; images: (ArrayBuffer | Uint8Array)[]; text: string };

/** The model did not answer, even at the second time of asking. */
export class NoAnswer extends Error {}
/** The answer was longer than allowed. */
export class TooLong extends Error {}

/** Asks a Claude model about some JPEG pictures, paid from AI Gateway credits. Replies with JSON that fits the schema. */
export async function askClaude(env: Env, { model, system, effort, maxTokens, schema, images, text }: Request): Promise<any> {
  const ask = () => env.AI.run(model as any, {
    max_tokens: maxTokens,
    ...(system && { system }),
    output_config: { effort, format: { type: "json_schema", schema } },
    messages: [{
      role: "user",
      content: [
        ...images.map((image) => ({
          type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(image as ArrayBuffer).toString("base64") },
        })),
        { type: "text", text },
      ],
    }],
  } as any, { gateway: { id: "default" } });
  // The connection sometimes drops before any answer, so try once more before giving up.
  const reply = (await ask()
    .catch(async (error) => {
      console.warn("no answer", model, String(error));
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return ask();
    })
    .catch((error) => {
      throw new NoAnswer(String(error));
    })) as any;
  const message = reply?.result ?? reply;
  if (message?.stop_reason === "max_tokens") throw new TooLong();
  const answer = message?.content?.find((part: any) => part.type === "text")?.text;
  if (typeof answer !== "string") throw new Error(`No answer in the reply: ${JSON.stringify(reply).slice(0, 200)}`);
  return JSON.parse(answer);
}
