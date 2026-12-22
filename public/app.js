const CATEGORIES = ["shirts", "t-shirts", "knitwear", "outerwear", "trousers", "shorts", "dresses", "skirts", "shoes", "accessories", "other"];
const FITS = ["", "skinny", "slim", "regular", "relaxed", "oversized"];
const FIELDS = ["name", "category", "size", "fit", "colour", "material", "brand", "pattern", "description"];
const $ = (id) => document.getElementById(id);
const label = (c) => c && (c === "t-shirts" ? "T-shirts" : c[0].toUpperCase() + c.slice(1));

let items = [];
let filter = "all";
let current = null;
let showOriginal = false;
const pressing = new Set();
const queue = [];
let workers = 0;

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

const needsCheck = (i) => i.status === "draft" || i.image_note !== "" || i.image_kind === "failed";

function render() {
  const groups = [["all", "All", items]];
  const check = items.filter(needsCheck);
  if (check.length) groups.push(["check", "To check", check]);
  for (const c of CATEGORIES) {
    const list = items.filter((i) => i.category === c);
    if (list.length) groups.push([c, label(c), list]);
  }
  if (!groups.some(([key]) => key === filter)) filter = "all";

  $("filters").replaceChildren(...groups.map(([key, text, list]) => {
    const button = el("button", { type: "button", textContent: `${text} (${list.length})`, onclick: () => { filter = key; render(); } });
    button.setAttribute("aria-pressed", String(key === filter));
    return button;
  }));

  const shown = groups.find(([key]) => key === filter)[2];
  $("grid").replaceChildren(...shown.map((item) => {
    const working = pressing.has(item.id);
    const badge = working ? "Pressing…" : needsCheck(item) ? "Check" : "";
    return el("li", {}, el("button", { type: "button", className: working ? "pending" : "", title: item.name, onclick: () => open(item.id) },
      el("img", { src: item.clean_url ?? item.original_url, alt: "", loading: "lazy" }),
      ...(badge ? [el("span", { className: "badge", textContent: badge })] : []),
      el("span", { className: "name", textContent: item.name }),
      el("span", { className: "meta", textContent: [item.size, label(item.fit)].filter(Boolean).join(" · ") || label(item.category) }),
    ));
  }));
  $("empty").hidden = shown.length > 0;
  $("empty").textContent = "Your wardrobe is empty. Add photos of your clothes, one item per photo. To record sizes, photograph each label straight after its item.";
}

function showImage() {
  const original = showOriginal || !current.clean_url;
  const working = pressing.has(current.id);
  $("preview").src = original ? current.original_url : current.clean_url;
  $("preview").alt = `${current.name}, ${original ? "original photo" : "wardrobe image"}`;
  $("toggle").textContent = original ? "Show wardrobe image" : "Show original";
  $("toggle").disabled = !current.clean_url;
  $("redo").disabled = $("real").disabled = working;
  $("note").textContent = working ? "Making the wardrobe image…"
    : current.image_note ? `This image may not match your photo: ${current.image_note}`
    : current.image_kind === "failed" ? "An image could not be made, so your original photo is shown."
    : current.image_kind === "cutout" ? "This is your real photo with the background removed."
    : "";
}

function open(id) {
  current = items.find((i) => i.id === id);
  showOriginal = false;
  $("editor-title").textContent = needsCheck(current) ? "Check this item" : "Edit item";
  $("save").textContent = needsCheck(current) ? "Looks right" : "Save changes";
  $("error").textContent = "";
  for (const f of FIELDS) $("form").elements[f].value = current[f];
  showImage();
  if (!$("editor").open) $("editor").showModal();
}

const formValues = () => Object.fromEntries(FIELDS.map((f) => [f, $("form").elements[f].value]));
function replace(item) {
  items = items.map((i) => (i.id === item.id ? item : i));
  if (current?.id === item.id) current = item;
}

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
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That photo could not be converted."))), "image/jpeg", 0.9));
}

/** Makes images in the background, four items at a time. */
function makeLater(id) {
  if (pressing.has(id)) return;
  pressing.add(id);
  queue.push(id);
  if (workers < 4) work();
}

async function work() {
  workers++;
  while (queue.length) {
    const id = queue.shift();
    try {
      if (items.some((i) => i.id === id)) replace(await api(`/api/items/${id}/image`, sendJson("POST", {})));
    } catch (error) {
      notify(`${items.find((i) => i.id === id)?.name ?? "An item"}: ${error.message}`);
    }
    pressing.delete(id);
    render();
    if (current?.id === id) showImage();
  }
  workers--;
}

$("file").onchange = async ({ target }) => {
  // Oldest first, so a label photo follows the item it belongs to.
  const files = [...target.files].sort((a, b) => a.lastModified - b.lastModified);
  if (!files.length) return;
  target.disabled = true;
  target.parentElement.classList.add("busy");
  const problems = [];
  let previous = "";
  for (const [n, file] of files.entries()) {
    notify(`Reading photo ${n + 1} of ${files.length}…`);
    try {
      const body = await toJpeg(file);
      const item = await api(`/api/items?after=${previous}`, { method: "POST", headers: { "content-type": "image/jpeg" }, body });
      if (items.some((i) => i.id === item.id)) {
        replace(item);
      } else {
        items.unshift(item);
        previous = item.id;
        makeLater(item.id);
      }
      render();
    } catch (error) {
      previous = "";
      problems.push(`${file.name}: ${error.message}`);
    }
  }
  notify(problems.join(". "));
  target.value = "";
  target.disabled = false;
  target.parentElement.classList.remove("busy");
};

$("form").onsubmit = (event) => {
  event.preventDefault();
  busy($("save"), "Saving…", async () => {
    const item = await api(`/api/items/${current.id}`, sendJson("PATCH", formValues()));
    replace(item);
    render();
    $("editor").close();
  });
};

const remake = (button, real) => busy(button, "Working…", async () => {
  replace(await api(`/api/items/${current.id}/image`, sendJson("POST", { ...formValues(), real })));
  showOriginal = false;
  render();
});
$("redo").onclick = () => remake($("redo"), false);
$("real").onclick = () => remake($("real"), true);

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

$("form").elements.fit.append(...FITS.map((f) => el("option", { value: f, textContent: label(f) || "Not set" })));
$("form").elements.category.append(...CATEGORIES.map((c) => el("option", { value: c, textContent: label(c) })));
try {
  items = await api("/api/items");
  // Picks up anything left unfinished if the page was closed part-way.
  items.filter((i) => i.image_kind === "pending").forEach((i) => makeLater(i.id));
  render();
} catch (error) {
  notify(error.message);
}
