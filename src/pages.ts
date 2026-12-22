import html from "../public/index.html";
import css from "../public/style.css";
// wrangler.jsonc bundles this browser script as text, not as code
import js from "../public/app.js";
import { TYPES } from "./names.ts";

const FILES: Record<string, [body: string, type: string]> = {
  "/": [html as string, "text/html"],
  "/style.css": [css as string, "text/css"],
  "/types.js": [`export const TYPES = ${JSON.stringify(TYPES)};`, "text/javascript"],
  "/app.js": [js as string, "text/javascript"],
};

export function page(method: string, pathname: string): Response {
  const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : null;
  if (!file) return new Response("Page not found", { status: 404 });
  if (method !== "GET" && method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  return new Response(file[0], {
    headers: {
      "content-type": `${file[1]}; charset=utf-8`,
      "cache-control": "no-cache",
      "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'",
      "x-content-type-options": "nosniff",
    },
  });
}
