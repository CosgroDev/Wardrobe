/** Small helpers used by both the wardrobe and the fit check. */

export const UNDO_MS = 10_000;
export const $ = (id) => document.getElementById(id);
export const label = (c) => c && c[0].toUpperCase() + c.slice(1);

export class SignedOut extends Error {}

export async function api(path, options) {
  let response;
  try {
    // Access answers an expired sign-in with a redirect to its login page.
    response = await fetch(path, { ...options, redirect: "manual" });
  } catch {
    throw new Error("Could not reach your wardrobe. Check your connection and try again.");
  }
  if (response.type === "opaqueredirect" || response.status === 401) {
    showSignIn();
    throw new SignedOut("You have been signed out.");
  }
  if (response.status === 204) return null;
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? "Something went wrong. Please try again.");
  return body;
}

export const sendJson = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Remembered on this device only. */
export const memory = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } },
};

export function showProblem(text, action, onclick) {
  $("problem").replaceChildren(el("p", { textContent: text }), el("button", { type: "button", textContent: action, onclick }));
  $("problem").hidden = false;
}
export const showSignIn = () => showProblem("You have been signed out.", "Sign in again", () => location.reload());

let toastTimer = 0;
export function toast(text, undo) {
  clearTimeout(toastTimer);
  // Anything outside an open dialog cannot be tapped, so the message has to move into it.
  (document.querySelector("dialog[open]") ?? document.body).append($("toast"));
  $("toast").hidden = false;
  $("toast").replaceChildren(el("span", { textContent: text }), ...(undo ? [el("button", {
    type: "button", textContent: "Undo", onclick: () => { $("toast").hidden = true; undo(); },
  })] : []));
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, undo ? UNDO_MS : 4000);
}

/** Phone photos are large and may be HEIC; the browser converts them to a sensible JPEG. */
export async function toJpeg(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser could not open that photo. Try a JPEG or PNG.");
  }
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That photo could not be converted."))), "image/jpeg", 0.9));
}
