import { $, api, el, sendJson, toJpeg, toast } from "/shared.js";
import { GROUPS, LABELS, MEASURES } from "/types.js";

export const fits = { too_small: "Too small", slightly_small: "A little snug", good: "Fits well", slightly_large: "A little roomy", too_large: "Too big" };
const PREFS = { regular: "The same fit", slim: "Slimmer", oversized: "Looser" };
const BASES = { round: "All round", flat: "Laid flat", linear: "Length", body: "Body size" };
const MAX_IMAGES = 4;

let data = { checks: [], yardsticks: [] };
let openId = null; // the check being looked at
let editing = false; // changing numbers that were already confirmed
let headings = false;
let app = {};
let polling = 0;
let changes = 0; // counts changes made here, so an older refresh never overwrites a newer change

export const fitGroup = (type) => GROUPS[type] ?? null;
const button = (text, onclick, props = {}) => el("button", { type: "button", textContent: text, onclick, ...props });
const cost = (text, amount) => { const b = button(text); b.append(" ", el("small", { textContent: amount })); return b; };
const quiet = (text) => el("p", { className: "quiet", textContent: text });
const number = (text) => { const n = Number(text.trim().replace(",", ".")); return text.trim() && Number.isFinite(n) ? n : null; };

/* ---------- Saving what is typed as it is typed ---------- */

let pending = null; // { timer, save }
function saveSoon(save) {
  clearTimeout(pending?.timer);
  pending = { save, timer: setTimeout(flushFit, 700) };
}
/** Saves anything still waiting. Called on every way out, so nothing typed is lost. */
export function flushFit() {
  if (!pending) return Promise.resolve();
  const { timer, save } = pending;
  clearTimeout(timer);
  pending = null;
  return save().catch((error) => toast(`Not saved. ${error.message}`));
}
addEventListener("pagehide", flushFit);
const sendAnyway = (method, body) => ({ ...sendJson(method, body), keepalive: true }); // finishes even if the page closes

/* ---------- On an item: how it fits, and its measurements ---------- */

export const itemFit = {
  askAbout: (item) => !item.fits && item.is_read && item.image_kind !== "pending" && data.checks.some((c) => c.item_id === item.id),
};

let drawn = "";
/** Draws the fit panel. Skips redrawing for the same state, so a refresh never interrupts typing. */
export function renderFit(item, force = false) {
  const own = data.yardsticks.find((y) => y.item_id === item.id);
  const state = [item.id, item.fits, item.type].join();
  if (!force && state === drawn) return;
  drawn = state;
  const answers = Object.entries(fits).map(([value, text]) => {
    const b = button(text, async () => {
      await flushFit();
      try {
        app.itemChanged(await api(`/api/items/${item.id}`, sendJson("PATCH", { fits: item.fits === value ? "" : value })));
        $("fit-panel").scrollIntoView({ block: "nearest" });
      } catch (error) { toast(error.message); }
    });
    b.setAttribute("aria-pressed", String(item.fits === value));
    return b;
  });
  const row = el("div", { className: "sizes" }, ...answers);
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "How does it fit?");
  const parts = [quiet("How does it fit?"), row];

  if (item.fits === "good") {
    const group = fitGroup(item.type);
    const inputs = MEASURES[group].map((key) => {
      const input = el("input", { name: key, inputMode: "decimal", autocomplete: "off", maxLength: 6, value: own?.measures[key] ?? "" });
      return el("label", { textContent: LABELS[key] }, input);
    });
    const fields = el("div", { className: "measures" }, ...inputs);
    fields.oninput = () => saveSoon(async () => {
      const measures = Object.fromEntries([...fields.querySelectorAll("input")].map((i) => [i.name, number(i.value)]).filter(([, v]) => v !== null));
      data = await api("/api/yardsticks", sendAnyway("PUT", { item_id: item.id, measures }));
      const saved = data.yardsticks.find((y) => y.item_id === item.id)?.measures ?? {};
      const halved = Object.keys(measures).filter((key) => saved[key] !== undefined && Math.abs(saved[key] - measures[key]) > 1);
      if (halved.length) {
        for (const key of halved) if (document.activeElement?.name !== key) fields.querySelector(`[name=${key}]`).value = saved[key];
        toast(`${halved.map((k) => LABELS[k]).join(" and ")} looked like all the way round, so half was saved.`);
      } else toast("Measurements saved");
    });
    parts.push(quiet("Add what you can and it becomes a guide when you buy. Lay it flat and measure straight across, in cm."), fields);
    // Measurements brought over from the old Fit check have no picture until they are matched to one.
    const loose = own ? [] : data.yardsticks.filter((y) => !y.item_id && fitGroup(y.type) === group);
    if (loose.length) parts.push(quiet("Already measured this one?"), el("div", { className: "row" }, ...loose.map((y) => button(`Use “${y.name}”`, async () => {
      try {
        data = await api("/api/yardsticks", sendJson("PUT", { id: y.id, item_id: item.id }));
        renderFit(item, true);
        toast("Measurements added");
      } catch (error) { toast(error.message); }
    }))));
  }
  $("fit-panel").replaceChildren(...parts);
}

/* ---------- Will it fit? ---------- */

const current = () => data.checks.find((c) => c.id === openId);
const badge = (c) => c.state === "reading" ? "" : c.state === "failed" ? "Not read" : c.status === "bought" ? `Bought ${c.bought_size}`.trim()
  : c.status === "skipped" ? "Not buying" : !c.verdict ? "Check numbers"
  : !c.verdict.verdict ? "Needs measuring" : { buy: `Buy ${c.verdict.size}`, maybe: `Maybe ${c.verdict.size}`, skip: "Skip" }[c.verdict.verdict];

function renderList() {
  $("fitting-title").textContent = "Will it fit?";
  $("checks").hidden = false;
  $("check").hidden = true;
  $("checks-intro").textContent = data.yardsticks.length
    ? "Add screenshots of the size chart and the item itself. They can be in Chinese."
    : "First, open something in your wardrobe that fits you well. Tap Fit, then “Fits well”, and add its measurements.";
  $("check-list").replaceChildren(...data.checks.map((c) => {
    const text = badge(c);
    return el("li", {}, button("", () => openCheck(c.id), { className: c.state === "reading" ? "pending" : "", title: c.name, ariaLabel: `${c.name || "New check"}, ${text || "being read"}` }));
  }));
  [...$("check-list").querySelectorAll("button")].forEach((b, i) => {
    const c = data.checks[i];
    b.append(el("img", { src: c.picture || c.images[0] || "/icon-180.png", alt: "", loading: "lazy" }), ...(badge(c) ? [el("span", { className: "badge", textContent: badge(c) })] : []));
  });
}

function openCheck(id) {
  openId = id;
  editing = headings = false;
  renderCheck();
  $("fitting").scrollTop = 0;
  $("fitting-title").focus();
}

async function change(body, options = sendJson("PATCH", body)) {
  $("fitting-error").textContent = "";
  try {
    const saved = await api(`/api/checks/${openId}`, options);
    changes++;
    data.checks = data.checks.map((c) => (c.id === saved.id ? saved : c));
    renderCheck();
    return true;
  } catch (error) {
    $("fitting-error").textContent = error.message;
    return false;
  }
}

function renderCheck() {
  const c = current();
  if (!c) { openId = null; return renderList(); }
  $("checks").hidden = true;
  $("check").hidden = false;
  $("fitting-title").textContent = c.name || "New check";
  const back = button("All checks", async () => { await flushFit(); openId = null; renderList(); $("fitting-title").focus(); });
  const remove = button("Delete", async () => {
    if (!remove.dataset.sure) { remove.dataset.sure = "1"; remove.textContent = "Delete for good?"; return; }
    try {
      await api(`/api/checks/${c.id}`, { method: "DELETE" });
      changes++;
      data.checks = data.checks.filter((x) => x.id !== c.id);
      openId = null;
      renderList();
    } catch (error) { $("fitting-error").textContent = error.message; }
  }, { className: "danger" });
  const link = c.url ? [el("a", { href: c.url, target: "_blank", rel: "noopener noreferrer", className: "button", textContent: "Open listing" })] : [];
  const pictures = el("div", { className: "shots" }, ...c.images.map((src, i) =>
    el("a", { href: src, target: "_blank", ariaLabel: `Open picture ${i + 1} full size` }, el("img", { src, alt: `Picture ${i + 1}` }))));
  const again = cost("Read again", "2¢");
  again.onclick = async () => {
    again.disabled = true;
    try {
      const saved = await api(`/api/checks/${c.id}/read`, { method: "POST" });
      changes++;
      data.checks = data.checks.map((x) => (x.id === saved.id ? saved : x));
      renderCheck();
      follow();
    } catch (error) { $("fitting-error").textContent = error.message; again.disabled = false; }
  };

  let parts;
  if (c.state === "reading") parts = [pictures, el("p", { textContent: "Reading the size chart. You can close this." }), el("div", { className: "row" }, back)];
  else if (c.state === "failed") parts = [pictures, el("p", { textContent: c.error }), el("div", { className: "row" }, again, remove, back)];
  // A second reading that failed leaves the first one in place.
  else if (!c.confirmed || editing) parts = numbers(c, pictures, [again, remove, back]);
  else parts = answer(c, pictures, [...link, remove, back]);
  if (c.state === "read" && c.error) parts.unshift(el("p", { className: "error", textContent: `${c.error} Your earlier numbers are still here.` }));
  $("check").replaceChildren(...parts);
}

/** The numbers that were read, beside the screenshot, to be confirmed in one tap or corrected. */
function numbers(c, pictures, more) {
  const { chart } = c;
  const read = () => ({
    ...chart,
    columns: chart.columns.map((column, i) => ({ ...column, key: table.querySelector(`[name=key${i}]`).value, basis: table.querySelector(`[name=basis${i}]`).value })),
    rows: chart.rows.map((row, r) => ({ ...row, values: row.values.map((_, i) => number(table.querySelector(`[name=v${r}_${i}]`).value)) })),
  });
  const choose = (name, value, options, title) => {
    const s = el("select", { name, ariaLabel: title, hidden: !headings }, ...options.map(([v, text]) => el("option", { value: v, textContent: text })));
    s.value = value;
    return s;
  };
  const keys = [...MEASURES[fitGroup(c.type)].map((k) => [k, LABELS[k]]), ["other", "Ignore"]];
  const table = el("table", {},
    el("thead", {}, el("tr", {}, el("th", { textContent: "Size" }), ...chart.columns.map((column, i) => el("th", { scope: "col" }, column.label,
      choose(`key${i}`, keys.some(([k]) => k === column.key) ? column.key : "other", keys, `What ${column.label} measures`),
      choose(`basis${i}`, column.basis === "unknown" ? "linear" : column.basis, Object.entries(BASES), `How ${column.label} is measured`))))),
    el("tbody", {}, ...chart.rows.map((row, r) => el("tr", {}, el("th", { scope: "row", textContent: row.size }), ...row.values.map((value, i) =>
      el("td", {}, el("input", { name: `v${r}_${i}`, inputMode: "decimal", autocomplete: "off", maxLength: 6, value: value ?? "", ariaLabel: `${row.size}, ${chart.columns[i].label}` })))))));
  table.oninput = () => {
    const id = c.id;
    const typed = read();
    saveSoon(async () => {
      const saved = await api(`/api/checks/${id}`, sendAnyway("PATCH", { chart: typed }));
      changes++;
      data.checks = data.checks.map((x) => (x.id === saved.id ? saved : x)); // not redrawn: the person is typing
    });
  };
  const yes = button("Yes, they match", async () => {
    yes.disabled = true;
    clearTimeout(pending?.timer);
    pending = null;
    if (await change({ chart: read(), confirmed: true })) { editing = false; renderCheck(); $("fitting").scrollTop = 0; $("fitting-title").focus(); }
    else yes.disabled = false;
  }, { className: "primary" });
  const fix = button("Fix headings", () => {
    headings = !headings;
    table.querySelectorAll("select").forEach((s) => { s.hidden = !headings; });
  });
  return [pictures, el("p", { className: "strong", textContent: "Do these numbers match the chart?" }), quiet("In cm. Tap a number to correct it."),
    ...chart.warnings.map((w) => quiet(w)), el("div", { className: "scroll" }, table), el("div", { className: "row" }, yes, fix, ...more)];
}

/** Pictures of what is already owned and much like this. They say it better than words, so there are no names on them. */
function alreadyOwned(c) {
  const owned = c.similar.map((id) => app.find(id)).filter(Boolean);
  if (!owned.length) return [];
  const tiles = owned.slice(0, 3).map((item) => el("li", {}, button("", () => { $("fitting").close(); app.openItem(item.id); }, { title: item.name, ariaLabel: `${item.name}, open` })));
  tiles.forEach((tile, i) => tile.firstChild.append(el("img", { src: owned[i].clean_url ?? owned[i].original_url, alt: "" })));
  return [el("p", { className: "strong", textContent: owned.length > 1 ? `You already own ${owned.length} like this.` : "You already own something like this." }),
    el("ul", { className: "tiles few" }, ...tiles)];
}

/** Puts something bought in the wardrobe: from the shop's picture if there is one, else from a picture the person adds. */
function intoWardrobe(c) {
  const choose = (text, shop, className = "button") => {
    const file = el("input", { type: "file", accept: "image/*", className: "unseen", onchange: async () => {
      const [chosen] = file.files;
      if (!chosen) return;
      $("fitting").close();
      await app.addPhoto(chosen, c.id, shop);
      load().catch(() => {});
    } });
    return el("label", { className, textContent: text }, file);
  };
  const price = quiet("The size is filled in for you. Uses about 5 to 10 US cents.");
  if (!c.picture) return [el("div", { className: "row" }, choose("Add the shop’s picture", true, "button primary"), choose("Add my own photo", false)), price];
  const add = button("Add to your wardrobe", async () => {
    add.disabled = true;
    $("fitting-error").textContent = "";
    try {
      const item = await api(`/api/checks/${c.id}/item`, { method: "POST" });
      changes++;
      c.item_id = item.id;
      app.itemAdded(item);
      $("fitting").close();
      toast("Added to your wardrobe");
    } catch (error) { $("fitting-error").textContent = error.message; add.disabled = false; }
  }, { className: "primary" });
  return [el("img", { className: "sale", src: c.picture, alt: "The shop’s picture" }),
    el("div", { className: "row" }, add, choose("Another shop picture", true), choose("My own photo", false)), price];
}

function answer(c, pictures, more) {
  const v = c.verdict;
  const bought = c.status === "bought";
  const comparison = v.reasons.map((text) => quiet(text));
  const list = data.yardsticks.filter((y) => fitGroup(y.type) === fitGroup(c.type));
  if (!list.length) comparison.push(quiet("Open one in your wardrobe, tap Fit, then “Fits well”, and add its measurements. The answer then appears here, at no cost."));
  else {
    const against = el("select", {}, ...list.map((y) => el("option", { value: y.id, textContent: y.name })));
    against.value = c.yardstick_id ?? list[0].id;
    against.onchange = () => change({ yardstick_id: against.value });
    const pref = el("select", {}, ...Object.entries(PREFS).map(([value, textContent]) => el("option", { value, textContent })));
    pref.value = c.pref;
    pref.onchange = () => change({ pref: pref.value });
    comparison.push(el("div", { className: "fields" }, el("label", { textContent: "Compared with" }, against), el("label", { textContent: "I want" }, pref)));
  }

  const parts = [];
  if (bought) {
    // The decision is made, so what is left to do comes first and the comparison moves under "Details".
    parts.push(el("p", { className: "answer", textContent: `You bought ${c.bought_size ? `size ${c.bought_size}` : "this"}.` }));
    if (c.item_id) parts.push(el("div", { className: "row" }, button("See it in your wardrobe", () => { const id = c.item_id; $("fitting").close(); app.openItem(id); }, { className: "primary" })));
    else {
      parts.push(...intoWardrobe(c));
      more = [button("I didn’t buy it", () => change({ status: "considering", bought_size: "" })), ...more];
    }
  } else {
    const [reasons, choices] = [comparison.slice(0, -1), comparison.slice(-1)];
    const sizes = el("div", { className: "sizes", hidden: true }, ...c.chart.rows.map((row) => {
      const b = button(row.size, () => change({ status: "bought", bought_size: row.size }));
      b.setAttribute("aria-pressed", String(row.size === v.size));
      return b;
    }));
    parts.push(el("p", { className: "answer", textContent: v.headline }), ...reasons, ...alreadyOwned(c), ...choices, el("div", { className: "row" },
      button("I bought it", () => { sizes.hidden = false; sizes.querySelector("button").focus(); }, { className: "primary" }),
      c.status === "skipped" ? button("Thinking about it again", () => change({ status: "considering" })) : button("Not buying", () => change({ status: "skipped" }))), sizes);
  }

  const details = el("details", {}, el("summary", { textContent: "Details" }), ...(bought ? comparison : []), pictures);
  if (v.sizes.length && v.keys.length) {
    const aim = Object.fromEntries(v.sizes.flatMap((s) => s.comparisons.map((x) => [x.key, x.target])));
    details.append(el("div", { className: "scroll" }, el("table", {},
      el("thead", {}, el("tr", {}, el("th", { textContent: "Size" }), ...v.keys.map((k) => el("th", { scope: "col", textContent: `${LABELS[k]} (yours ${aim[k]})` })))),
      el("tbody", {}, ...v.sizes.map((s) => el("tr", { className: s.size === v.size ? "pick" : "" }, el("th", { scope: "row", textContent: s.size }), ...v.keys.map((k) => {
        const x = s.comparisons.find((y) => y.key === k);
        return x ? el("td", { className: x.level === "off" ? "off" : "" }, String(x.chart), el("small", { textContent: x.delta > 0 ? `+${x.delta}` : String(x.delta).replace("-", "−") })) : el("td", { textContent: "–" });
      })))))), quiet("In cm. Chest, waist, hip, thigh and leg opening are all the way round. Sellers’ charts are often 1 to 3 cm out."));
  }
  details.append(...v.warnings.map((w) => quiet(w)), ...c.chart.notes.map((n) => quiet(`Seller: ${n}`)), button("Change the numbers", () => { editing = true; renderCheck(); }));
  parts.push(details, el("div", { className: "row" }, ...more));
  return parts;
}

async function load() {
  const before = changes;
  const latest = await api("/api/fit");
  if (before === changes) data = latest;
  follow();
}
function redraw() {
  if (!$("fitting").open) return;
  if (openId) renderCheck(); else renderList();
}
/** Follows charts being read while the page is open. */
function follow() {
  clearTimeout(polling);
  if (!data.checks.some((c) => c.state === "reading")) return;
  polling = setTimeout(async () => {
    const before = JSON.stringify(data);
    try { await load(); } catch { return follow(); }
    // Only redraw what the reading affects, so a finished one never interrupts typing in another.
    if (JSON.stringify(data) !== before && (!openId || JSON.parse(before).checks.find((c) => c.id === openId)?.state === "reading")) redraw();
  }, 2000);
}

export function startFit(actions) {
  app = actions;
  load().catch(() => { /* the wardrobe shows connection problems */ });
  $("fitting-open").onclick = async () => {
    openId = null;
    $("fitting-error").textContent = "";
    renderList();
    $("fitting").showModal();
    $("fitting-title").focus();
    history.pushState({ fitting: true }, "");
    try { await load(); redraw(); } catch (error) { $("fitting-error").textContent = error.message; }
  };
  $("fitting-close").onclick = () => $("fitting").close();
  $("fitting").onclose = () => { flushFit(); document.body.append($("toast")); if (history.state?.fitting) history.back(); };
  addEventListener("popstate", () => {
    if (!$("fitting").open) return;
    if (!openId) return $("fitting").close();
    flushFit();
    openId = null;
    renderList();
    history.pushState({ fitting: true }, "");
  });
  $("screenshots").onchange = async ({ target }) => {
    const files = [...target.files];
    target.value = "";
    if (!files.length) return;
    $("fitting-error").textContent = "";
    if (files.length > MAX_IMAGES) { $("fitting-error").textContent = `Choose up to ${MAX_IMAGES} pictures of the same item.`; return; }
    target.disabled = true;
    try {
      const form = new FormData();
      for (const file of files) form.append("image", await toJpeg(file), "chart.jpg");
      form.append("url", $("listing").value);
      const check = await api("/api/checks", { method: "POST", body: form });
      $("listing").value = "";
      changes++;
      data.checks.unshift(check);
      openCheck(check.id);
      follow();
    } catch (error) {
      $("fitting-error").textContent = error.message;
    } finally {
      target.disabled = false;
    }
  };
}
