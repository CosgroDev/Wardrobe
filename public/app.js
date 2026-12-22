const CATEGORIES = ["shirts", "t-shirts", "knitwear", "outerwear", "trousers", "shorts", "dresses", "skirts", "shoes", "accessories", "other"];
const FIELDS = ["name", "category", "colour", "pattern", "material", "brand", "size", "description"];
const $ = (id) => document.getElementById(id);
const label = (c) => (c === "t-shirts" ? "T-shirts" : c[0].toUpperCase() + c.slice(1));

let items = [];
let filter = "all";
let current = null;
let showOriginal = false;

async function api(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("Could not reach the wardrobe. Check your connection, or reload to sign in again.");
  }
  if (response.status === 204) return null;
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? "Something went wrong. Please try again.");
  return body;
}

const sendJson = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function notify(text) {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function render() {
  const drafts = items.filter((i) => i.status === "draft");
  const saved = items.filter((i) => i.status === "saved");
  const groups = [["all", "All", saved]];
  if (drafts.length) groups.push(["drafts", "To review", drafts]);
  for (const c of CATEGORIES) {
    const list = saved.filter((i) => i.category === c);
    if (list.length) groups.push([c, label(c), list]);
  }
  if (!groups.some(([key]) => key === filter)) filter = "all";

  $("filters").replaceChildren(...groups.map(([key, text, list]) => {
    const button = el("button", { type: "button", textContent: `${text} (${list.length})`, onclick: () => { filter = key; render(); } });
    button.setAttribute("aria-pressed", String(key === filter));
    return button;
  }));

  const shown = groups.find(([key]) => key === filter)[2];
  $("grid").replaceChildren(...shown.map((item) =>
    el("li", {}, el("button", { type: "button", onclick: () => open(item) },
      el("img", { src: item.clean_url ?? item.original_url, alt: "", loading: "lazy" }),
      el("span", { className: "name", textContent: item.name }),
      el("span", { className: "meta", textContent: [label(item.category), item.colour].filter(Boolean).join(" · ") }),
    ))));
  $("empty").hidden = shown.length > 0;
  $("empty").textContent = drafts.length
    ? "Nothing saved yet. Check the items under “To review” and add them to your wardrobe."
    : "Your wardrobe is empty. Add a photo of a piece of clothing to start.";
}

function showImage() {
  const original = showOriginal || !current.clean_url;
  $("preview").src = original ? current.original_url : current.clean_url;
  $("preview").alt = `${current.name}, ${original ? "original photo" : "pressed image"}`;
  $("toggle").textContent = original ? "Show pressed" : "Show original";
  $("toggle").disabled = !current.clean_url;
}

function open(item) {
  current = item;
  showOriginal = false;
  const draft = item.status === "draft";
  $("editor-title").textContent = draft ? "Check the details" : "Edit item";
  $("save").textContent = draft ? "Add to wardrobe" : "Save changes";
  $("error").textContent = item.clean_url ? "" : "The AI could not make a pressed image. Try “Redo image”, or keep the original photo.";
  for (const f of FIELDS) $("form").elements[f].value = item[f];
  showImage();
  if (!$("editor").open) $("editor").showModal();
}

const formValues = () => Object.fromEntries(FIELDS.map((f) => [f, $("form").elements[f].value]));
const replace = (item) => { items = items.map((i) => (i.id === item.id ? item : i)); };

async function busy(button, text, work) {
  const buttons = [...$("form").querySelectorAll("button")];
  const before = button.textContent;
  const disabled = buttons.map((b) => b.disabled);
  buttons.forEach((b) => { b.disabled = true; });
  button.textContent = text;
  $("error").textContent = "";
  try {
    await work();
  } catch (error) {
    $("error").textContent = error.message;
  } finally {
    buttons.forEach((b, i) => { b.disabled = disabled[i]; });
    button.textContent = before;
    if (current) showImage();
  }
}

/** Phone photos are large and may be HEIC; the browser converts them to a sensible JPEG. */
async function toJpeg(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser could not open that photo. Try a JPEG or PNG.");
  }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That photo could not be converted."))), "image/jpeg", 0.9));
}

$("file").onchange = async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  target.disabled = true;
  target.parentElement.classList.add("busy");
  notify("Describing and pressing your item. This usually takes about 10 seconds…");
  try {
    const item = await api("/api/items", { method: "POST", headers: { "content-type": "image/jpeg" }, body: await toJpeg(file) });
    items.unshift(item);
    notify("");
    render();
    open(item);
  } catch (error) {
    notify(error.message);
  } finally {
    target.value = "";
    target.disabled = false;
    target.parentElement.classList.remove("busy");
  }
};

$("form").onsubmit = (event) => {
  event.preventDefault();
  busy($("save"), "Saving…", async () => {
    const item = await api(`/api/items/${current.id}`, sendJson("PATCH", formValues()));
    replace(item);
    filter = item.category;
    render();
    $("editor").close();
  });
};

$("regenerate").onclick = () => busy($("regenerate"), "Working…", async () => {
  const item = await api(`/api/items/${current.id}/regenerate`, sendJson("POST", formValues()));
  replace(item);
  current = item;
  showOriginal = false;
  render();
});

$("delete").onclick = () => {
  if (!confirm(`Delete “${current.name}” and its photos?`)) return;
  busy($("delete"), "Deleting…", async () => {
    await api(`/api/items/${current.id}`, { method: "DELETE" });
    items = items.filter((i) => i.id !== current.id);
    render();
    $("editor").close();
  });
};

$("toggle").onclick = () => { showOriginal = !showOriginal; showImage(); };
$("close").onclick = () => $("editor").close();
$("editor").addEventListener("cancel", (e) => { if ($("save").disabled) e.preventDefault(); });
$("editor").onclose = () => { current = null; };

$("form").elements.category.append(...CATEGORIES.map((c) => el("option", { value: c, textContent: label(c) })));
try {
  items = await api("/api/items");
  render();
} catch (error) {
  notify(error.message);
}
