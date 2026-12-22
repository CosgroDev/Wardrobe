import { TYPES } from "/types.js";

const CATEGORIES = Object.keys(TYPES);
const FITS = ["", "skinny", "slim", "regular", "relaxed", "oversized"];
const FIELDS = ["name", "type", "size", "fit", "colour", "material", "brand", "team", "pattern"];
const SEARCH_FROM = 21; // items; fewer than this are quicker to look through
const UNDO_MS = 10_000;
const $ = (id) => document.getElementById(id);
const label = (c) => c && c[0].toUpperCase() + c.slice(1);
const categoryOf = (type) => CATEGORIES.find((c) => TYPES[c].includes(type)) ?? "other";

let items = [];
let filter = "all";
let query = "";
let current = null; // the open item
let showPhoto = false;
let sizing = false; // size buttons open for an item that already has one
let choosing = null; // ids picked for "Add sizes", or null
let before = ""; // the form as it was opened, to spot changes
let polling = 0;
let uploading = null; // { done, total } while photos are being sent
let failedUploads = []; // { file, batch, position, reason }
const run = new Set(); // items prepared since the line last cleared
const deleting = new Map(); // id -> timer, hidden until the undo time is up

/* ---------- Basics ---------- */

class SignedOut extends Error {}

async function api(path, options) {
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

const sendJson = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Remembered on this device only. */
const memory = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } },
};

function showProblem(text, action, onclick) {
  $("problem").replaceChildren(el("p", { textContent: text }), el("button", { type: "button", textContent: action, onclick }));
  $("problem").hidden = false;
}
const showSignIn = () => showProblem("You have been signed out.", "Sign in again", () => location.reload());

let toastTimer = 0;
function toast(text, undo) {
  clearTimeout(toastTimer);
  // Anything outside an open dialog cannot be tapped, so the message has to move into it.
  (document.querySelector("dialog[open]") ?? document.body).append($("toast"));
  $("toast").hidden = false;
  $("toast").replaceChildren(el("span", { textContent: text }), ...(undo ? [el("button", {
    type: "button", textContent: "Undo", onclick: () => { $("toast").hidden = true; undo(); },
  })] : []));
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, undo ? UNDO_MS : 4000);
}

const working = (i) => !i.is_read || i.image_kind === "pending";
const needsCheck = (i) => !working(i) && (i.status === "draft" || i.image_note !== "" || i.image_kind === "failed");
const hasFit = (category) => !["shoes", "accessories"].includes(category);
const hasTeam = (category) => category === "sports shirts";
const wantsSize = (i) => !working(i) && !i.size && !["accessories", "other"].includes(i.category);
const visible = () => items.filter((i) => !deleting.has(i.id));
const matches = (i) => {
  const text = [i.name, i.brand, i.team, i.colour, i.size, i.type, i.category].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
};

function replace(item) {
  items = items.map((i) => (i.id === item.id ? item : i));
  if (current?.id === item.id) current = item;
}

/* ---------- Wardrobe ---------- */

function render() {
  const all = visible();
  const groups = [["all", "All", all]];
  const check = all.filter(needsCheck);
  if (check.length) groups.push(["check", "To check", check]);
  for (const c of CATEGORIES) {
    const list = all.filter((i) => i.is_read && i.category === c);
    if (list.length) groups.push([c, label(c), list]);
  }
  if (!groups.some(([key]) => key === filter)) { filter = "all"; choosing = null; }

  const focused = document.activeElement?.dataset?.key; // redrawing must not lose the keyboard user's place
  $("filters").replaceChildren(...groups.map(([key, text, list]) => {
    const button = el("button", { type: "button", textContent: `${text} (${list.length})`, onclick: () => { filter = key; choosing = null; render(); } });
    button.dataset.key = `filter-${key}`;
    button.setAttribute("aria-pressed", String(key === filter));
    return button;
  }));
  fadeFilters();

  $("search").hidden = all.length < SEARCH_FROM;
  if ($("search").hidden) query = "";
  const shown = groups.find(([key]) => key === filter)[2].filter(matches);
  $("grid").replaceChildren(...shown.map(tile));
  if (focused) document.querySelector(`[data-key="${focused}"]`)?.focus({ preventScroll: true });

  renderBulk(shown);
  $("empty").hidden = shown.length > 0;
  $("empty").textContent = query ? `Nothing matches “${query}”.` : "Your wardrobe is empty. Add photos of your clothes to start it.";
}

function tile(item) {
  const flagged = needsCheck(item);
  const button = el("button", {
    type: "button", className: working(item) ? "pending" : "", title: item.name,
    disabled: !item.is_read || (choosing !== null && working(item)),
    ariaLabel: [item.name, item.size && `size ${item.size}`, working(item) ? "being prepared" : flagged && "needs checking"].filter(Boolean).join(", "),
    onclick: () => {
      if (!choosing) return openItem(item.id);
      if (!choosing.delete(item.id)) choosing.add(item.id);
      render();
    },
  }, el("img", { src: item.clean_url ?? item.original_url, alt: "", loading: "lazy" }),
  ...(flagged ? [el("span", { className: "badge", textContent: "Check" })] : []));
  button.dataset.key = item.id;
  if (choosing) button.setAttribute("aria-pressed", String(choosing.has(item.id)));
  return el("li", {}, button);
}

function fadeFilters() {
  const bar = $("filters");
  bar.classList.toggle("more", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 8);
}
$("filters").onscroll = fadeFilters;
addEventListener("resize", fadeFilters);
$("search").oninput = () => { query = $("search").value.trim(); render(); };

/* ---------- Sizes ---------- */

const LETTERS = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
const range = (from, to, step, prefix) => Array.from({ length: (to - from) / step + 1 }, (_, i) => `${prefix}${from + i * step}`);
const WAISTS = [...range(26, 34, 1, "W"), ...range(36, 44, 2, "W")];
const LEGS = range(28, 36, 2, "L");

/** The rows of size buttons for a type. Waist and leg are chosen separately and joined. */
function sizeRows(type) {
  const category = categoryOf(type);
  if (category === "shoes") return [["Size", range(3, 13, 0.5, "UK ")]];
  if (category === "trousers" && !["joggers", "leggings"].includes(type)) return [["Waist", WAISTS], ["Leg", LEGS]];
  if (["dresses", "skirts"].includes(category)) return [["Size", [...range(6, 20, 2, "UK "), ...LETTERS]]];
  if (category === "accessories") return [["Size", ["One size", ...LETTERS]]];
  return [["Size", LETTERS]];
}

/** What was last picked for this kind of thing, else the size most of them already have. */
function usualSize(category) {
  const last = memory.get(`size:${category}`);
  if (last) return last;
  const counts = new Map();
  for (const i of visible()) if (i.category === category && i.size) counts.set(i.size, (counts.get(i.size) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

function sizeButtons(type, size, pick) {
  const usual = usualSize(categoryOf(type));
  const parts = size.split(" ");
  return sizeRows(type).map(([title, values], row, rows) => {
    const joined = rows.length > 1;
    const list = row === 0 && usual ? [usual, ...values.filter((v) => v !== usual)] : values;
    const buttons = list.map((value) => {
      const button = el("button", { type: "button", textContent: value, onclick: () => {
        if (!joined || value.includes(" ")) return pick(value);
        const other = parts.find((p) => p.startsWith(row === 0 ? "L" : "W") && /\d/.test(p));
        pick((row === 0 ? [value, other] : [other, value]).filter(Boolean).join(" "));
      } });
      button.setAttribute("aria-pressed", String(value === size || (joined && parts.includes(value))));
      return button;
    });
    const group = el("div", { className: "sizes" }, ...buttons);
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", title);
    return el("div", {}, el("p", { className: "quiet", textContent: title }), group);
  });
}

/** Saves one size on one or more items straight away, and offers to undo it. */
async function setSizes(list, size) {
  const old = list.map((i) => [i.id, i.size]);
  const apply = async (pairs) => {
    const results = await Promise.allSettled(pairs.map(([id, value]) => api(`/api/items/${id}`, sendJson("PATCH", { size: value }))));
    results.forEach((r) => { if (r.status === "fulfilled") replace(r.value); });
    render();
    if (current) renderItem();
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length) throw new Error(pairs.length > 1 ? `${failed.length} of ${pairs.length} sizes were not saved. ${failed[0].reason.message}` : failed[0].reason.message);
  };
  const category = list[0].category;
  const usual = memory.get(`size:${category}`);
  try {
    memory.set(`size:${category}`, size);
    await apply(old.map(([id]) => [id, size]));
    toast(list.length > 1 ? `${size} added to ${list.length} items` : `Size ${size} saved`, () => {
      memory.set(`size:${category}`, usual ?? "");
      apply(old).catch((error) => toast(error.message));
    });
  } catch (error) {
    toast(error.message);
  }
}

/** Inside a category, offers to fill in several missing sizes at once. */
function renderBulk(shown) {
  const missing = CATEGORIES.includes(filter) ? shown.filter(wantsSize) : [];
  $("bulk").hidden = !choosing && !missing.length;
  $("bulk").classList.toggle("choosing", choosing !== null);
  if (!choosing) {
    $("bulk").replaceChildren(el("button", { type: "button", textContent: `Add missing sizes (${missing.length})`, onclick: () => {
      choosing = new Set(missing.map((i) => i.id));
      render();
    } }));
    return;
  }
  const picked = items.filter((i) => choosing.has(i.id));
  const pick = async (size) => {
    // Waist and leg take two taps, so stay until both are there.
    const more = /^W\d+$|^L\d+$/.test(size);
    if (!more) choosing = null;
    await setSizes(picked, size);
  };
  $("bulk").replaceChildren(
    el("p", { textContent: picked.length ? `Pick a size for ${picked.length} ${picked.length === 1 ? "item" : "items"}. Tap a picture to leave it out.` : "Tap the items that share a size." }),
    ...(picked.length ? sizeButtons(picked[0].type, picked.every((i) => i.size === picked[0].size) ? picked[0].size : "", pick) : []),
    el("button", { type: "button", textContent: "Done", onclick: () => { choosing = null; render(); } }));
}

/* ---------- One item ---------- */

function renderItem() {
  const i = current;
  const busyNow = working(i);
  const flagged = needsCheck(i);
  const comparing = flagged && i.clean_url && i.image_kind === "pressed";
  const photo = showPhoto || !i.clean_url;
  $("item-name").textContent = i.name;
  $("facts").textContent = busyNow ? "Making the image. You can close this and carry on."
    : [i.size && `Size ${i.size}`, hasFit(i.category) && i.fit && `${label(i.fit)} fit`, label(i.colour), label(i.material), i.brand,
      i.pattern.toLowerCase() !== "solid" && label(i.pattern)].filter(Boolean).join(" · ");

  $("picture").hidden = comparing;
  $("picture").disabled = !i.clean_url;
  $("preview").src = photo ? i.original_url : i.clean_url;
  $("preview").alt = `${i.name}, ${photo ? "your photo" : "wardrobe image"}`;
  $("picture-hint").textContent = !i.clean_url ? "" : photo ? "Your photo. Tap to go back" : "Tap for your photo";
  $("compare").hidden = !comparing;
  if (comparing) { $("compare-photo").src = i.original_url; $("compare-image").src = i.clean_url; }

  $("question").hidden = !flagged;
  if (flagged) {
    $("question-text").textContent = comparing ? "Does this match your item?"
      : i.status === "draft" ? "This item could not be identified. Tap Edit to say what it is."
      : i.image_note || "An image could not be made.";
    $("accept").textContent = comparing ? "Yes" : "Keep it";
    $("accept").hidden = i.image_kind === "failed";
    $("use-photo").hidden = i.image_kind === "cutout";
    $("question-delete").hidden = i.image_kind !== "failed";
    $("why").hidden = !comparing || !i.image_note;
    $("why").querySelector("p").textContent = i.image_note;
  }

  const askSize = !flagged && (sizing || wantsSize(i));
  $("sizes").hidden = !askSize;
  if (askSize) $("sizes").replaceChildren(...sizeButtons(i.type, i.size, (size) => {
    sizing = /^W\d+$|^L\d+$/.test(size); // stay open for the other half
    setSizes([current], size);
  }));
  $("size").hidden = askSize || flagged || busyNow;
  $("size").textContent = i.size ? "Change size" : "Add size";
  $("edit").disabled = !i.is_read;
  $("change").hidden = busyNow || flagged;
  if (busyNow || flagged) toggleImageActions(false);
  $("real").hidden = i.image_kind === "cutout";
  $("restore").hidden = !i.can_restore;
}

function toggleImageActions(open) {
  $("image-actions").hidden = !open;
  $("change").setAttribute("aria-expanded", String(open));
}

function openItem(id) {
  current = items.find((i) => i.id === id);
  showPhoto = sizing = false;
  $("item-error").textContent = "";
  toggleImageActions(false);
  showForm(false);
  renderItem();
  $("item").showModal();
  $("item").scrollTop = 0;
  $("item-name").focus();
  // Lets the phone's back button close the item instead of leaving the app.
  history.pushState({ item: true }, "");
}

const formValues = () => {
  const f = $("form").elements;
  const category = categoryOf(f.type.value);
  const values = Object.fromEntries(FIELDS.map((name) => [name, f[name].value.trim()]));
  if (!hasFit(category)) values.fit = "";
  if (!hasTeam(category)) values.team = "";
  return values;
};
const changed = () => !$("form").hidden && JSON.stringify(formValues()) !== before;

function showFields() {
  const category = categoryOf($("form").elements.type.value);
  $("form").elements.fit.parentElement.hidden = !hasFit(category);
  $("form").elements.team.parentElement.hidden = !hasTeam(category);
}

function showForm(open) {
  $("view").hidden = open;
  $("form").hidden = !open;
  $("item").setAttribute("aria-labelledby", open ? "form-title" : "item-name");
  askToLeave(null);
  if (!open) return;
  $("form-error").textContent = "";
  for (const f of FIELDS) $("form").elements[f].value = current[f];
  showFields();
  before = JSON.stringify(formValues());
  $("item").scrollTop = 0;
  $("form-title").focus();
}

let leaveTo = null;
/** Shows "Save your changes?" and remembers where the person was heading. */
function askToLeave(next) {
  leaveTo = next;
  $("leaving").hidden = !next;
  $("form-actions").hidden = Boolean(next);
  if (next) $("leave-save").focus();
}
const backToView = () => { showForm(false); renderItem(); $("item-name").focus(); };
const closeItem = () => { showForm(false); $("item").close(); };
/** Every way out of the form goes through here, so typed changes are never lost silently. */
const leave = (next) => (changed() ? askToLeave(next) : next());

$("close").onclick = closeItem;
$("cancel").onclick = () => leave(backToView);
$("leave-stay").onclick = () => { askToLeave(null); $("form-title").focus(); };
$("leave-discard").onclick = () => leaveTo();
$("leave-save").onclick = () => save(leaveTo);
$("item").addEventListener("cancel", (event) => { event.preventDefault(); leave($("form").hidden ? closeItem : backToView); });
$("item").onkeydown = (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  leave($("form").hidden ? closeItem : backToView);
};
$("item").onclose = () => {
  // Some browsers close a dialog on a second Escape or back gesture whatever the page says.
  if (changed()) { $("item").showModal(); askToLeave(closeItem); return; }
  const id = current?.id;
  current = null;
  document.body.append($("toast"));
  if (history.state?.item) history.back();
  document.querySelector(`#grid [data-key="${id}"]`)?.focus({ preventScroll: true });
};
addEventListener("popstate", () => {
  if (!$("item").open) return;
  if (!changed()) return closeItem();
  history.pushState({ item: true }, "");
  askToLeave(closeItem);
});
addEventListener("beforeunload", (event) => { if (changed() || uploading) event.preventDefault(); });

/** Runs an action with the dialog's buttons off, showing any error in place. */
async function busy(place, work) {
  const buttons = [...$("item").querySelectorAll("button")].filter((b) => !b.disabled && b.id !== "close");
  buttons.forEach((b) => { b.disabled = true; });
  place.textContent = "";
  try {
    await work();
  } catch (error) {
    place.textContent = error.message;
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
    if (current) renderItem();
  }
}

function save(next) {
  if (!$("form").reportValidity()) return askToLeave(null);
  busy($("form-error"), async () => {
    const item = await api(`/api/items/${current.id}`, sendJson("PATCH", { ...formValues(), ...(current.status === "draft" && { checked: true }) }));
    before = JSON.stringify(formValues());
    replace(item);
    render();
    next();
  });
}
$("form").onsubmit = (event) => { event.preventDefault(); save(backToView); };
$("form").elements.type.onchange = showFields;
$("edit").onclick = () => showForm(true);
$("size").onclick = () => { sizing = true; renderItem(); $("sizes").querySelector("button").focus(); };
$("picture").onclick = () => { showPhoto = !showPhoto; renderItem(); };
$("change").onclick = () => toggleImageActions($("image-actions").hidden);
$("accept").onclick = () => busy($("item-error"), async () => {
  replace(await api(`/api/items/${current.id}`, sendJson("PATCH", { checked: true })));
  render();
  $("item-name").focus();
});

const changeImage = (options) => busy($("item-error"), async () => {
  replace(await api(`/api/items/${current.id}/image`, sendJson("POST", options)));
  showPhoto = false;
  toggleImageActions(false);
  render();
  follow();
  $("item-name").focus();
});
$("redo").onclick = $("retry").onclick = () => changeImage({});
$("real").onclick = $("use-photo").onclick = () => changeImage({ real: true });
$("restore").onclick = () => changeImage({ previous: true });

/* ---------- Deleting, with time to change your mind ---------- */

async function reallyDelete(id) {
  clearTimeout(deleting.get(id));
  try {
    // keepalive lets this finish if the page is being closed.
    await api(`/api/items/${id}`, { method: "DELETE", keepalive: true });
    items = items.filter((i) => i.id !== id);
  } catch (error) {
    toast(`Not deleted. ${error.message}`);
  }
  deleting.delete(id);
  render();
}
$("delete").onclick = $("question-delete").onclick = () => {
  const { id, name } = current;
  deleting.set(id, setTimeout(() => reallyDelete(id), UNDO_MS));
  closeItem();
  render();
  toast(`${name} deleted`, () => { clearTimeout(deleting.get(id)); deleting.delete(id); render(); });
};
addEventListener("pagehide", () => { for (const id of [...deleting.keys()]) reallyDelete(id); });

/* ---------- Progress ---------- */

/** One line for uploading and preparing. Only the start and end are read aloud. */
function renderStatus() {
  const now = items.filter(working);
  now.forEach((i) => run.add(i.id));
  let text = "";
  if (uploading) text = `Uploading ${Math.min(uploading.done + 1, uploading.total)} of ${uploading.total}. Keep this page open.`;
  else if (now.length) text = `Preparing ${run.size - now.length + 1} of ${run.size}. You can close this page.`;
  else if (run.size) {
    $("announce").textContent = "Your new images are ready.";
    run.clear();
  }
  if (text && $("status").hidden) $("announce").textContent = text;
  $("status").textContent = text;
  $("status").hidden = !text;
}

/** The work happens on the server; this only follows it while the page is open. */
function follow() {
  clearTimeout(polling);
  renderStatus();
  if (items.some(working)) polling = setTimeout(refresh, 4000);
}

async function refresh() {
  try {
    const latest = await api("/api/items");
    if (JSON.stringify(latest) !== JSON.stringify(items)) {
      const was = JSON.stringify(current);
      items = latest;
      if (current) current = items.find((i) => i.id === current.id) ?? current;
      render();
      if (current && JSON.stringify(current) !== was) renderItem();
    }
  } catch (error) {
    if (error instanceof SignedOut) return;
    // Offline for a moment: try again next time.
  }
  follow();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

/* ---------- Adding photos ---------- */

function showTips(open) {
  $("tips").hidden = !open;
  $("tips-toggle").textContent = open ? "Hide tips" : "Show tips";
}
$("tips-toggle").onclick = () => {
  const open = $("tips").hidden;
  memory.set("tips", open ? "" : "hidden");
  showTips(open);
};
$("add").onclick = () => { showTips(memory.get("tips") !== "hidden"); $("adding").showModal(); $("adding-title").focus(); };
$("adding-close").onclick = () => $("adding").close();

/** Phone photos are large and may be HEIC; the browser converts them to a sensible JPEG. */
async function toJpeg(file) {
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

async function upload(photos) {
  $("add").disabled = true;
  uploading = { done: 0, total: photos.length };
  for (const photo of photos) {
    renderStatus();
    try {
      const body = await toJpeg(photo.file);
      items.unshift(await api(`/api/items?batch=${photo.batch}&position=${photo.position}`, { method: "POST", headers: { "content-type": "image/jpeg" }, body }));
      render();
    } catch (error) {
      failedUploads.push({ ...photo, reason: error.message });
    }
    uploading.done++;
  }
  uploading = null;
  $("add").disabled = false;
  renderFailed();
  follow();
}

function renderFailed() {
  $("failed").hidden = !failedUploads.length;
  const n = failedUploads.length;
  const retry = () => { const again = failedUploads; failedUploads = []; renderFailed(); upload(again); };
  $("failed").replaceChildren(
    el("p", { textContent: `${n} ${n === 1 ? "photo was" : "photos were"} not added. ${[...new Set(failedUploads.map((f) => f.reason))].join(" ")}` }),
    el("div", { className: "row" },
      el("button", { type: "button", className: "primary", textContent: "Try again", onclick: retry }),
      el("button", { type: "button", textContent: "Dismiss", onclick: () => { failedUploads = []; renderFailed(); } })));
  if (n) $("announce").textContent = $("failed").querySelector("p").textContent;
}

const cameraBatch = crypto.randomUUID();
let cameraCount = 0;
$("file").onchange = $("camera").onchange = ({ target }) => {
  // Oldest first, so a label photo follows the item it belongs to.
  const files = [...target.files].sort((a, b) => a.lastModified - b.lastModified);
  target.value = "";
  $("adding").close();
  // The camera gives one photo at a time, so its photos share a batch to keep each label with its item.
  const batch = target === $("camera") ? cameraBatch : crypto.randomUUID();
  if (files.length) upload(files.map((file, i) => ({ file, batch, position: target === $("camera") ? cameraCount++ : i })));
};

/* ---------- Start ---------- */

$("form").elements.fit.append(...FITS.map((f) => el("option", { value: f, textContent: label(f) || "Not set" })));
$("form").elements.type.append(...CATEGORIES.map((c) => {
  const group = el("optgroup", { label: label(c) });
  group.append(...TYPES[c].map((t) => el("option", { value: t, textContent: label(t) })));
  return group;
}));

async function start() {
  $("problem").hidden = true;
  try {
    items = await api("/api/items");
    render();
    follow();
  } catch (error) {
    if (!(error instanceof SignedOut)) showProblem(error.message, "Try again", start);
  }
}
if (history.state?.item) history.replaceState(null, "");
start();
