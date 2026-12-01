// World quests page: reads worldquests.json (the running quests) and
// zones.json (quest -> zone, from the 7.3.5 DB2 tables), and shows the running quests
// by zone with a live countdown and their rewards. Quest names and currency icons come from
// Wowhead; items from Tauri's Legion database (legion-shoot), with the item level and quality
// their bonus IDs give (bonuses.json, from the 7.3.5 ItemBonus table).

const REFRESH_MS = 5 * 60 * 1000;
const STALE_SECS = 2 * 3600;
const SOON_SECS = 3600;

const TEXT = {
  en: {
    title: "World quests",
    summary: (n, z) => `${n} running in ${z} zone${z === 1 ? "" : "s"}`,
    boss: "World boss this week",
    emissaries: "Emissaries",
    other: "Other",
    quest: (id) => `Quest ${id}`,
    updated: (ago) => `Updated ${ago} ago`,
    stale: (ago) => `The data may be out of date: the last update was ${ago} ago.`,
    waiting: "Waiting for the first update.",
    empty: "No world quest is running.",
    error: "Couldn't load the world quests. Try again in a moment.",
    credits: "Quests: Wowhead · Items: legion-shoot.tauri.hu",
    itemLevel: (n) => `Item Level ${n}`,
    baseStats: (n) => `Stats shown for item level ${n}.`,
    units: { d: "d", h: "h", m: "min" },
    gold: "g",
    choice: "one of",
  },
  fr: {
    title: "Expéditions",
    summary: (n, z) => `${n} en cours dans ${z} zone${z > 1 ? "s" : ""}`,
    boss: "Boss mondial de la semaine",
    emissaries: "Émissaires",
    other: "Autres",
    quest: (id) => `Quête ${id}`,
    updated: (ago) => `Mis à jour il y a ${ago}`,
    stale: (ago) => `Les données sont peut-être obsolètes : dernière mise à jour il y a ${ago}.`,
    waiting: "En attente de la première mise à jour.",
    empty: "Aucune expédition en cours.",
    error: "Impossible de charger les expéditions. Réessayez dans un instant.",
    credits: "Quêtes : Wowhead · Objets : legion-shoot.tauri.hu",
    itemLevel: (n) => `Niveau d’objet ${n}`,
    baseStats: (n) => `Caractéristiques affichées au niveau d’objet ${n}.`,
    units: { d: "j", h: "h", m: "min" },
    gold: "po",
    choice: "au choix",
  },
};

let lang = pickLanguage();
let zones = null;
let bonuses = null;
let data = null;
let failed = false;

function pickLanguage() {
  try {
    const saved = localStorage.getItem("lang");
    if (saved && TEXT[saved]) return saved;
  } catch (_) {}
  return (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
}

function setLanguage(next) {
  lang = next;
  try { localStorage.setItem("lang", next); } catch (_) {}
  render();
}

function now() {
  return Math.floor(Date.now() / 1000);
}

function duration(secs) {
  const u = TEXT[lang].units;
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d} ${u.d} ${h} ${u.h}`;
  if (h > 0) return `${h} ${u.h} ${String(m).padStart(2, "0")}`;
  return `${Math.max(m, 1)} ${u.m}`;
}

function wowheadUrl(id) {
  return lang === "fr"
    ? `https://www.wowhead.com/fr/quest=${id}`
    : `https://www.wowhead.com/quest=${id}`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

function wowheadLink(kind, id, text, bonus) {
  const base = lang === "fr" ? "https://www.wowhead.com/fr" : "https://www.wowhead.com";
  const attrs = {
    href: `${base}/${kind}=${id}`,
    target: "_blank",
    rel: "noopener",
    class: "reward-link",
    "data-wh-rename-link": "false",
    "data-wh-icon-size": "small",
  };
  // Bonus IDs set the item level the server rolled; Wowhead's tooltip applies them.
  const ids = Array.isArray(bonus) ? bonus.filter((b) => Number.isInteger(b)) : [];
  if (ids.length) {
    attrs.href += `?bonus=${ids.join(":")}`;
    attrs["data-wowhead"] = `bonus=${ids.join(":")}`;
  }
  return el("a", attrs, text);
}

// Wowhead's script doesn't add icons to currency links; its tooltip data has the icon name.
const currencyIcons = new Map();

function currencyIcon(id) {
  if (!currencyIcons.has(id)) {
    currencyIcons.set(id, fetch(`https://nether.wowhead.com/tooltip/currency/${id}`)
      .then((r) => r.json())
      .then((d) => (typeof d.icon === "string" && /^[a-z0-9_]+$/i.test(d.icon) ? d.icon : null))
      .catch(() => null));
  }
  return currencyIcons.get(id);
}

const ITEM_DB = "https://legion-shoot.tauri.hu/?item=";
const ICONS = "https://legion-static.tauri.hu/images/icons/medium";
const QUALITY = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000", "#e6cc80", "#00ccff"];

// Item level and quality after the bonus IDs a world quest rolled: item levels add up, the
// highest quality wins.
function rolled(tip, bonus) {
  let ilvl = tip.ilvl;
  let quality = tip.quality;
  for (const b of Array.isArray(bonus) ? bonus : []) {
    if (ilvl && bonuses?.ilvl?.[b]) ilvl += bonuses.ilvl[b];
    if (bonuses?.quality?.[b]) quality = Math.max(quality, bonuses.quality[b]);
  }
  return { ilvl, quality };
}

// The database's tooltip HTML, keeping only text, line breaks and its formatting classes,
// renamed with a `t-` prefix so other stylesheets (Wowhead's) can't restyle them.
const TAGS = new Set(["TABLE", "TBODY", "TR", "TD", "TH", "B", "SPAN", "BR", "DIV", "SMALL"]);
const CLASS = /^(q\d?|s\d+|i|ia|dsc|tooltip-table|money(gold|silver|copper))$/;

function safeTooltip(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const copy = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const kids = [...node.childNodes].map(copy).filter(Boolean);
    if (!TAGS.has(node.tagName)) {
      const frag = document.createDocumentFragment();
      frag.append(...kids);
      return frag;
    }
    const out = document.createElement(node.tagName.toLowerCase());
    const classes = (node.getAttribute("class") || "").split(/\s+/).filter((c) => CLASS.test(c));
    if (classes.length) out.className = classes.map((c) => `t-${c}`).join(" ");
    out.append(...kids);
    return out;
  };
  return copy(doc.body.firstChild);
}

const tooltipBox = el("div", { class: "item-tooltip", role: "tooltip", hidden: "" });
document.body.append(tooltipBox);

function showTooltip(tip, bonus, event) {
  const t = TEXT[lang];
  const { ilvl, quality } = rolled(tip, bonus);
  const body = safeTooltip(tip.tooltip);
  const name = body.querySelector("b");
  if (name) name.style.color = QUALITY[quality] || "";
  for (const span of body.querySelectorAll("span.t-i")) {
    if (/\d/.test(span.textContent) && ilvl) span.textContent = t.itemLevel(ilvl);
  }
  tooltipBox.replaceChildren(body);
  if (ilvl && tip.ilvl && ilvl !== tip.ilvl) tooltipBox.append(el("p", { class: "note" }, t.baseStats(tip.ilvl)));
  tooltipBox.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  if (tooltipBox.hidden) return;
  const pad = 14;
  const w = tooltipBox.offsetWidth;
  const h = tooltipBox.offsetHeight;
  const x = Math.min(event.clientX + pad, window.innerWidth - w - 8);
  const below = event.clientY + pad;
  const y = below + h <= window.innerHeight - 8 ? below : Math.max(8, event.clientY - pad - h);
  tooltipBox.style.left = `${Math.max(8, x)}px`;
  tooltipBox.style.top = `${y}px`;
}

function hideTooltip() {
  tooltipBox.hidden = true;
}

function itemLink(id, qty, bonus) {
  const tip = data?.items?.[id];
  if (!tip) return null;
  const { ilvl, quality } = rolled(tip, bonus);
  const link = el("a", {
    href: `${ITEM_DB}${id}`,
    target: "_blank",
    rel: "noopener",
    class: "reward-link item-link",
    "aria-label": ilvl ? `${tip.name} (${ilvl})` : tip.name,
  });
  const icon = el("img", { src: `${ICONS}/${tip.icon}.png`, alt: "", width: "20", height: "20", loading: "lazy" });
  icon.style.borderColor = QUALITY[quality] || "";
  icon.addEventListener("error", () => { icon.style.visibility = "hidden"; });
  link.append(icon);
  if (qty > 1) link.append(`×${qty.toLocaleString(lang)}`);
  if (ilvl && Array.isArray(bonus) && bonus.length) link.append(el("span", { class: "ilvl" }, String(ilvl)));
  link.addEventListener("mouseenter", (e) => showTooltip(tip, bonus, e));
  link.addEventListener("mousemove", moveTooltip);
  link.addEventListener("mouseleave", hideTooltip);
  link.addEventListener("focus", (e) => {
    const r = link.getBoundingClientRect();
    showTooltip(tip, bonus, { clientX: r.left, clientY: r.bottom });
  });
  link.addEventListener("blur", hideTooltip);
  return link;
}

function rewardItem(kind, [id, qty, bonus]) {
  if (kind === "item") {
    const link = itemLink(id, qty, bonus);
    if (link) return el("span", { class: "reward" }, link);
  }
  const text = qty > 1 ? `×${qty.toLocaleString(lang)}` : "\u200b";
  const span = el("span", { class: "reward" }, wowheadLink(kind, id, text, bonus));
  if (kind === "currency") {
    const img = el("img", { class: "currency-icon", alt: "", width: "18", height: "18", hidden: "" });
    span.prepend(img);
    currencyIcon(id).then((icon) => {
      if (!icon) return;
      img.src = `https://wow.zamimg.com/images/wow/icons/small/${icon.toLowerCase()}.jpg`;
      img.hidden = false;
    });
  }
  return span;
}

function rewards(r) {
  const t = TEXT[lang];
  const out = el("div", { class: "rewards" });
  if (!r) return out;
  if (r.money) {
    const gold = Math.floor(r.money / 10000);
    out.append(el("span", { class: "reward gold" }, `${gold.toLocaleString(lang)} ${t.gold}`));
  }
  for (const c of r.currencies || []) out.append(rewardItem("currency", c));
  for (const i of r.items || []) out.append(rewardItem("item", i));
  if (r.choice?.length) {
    out.append(el("span", { class: "choice-label" }, t.choice),
      ...r.choice.map((i) => rewardItem("item", i)));
  }
  return out;
}

function questLink(id) {
  return el("a", { href: wowheadUrl(id), target: "_blank", rel: "noopener" }, TEXT[lang].quest(id));
}

function timeLeft(ends) {
  const left = ends - now();
  return el("span", { class: left < SOON_SECS ? "left soon" : "left", "data-ends": String(ends) }, duration(left));
}

function zoneOf() {
  const map = new Map();
  for (const z of zones?.zones || []) for (const q of z.quests) map.set(q, z.id);
  return map;
}

function render() {
  const t = TEXT[lang];
  hideTooltip();
  document.documentElement.lang = lang;
  document.title = t.title;
  document.getElementById("title").textContent = t.title;
  document.getElementById("credits").textContent = t.credits;
  for (const b of document.querySelectorAll(".lang button")) {
    b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
  }

  const content = document.getElementById("content");
  const summary = document.getElementById("summary");
  const banner = document.getElementById("banner");
  const updated = document.getElementById("updated");
  content.replaceChildren();
  summary.textContent = "";
  banner.hidden = true;
  updated.textContent = "";

  if (!data) {
    content.append(el("p", { class: "muted" }, failed ? t.error : "…"));
    return;
  }
  if (!data.updated) {
    content.append(el("p", { class: "muted" }, t.waiting));
    return;
  }

  const age = now() - data.updated;
  updated.textContent = t.updated(duration(Math.max(age, 60)));
  if (age > STALE_SECS) {
    banner.textContent = t.stale(duration(age));
    banner.hidden = false;
  }
  if (failed) {
    banner.textContent = t.error;
    banner.hidden = false;
  }

  const running = (data.quests || []).filter((q) => q.ends > now());
  if (running.length === 0) {
    content.append(el("p", { class: "muted" }, t.empty));
    return;
  }

  for (const q of running.filter((q) => q.boss)) {
    content.append(el("section", { class: "boss" },
      el("div", { class: "label" }, t.boss),
      el("div", { class: "name" }, q.boss),
      el("div", { class: "row" }, questLink(q.id), timeLeft(q.ends)),
      rewards(q.rewards)));
  }

  const emissaries = running.filter((q) => q.emissary).sort((a, b) => a.ends - b.ends);
  if (emissaries.length) {
    content.append(el("section", { class: "emissaries" },
      el("h2", {}, t.emissaries),
      el("div", { class: "emissary-list" }, ...emissaries.map((q) => el("div", { class: "emissary" },
        el("div", { class: "row" }, questLink(q.id), timeLeft(q.ends)),
        rewards(q.rewards))))));
  }

  const quests = running.filter((q) => !q.boss && !q.emissary);
  const where = zoneOf();
  const groups = new Map();
  for (const q of quests) {
    const z = where.get(q.id) ?? 0;
    if (!groups.has(z)) groups.set(z, []);
    groups.get(z).push(q);
  }
  const order = [...(zones?.zones || []).map((z) => z.id), 0];
  const names = new Map((zones?.zones || []).map((z) => [z.id, z[lang] || z.en]));

  const grid = el("div", { class: "zones" });
  for (const id of order) {
    const quests = groups.get(id);
    if (!quests) continue;
    quests.sort((a, b) => a.ends - b.ends);
    grid.append(el("section", { class: "zone" },
      el("h2", {}, names.get(id) || t.other, el("span", { class: "count" }, String(quests.length))),
      el("ul", {}, ...quests.map((q) => el("li", {},
        el("div", { class: "row" }, questLink(q.id), timeLeft(q.ends)),
        rewards(q.rewards))))));
  }
  content.append(grid);
  summary.textContent = t.summary(quests.length, groups.size);

  refreshWowhead();
}

function refreshWowhead() {
  try {
    if (window.WH?.Tooltips?.refreshLinks) window.WH.Tooltips.refreshLinks();
    else if (window.$WowheadPower?.refreshLinks) window.$WowheadPower.refreshLinks();
  } catch (_) {}
}

function tick() {
  for (const node of document.querySelectorAll("[data-ends]")) {
    const left = Number(node.dataset.ends) - now();
    if (left <= 0) {
      node.closest("li")?.remove();
      continue;
    }
    node.textContent = duration(left);
    node.classList.toggle("soon", left < SOON_SECS);
  }
}

async function load() {
  try {
    const bust = `?t=${Date.now()}`;
    const [z, b, d] = await Promise.all([
      zones ? Promise.resolve(zones) : fetch("zones.json").then((r) => r.json()),
      bonuses ? Promise.resolve(bonuses) : fetch("bonuses.json").then((r) => r.json()).catch(() => ({})),
      fetch(`worldquests.json${bust}`, { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      }),
    ]);
    zones = z;
    bonuses = b;
    data = d;
    failed = false;
  } catch (_) {
    failed = true;
  }
  render();
}

for (const b of document.querySelectorAll(".lang button")) {
  b.addEventListener("click", () => setLanguage(b.dataset.lang));
}
// Wowhead's script loads after this one; rename the links once it's there.
window.addEventListener("load", refreshWowhead);

load();
setInterval(load, REFRESH_MS);
setInterval(tick, 30 * 1000);
