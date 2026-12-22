import html from "../public/index.html";
import css from "../public/style.css";
// wrangler.jsonc bundles this browser script as text, not as code
import js from "../public/app.js";
import icon180 from "../icons/icon-180.png";
import icon512 from "../icons/icon-512.png";
import { TYPES } from "./names.ts";

const FILES: Record<string, [body: string | ArrayBuffer, type: string]> = {
  "/": [html as string, "text/html"],
  "/style.css": [css as string, "text/css"],
  "/manifest.webmanifest": [JSON.stringify({
    name: "Wardrobe", short_name: "Wardrobe", start_url: "/", display: "standalone",
    background_color: "#f3f5f5", theme_color: "#f3f5f5",
    icons: [180, 512].map((size) => ({ src: `/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" })),
  }), "application/manifest+json"],
  "/icon-180.png": [icon180 as ArrayBuffer, "image/png"],
  "/icon-512.png": [icon512 as ArrayBuffer, "image/png"],
  "/types.js": [`export const TYPES = ${JSON.stringify(TYPES)};`, "text/javascript"],
  "/app.js": [js as string, "text/javascript"],
};

export function page(method: string, pathname: string): Response {
  const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : null;
  if (!file) return new Response("Page not found", { status: 404 });
  if (method !== "GET" && method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  return new Response(file[0], {
    headers: {
      "content-type": file[1].startsWith("image/") ? file[1] : `${file[1]}; charset=utf-8`,
      "cache-control": "no-cache",
      "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'",
      "x-content-type-options": "nosniff",
    },
  });
}
