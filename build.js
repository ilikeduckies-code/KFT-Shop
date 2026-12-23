// Builds one static page per item on the public "KFT Website Menu" sheet into docs/ (served at shop.kungfuteacalgary.ca).
// No dependencies: Node 20+ (global fetch). Run: node build.js
"use strict";
const fs = require("fs"), path = require("path");

const SHEET = "1qCoALtju3353gvzY1V5It3NY_OG3YEEw7eGROf4aKOg"; // the public website sheet only, never the main stock workbook
const BASE = "https://shop.kungfuteacalgary.ca";
const SHOP_PAGE = "https://kungfuteacalgary.ca/kftcg-trading-card-games-calgary";
const OUT = path.join(__dirname, "docs");
const INDEXNOW_KEY = "20f73df74be9079947ecc9cef438a852"; // public by design: Bing checks it at /<key>.txt to confirm we own the site
const MAX_PRICE = 5000; // above this a price is treated as a typo and the item is left out

// Name cleanup copied from the live "On the shelves" menu script so names and links match its cards.
const KEEP_UPPER = ["CG","TCG","CCG","MTG","EX","GX","VMAX","VSTAR","ETB","UPC","EN","JP","ML","LOL","II","III","IV","XL","UVS"];
const SMALL = ["of","the","and","a","an","in","on","for","to","vs","with"];
function cleanName(raw) {
  let s = String(raw || "").trim(), prev;
  do { prev = s; s = s.replace(/\s*[\(\[][^()\[\]]*[\)\]]\s*$/, "").replace(/[\s\-–—:;,.*#]+$/, ""); } while (s !== prev && s);
  if (!s) s = String(raw || "").trim();
  const letters = s.replace(/[^A-Za-z]/g, ""), upper = letters.replace(/[^A-Z]/g, "").length;
  if (letters.length && upper / letters.length > 0.8) {
    s = s.split(/\s+/).map((w, i) => {
      if (/\d/.test(w) || KEEP_UPPER.indexOf(w.replace(/[^A-Z]/g, "")) > -1) return w;
      const lw = w.toLowerCase();
      if (i > 0 && SMALL.indexOf(lw) > -1) return lw;
      return lw.replace(/(^|[-/'’(])([a-z])/g, (m, p, c) => p === "'" || p === "’" ? m : p + c.toUpperCase());
    }).join(" ");
  }
  return s;
}
function keyOf(n) { return cleanName(n).toLowerCase().replace(/\s+/g, " "); }
const GROUPS = [["Accessories", /\b(sleeves?|dice|playmat|play mat|deck box|binder|toploader)\b/i], ["One Piece", /one piece/i], ["Pokémon", /pok[eé]mon/i],
  ["Riftbound", /riftbound/i], ["Magic: The Gathering", /\b(magic|mtg)\b/i], ["Gundam", /gundam/i], ["Yu-Gi-Oh!", /yu-?gi-?oh/i], ["Lorcana", /lorcana/i]];
// Game pages also list that game's accessories (a Riftbound playmat shows on Riftbound and Accessories).
function inGame(it, g) { if (it.game === g) return true; const re = (GROUPS.find(x => x[0] === g) || [])[1]; return g !== "Accessories" && !!re && re.test(it.name); }
function groupOf(n) { for (const [g, re] of GROUPS) if (re.test(n)) return g; return "More Games"; }
const PUBLISHER = { "Riftbound": "Riot Games", "Pokémon": "The Pokémon Company", "One Piece": "Bandai", "Gundam": "Bandai", "Magic: The Gathering": "Wizards of the Coast", "Yu-Gi-Oh!": "Konami", "Lorcana": "Disney" };

// One page per game: what people search ("Pokémon cards Calgary") more than full product names.
const GAME_PAGES = {
  "Riftbound": { slug: "riftbound", title: "Riftbound Cards in Calgary", brand: "Riftbound", intro: "Riftbound, the League of Legends trading card game: booster displays, packs, playmats and runes. We also run Riftbound play nights at the store, and new players are welcome." },
  "Pokémon": { slug: "pokemon", title: "Pokémon Cards in Calgary", brand: "Pokémon", intro: "Pokémon TCG booster packs, bundles and tins." },
  "One Piece": { slug: "one-piece", title: "One Piece Cards in Calgary", brand: "One Piece Card Game", intro: "One Piece Card Game boosters, extra boosters and double pack sets." },
  "Magic: The Gathering": { slug: "magic", title: "Magic: The Gathering in Calgary", brand: "Magic: The Gathering", intro: "Magic: The Gathering product and playmats." },
  "Gundam": { slug: "gundam", title: "Gundam Cards in Calgary", brand: "Gundam Card Game", intro: "Gundam Card Game product." },
  "Yu-Gi-Oh!": { slug: "yu-gi-oh", title: "Yu-Gi-Oh! Cards in Calgary", brand: "Yu-Gi-Oh!", intro: "Yu-Gi-Oh! Trading Card Game product." },
  "Lorcana": { slug: "lorcana", title: "Lorcana Cards in Calgary", brand: "Disney Lorcana", intro: "Disney Lorcana product." },
  "Accessories": { slug: "accessories", title: "Card Sleeves, Deck Boxes and Dice in Calgary", intro: "Card sleeves, deck boxes, dice and playmats to protect and carry your cards." },
  "More Games": { slug: "board-games", title: "Board Games in Calgary", intro: "Board games and other games for game night." },
};
// Title words shoppers type: drop the "League of Legends TCG" filler, say "Booster Box" for a display.
function titleName(name) { return name.replace(/\s*-\s*League of Legends TCG\b/i, "").replace(/\s+-\s+/g, " ").replace(/\bBooster Display\b/i, "Booster Box"); }

// Same slug rule as the menu add-on's card links (website/kfth-menu-addons.html): keep the two in step.
function slugOf(name) { return name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, ""); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
function jsonLd(o) { return JSON.stringify(o).replace(/</g, "\\u003c"); } // a sheet value can't close the <script>
function money(n) { return "$" + n.toFixed(2); }
function num(c) { if (!c || c.v == null || c.v === "") return null; const n = typeof c.v === "number" ? c.v : parseFloat(String(c.v).replace(/[^0-9.\-]/g, "")); return isFinite(n) ? n : null; }
function text(c) { return c && c.v != null ? String(c.f != null && typeof c.v === "number" ? c.f : c.v).trim() : ""; }

async function fetchTab(tab) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?sheet=${encodeURIComponent(tab)}&headers=1&tqx=out:json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${tab}: HTTP ${res.status}`);
  const body = await res.text(), json = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
  if (json.status !== "ok") throw new Error(`${tab}: sheet error`);
  return json.table;
}

// Rows → items. Mirrors the menu script's parse(); drops rows without a sane price.
function parseMenu(table) {
  const labels = table.cols.map(c => (c.label || "").toLowerCase());
  const find = (re, d) => { const i = labels.findIndex(l => re.test(l)); return i < 0 ? d : i; };
  const cN = find(/item|name|product/, 0), cP = find(/price/, 1), cQ = find(/qty|quantity|stock|left/, 2), cF = find(/full|start|max/, -1);
  const cK = find(/^packs$/, -1), cKP = find(/^pack price$/, -1), cD = find(/combo|deal/, -1), cS = find(/^sale price$/, -1);
  const items = [], seen = new Set();
  for (const r of table.rows) {
    const c = r.c || [], raw = c[cN] && c[cN].v != null ? String(c[cN].v).trim() : "";
    if (!raw || /^item name$/i.test(raw)) continue;
    const name = cleanName(raw), price = num(c[cP]), slug = slugOf(name);
    if (!slug || !(price > 0 && price < MAX_PRICE) || seen.has(slug)) continue;
    seen.add(slug);
    const sale = cS >= 0 ? num(c[cS]) : null, qty = num(c[cQ]), packs = cK >= 0 ? num(c[cK]) : null;
    items.push({ key: keyOf(raw), name, slug, game: groupOf(name), price, sale: sale > 0 && sale < price ? sale : null,
      qty: qty == null ? null : Math.max(0, Math.floor(qty)), full: cF >= 0 ? num(c[cF]) : null,
      packs: packs == null ? null : Math.max(0, Math.floor(packs)), packPrice: cKP >= 0 ? num(c[cKP]) : null, deal: cD >= 0 ? text(c[cD]) : "" });
  }
  return items;
}
function parseImages(table) {
  const map = {}, st = Math.max(table.cols.findIndex(k => /status/i.test(k.label || "")), 3);
  for (const r of table.rows) {
    const c = (r.c || []).map(x => x && x.v != null ? String(x.v).trim() : "");
    if (!c[0] || /^item$/i.test(c[0]) || /check/i.test(c[st] || "")) continue;
    const links = [c[1], c[2]].filter(u => /^https:\/\//.test(u));
    if (links.length) map[keyOf(c[0])] = links;
  }
  return map;
}

// Stock label, same thresholds as the website menu.
function stockOf(it) {
  if (it.qty == null) return { label: "In stock", avail: "InStock", cls: "ok" };
  if (it.qty <= 0) return { label: "Sold out", avail: "OutOfStock", cls: "out" };
  const r = it.full > 0 ? it.qty / it.full : null;
  const crit = r != null ? r <= .25 : it.qty <= 3, low = r != null ? r <= .5 : it.qty <= 6;
  return crit ? { label: `Almost gone · ${it.qty} left`, avail: "LimitedAvailability", cls: "crit" }
    : low ? { label: `Going fast · ${it.qty} left`, avail: "InStock", cls: "low" }
    : { label: `In stock · ${it.qty} left`, avail: "InStock", cls: "ok" };
}

// Downloads the photo once into docs/img/ so Google can see it (it can't crawl Drive thumbnails).
async function photoOf(it, links) {
  const file = `img/${it.slug}.jpg`, dest = path.join(OUT, file);
  if (fs.existsSync(dest)) return file; // shortcut: a changed photo in the sheet is not re-downloaded; delete docs/img/<slug>.jpg to refresh
  for (let u of links || []) {
    if (/drive\.google\.com\/thumbnail/.test(u)) u = u.replace(/([?&]sz=)w\d+/, "$1w800");
    try {
      const res = await fetch(u);
      if (res.ok && /^image\//.test(res.headers.get("content-type") || "")) { fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer())); return file; }
    } catch (e) { /* try the next link */ }
  }
  return null;
}

const STORE = { name: "KFT Hobbies at Kung Fu Tea Huntington", street: "564 64 Ave NE", city: "Calgary", region: "AB", country: "CA" };
const HOURS = "Mon to Thu 12 pm – 9 pm · Fri and Sat 12 pm – 10 pm · Sun 12 pm – 9 pm";
// The shop itself as an entity, for Google and AI answers ("card store in NE Calgary").
const SHOP_ID = BASE + "/#store";
const SHOP_LD = { "@context": "https://schema.org", "@type": "HobbyShop", "@id": SHOP_ID, name: STORE.name, alternateName: "KFT Hobbies", url: BASE + "/",
  description: "Trading cards and games at Kung Fu Tea Huntington in NE Calgary: Riftbound, Pokémon, One Piece, Magic: The Gathering, sleeves, dice and board games, with Riftbound play nights.",
  address: { "@type": "PostalAddress", streetAddress: STORE.street, addressLocality: STORE.city, addressRegion: STORE.region, addressCountry: STORE.country },
  openingHoursSpecification: [["Monday","Tuesday","Wednesday","Thursday","Sunday"], ["Friday","Saturday"]].map((d, i) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: d, opens: "12:00", closes: i ? "22:00" : "21:00" })),
  containedInPlace: { "@type": "CafeOrCoffeeShop", name: "Kung Fu Tea Huntington", url: "https://kungfuteacalgary.ca/" },
  sameAs: [SHOP_PAGE, "https://discord.gg/ZrfxZWkZ9J"], priceRange: "$" };
const ABOUT = "KFT Hobbies is the trading card and game side of Kung Fu Tea Huntington, 564 64 Ave NE, Calgary. We stock Riftbound, Pokémon, One Piece and Magic: The Gathering product, plus sleeves, dice and board games, and we run Riftbound play nights.";
const MAPS = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("Kung Fu Tea, 564 64 Ave NE, Calgary, AB");

const CSS = `*{box-sizing:border-box}body{margin:0;background:#f5f2ea;color:#191b18;font:400 17px/1.6 Lato,system-ui,sans-serif}
a{color:#437749}a:focus-visible{outline:3px solid #2f5a36;outline-offset:2px}
.top{background:#fff;border-bottom:1px solid #d9d5c9}.top .in{display:flex;align-items:center;gap:16px;padding:12px 20px}.top img{width:56px;height:auto}
.eyebrow a{color:inherit}.top a{font:500 15px/1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.12em;color:#2f5a36;text-decoration:none}
.in{max-width:1080px;margin:0 auto;padding:32px 20px}
.eyebrow{font:500 15px/1.2 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.13em;color:#2f5a36;margin:0 0 10px}
h1,h2{font:700 38px/1.1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:-.005em;margin:0 0 16px}h2{font-size:26px}
.prod{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px;align-items:start}
.pic{background:#fff;border:1px solid #d9d5c9;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;padding:20px}.pic img{max-width:100%;max-height:100%;object-fit:contain}
.price{font:700 40px/1 Oswald,"Arial Narrow",sans-serif;margin:8px 0}.was{color:#5a5f58;text-decoration:line-through;font-size:22px;margin-right:10px}
.tag{display:inline-block;background:#1b4526;color:#fff;font:500 14px/1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.1em;padding:8px 10px}
.stock{font:500 17px/1.3 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.06em;margin:14px 0}.stock.ok{color:#1b4526}.stock.low{color:#8a6100}.stock.crit{color:#e23a1a}.stock.out{color:#6b6b66}
.st.ok{color:#1b4526}.st.low{color:#8a6100}.st.crit{color:#e23a1a}.st.out{color:#6b6b66}
.deal{background:#fff4c2;border:2px dashed #e23a1a;padding:10px 14px;margin:14px 0}
.btn{display:inline-block;background:#437749;color:#fff;font:500 17px/1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.07em;padding:15px 24px;text-decoration:none;margin:8px 12px 8px 0}
.btn.alt{background:transparent;color:#2f5a36;box-shadow:inset 0 0 0 2px #2f5a36}
.visit{background:#2f5a36;color:#fff}.visit a{color:#cfe3c8}.visit .eyebrow{color:#cfe3c8}
.small{font-size:14px;color:#5a5f58}.visit .small{color:rgba(255,255,255,.8)}
.grid{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.grid a{display:block;background:#fff;border:1px solid #d9d5c9;padding:12px;color:#191b18;text-decoration:none;height:100%}.grid a:hover{border-color:#437749}
.games{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.games a{background:#fff;border:1px solid #d9d5c9;padding:10px 14px;font:500 15px/1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.08em;color:#2f5a36;text-decoration:none}.games a:hover{border-color:#437749}
.grid img{width:100%;aspect-ratio:4/3;object-fit:contain}.grid b{display:block;font-weight:700;margin:8px 0 4px}
.dock{display:none}
@media (max-width:760px){.prod{grid-template-columns:1fr}h1{font-size:30px}}
@media (max-width:600px){body{padding-bottom:calc(54px + env(safe-area-inset-bottom))}.in{padding:20px 16px}
.top .in{padding:8px 16px;gap:14px}.top img{width:44px}.top a{font-size:13px}
h1{font-size:26px}.price{font-size:32px}.prod{gap:16px}.pic{padding:10px}
.st{display:block;font-size:13px}.st .dot{display:none}
.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.grid a{padding:8px;font-size:15px}.grid img{aspect-ratio:1/1}
.grid b{font-size:14px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.games{flex-wrap:nowrap;overflow-x:auto;margin:16px -16px;padding:0 16px 4px;scrollbar-width:none}.games a{flex:none}
.btn{display:block;text-align:center;margin:8px 0}
.dock{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;left:0;right:0;bottom:0;z-index:10;background:#16281b;padding-bottom:env(safe-area-inset-bottom);box-shadow:0 -2px 12px rgba(0,0,0,.18)}
.dock a{display:flex;align-items:center;justify-content:center;min-height:54px;color:#fff;text-decoration:none;font:500 13px/1 Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.08em}
.dock a+a{box-shadow:inset 1px 0 rgba(255,255,255,.14)}.dock a:focus-visible{outline:2px solid #cfe3c8;outline-offset:-4px}}`;

function page({ title, desc, url, image, body, ld }) {
  return `<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="${ld && ld["@type"] === "Product" ? "product" : "website"}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}">${image ? `<meta property="og:image" content="${image}">` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Oswald:wght@500;700&display=swap">
<style>${CSS}</style>${ld ? `<script type="application/ld+json">${jsonLd(ld)}</script>` : ""}</head><body>
<header class="top"><div class="in"><a href="https://kungfuteacalgary.ca/"><img src="https://kungfuteacalgary.ca/images/131/25787360/20200218_Calgarylogo-mUAYca5tzNiupncMJFWToA.png" alt="Kung Fu Tea Calgary home"></a>
<a href="${BASE}/">All cards and games</a><a href="${SHOP_PAGE}">KFT Hobbies</a></div></header>
<main>${body}</main>
<footer class="visit" id="visit"><div class="in"><p class="eyebrow">Visit KFT Hobbies · NE Calgary</p><h2>Kung Fu Tea Huntington</h2>
<p>${STORE.street}, ${STORE.city}, ${STORE.region}<br>${HOURS}</p><p><a href="${MAPS}">Get directions →</a> · <a href="https://discord.gg/ZrfxZWkZ9J">Join our Discord →</a></p>
<p class="small">Stock and prices update from the shop several times a day. Prices are shown before GST.</p></div></footer>
<nav class="dock" aria-label="Jump to"><a href="/">All stock</a><a href="#visit">Visit</a><a href="${MAPS}">Directions</a><a href="https://discord.gg/ZrfxZWkZ9J">Discord</a></nav></body></html>`;
}

function productPage(it, photo) {
  const url = `${BASE}/${it.slug}/`, image = photo ? `${BASE}/${photo}` : null, s = stockOf(it), now = it.sale || it.price;
  const title = `${titleName(it.name)} in Calgary | KFT Hobbies`, gp = GAME_PAGES[it.game];
  const desc = `${it.name}, ${s.avail === "OutOfStock" ? "sold out for now" : "in stock"} at Kung Fu Tea Huntington, NE Calgary. ${money(now)} before GST.`;
  const pub = PUBLISHER[it.game];
  const ld = { "@context": "https://schema.org", "@type": "Product", name: it.name, url, image: image ? [image] : undefined, category: it.game, brand: gp && gp.brand ? { "@type": "Brand", name: gp.brand } : undefined,
    description: desc,
    offers: { "@type": "Offer", url, price: now.toFixed(2), priceCurrency: "CAD", availability: "https://schema.org/" + s.avail, itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "HobbyShop", "@id": SHOP_ID, name: STORE.name } } };
  const body = `<div class="in"><div class="prod"><div class="pic">${photo ? `<img src="/${photo}" alt="${esc(it.name)}" width="800" height="600">` : `<span class="small">Photo coming soon</span>`}</div>
<div><p class="eyebrow"><a href="/${gp.slug}/">${esc(it.game)}</a> · KFT Hobbies Calgary</p><h1>${esc(it.name)}</h1>
<p class="price">${it.sale ? `<span class="was">${money(it.price)}</span>` : ""}${money(now)}</p>${it.sale ? `<span class="tag">On sale · Save ${money(it.price - it.sale)}</span>` : ""}
<p class="stock ${s.cls}">${esc(s.label)}</p>
${it.packs > 0 && it.packPrice > 0 ? `<p>Loose packs: ${money(it.packPrice)} each · ${it.packs} left</p>` : ""}
${it.deal ? `<p class="deal"><b>Deal:</b> ${esc(it.deal)}</p>` : ""}
<p>Pick it up at Kung Fu Tea Huntington in NE Calgary. Prices are shown before GST.</p>
<a class="btn" href="${MAPS}">Get directions</a><a class="btn alt" href="/${gp.slug}/">More ${esc(it.game === "More Games" ? "board games" : it.game)}</a>
${pub ? `<p class="small">Not affiliated with or endorsed by ${esc(pub)}.</p>` : ""}</div></div></div>`;
  return page({ title, desc, url, image, body, ld });
}

function grid(items, photos) {
  return `<ul class="grid">${items.map(it => `<li><a href="/${it.slug}/">${photos[it.slug] ? `<img src="/${photos[it.slug]}" alt="" loading="lazy">` : ""}<b>${esc(it.name)}</b>${money(it.sale || it.price)}<span class="st ${stockOf(it).cls}"><span class="dot"> · </span>${esc(stockOf(it).label)}</span></a></li>`).join("\n")}</ul>`;
}
function gameLinks(games) { return `<p class="games">${games.map(g => `<a href="/${GAME_PAGES[g].slug}/">${esc(GAME_PAGES[g].title.replace(/ in Calgary$/, ""))}</a>`).join("")}<a href="/singles/">Riftbound singles</a></p>`; }

function indexPage(items, photos, games) {
  const body = `<div class="in"><p class="eyebrow">KFT Hobbies · NE Calgary</p><h1>Trading cards and games in stock</h1>
<p>${esc(ABOUT)} Stock below is live from our shelf. Prices are shown before GST.</p>${gameLinks(games)}${grid(items, photos)}</div>`;
  return page({ title: "Trading Cards and Games in Stock in Calgary | KFT Hobbies", desc: "Live stock and prices for Riftbound, Pokémon, One Piece and more at Kung Fu Tea Huntington, NE Calgary.", url: `${BASE}/`, body, ld: SHOP_LD });
}

function gamePage(game, items, photos, games) {
  const gp = GAME_PAGES[game], url = `${BASE}/${gp.slug}/`, inStock = items.filter(it => stockOf(it).avail !== "OutOfStock").length;
  const body = `<div class="in"><p class="eyebrow"><a href="/">All cards and games</a> · KFT Hobbies Calgary</p><h1>${esc(gp.title)}</h1>
<p>${esc(gp.intro)} ${inStock} in stock now at Kung Fu Tea Huntington, 564 64 Ave NE, Calgary. Stock is live from our shelf and prices are shown before GST.</p>${game === "Riftbound" ? `
<p>After single cards? <a href="/singles/">Request Riftbound singles in Calgary</a> and pick them up from a local vendor at game night.</p>` : ""}
${grid(items, photos)}${gameLinks(games.filter(g => g !== game))}${PUBLISHER[game] ? `<p class="small">Not affiliated with or endorsed by ${esc(PUBLISHER[game])}.</p>` : ""}</div>`;
  const ld = [SHOP_LD, { "@context": "https://schema.org", "@type": "CollectionPage", name: gp.title, url, about: game,
    mainEntity: { "@type": "ItemList", itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, url: `${BASE}/${it.slug}/`, name: it.name })) } }];
  return page({ title: `${gp.title} | KFT Hobbies`, desc: `${gp.intro} ${inStock} in stock now at Kung Fu Tea Huntington, NE Calgary.`.slice(0, 160), url, body, ld });
}

async function main() {
  const [menu, imgs] = await Promise.all([fetchTab("Menu"), fetchTab("Images")]);
  const items = parseMenu(menu), images = parseImages(imgs);
  if (items.length < 5) throw new Error(`only ${items.length} items read; refusing to publish a near-empty shop`); // a sheet hiccup must not wipe the site
  fs.mkdirSync(path.join(OUT, "img"), { recursive: true });
  const photos = {};
  for (const it of items) photos[it.slug] = await photoOf(it, images[it.key]);
  // Remove pages and photos of items no longer on the sheet.
  const games = Object.keys(GAME_PAGES).filter(g => items.some(it => inGame(it, g)));
  const keep = new Set(items.map(i => i.slug).concat(games.map(g => GAME_PAGES[g].slug), ["singles"])); // singles/ is the card request site, built by singles-data.js
  if (games.some(g => items.some(it => it.slug === GAME_PAGES[g].slug))) throw new Error("a product slug clashes with a game page");
  for (const d of fs.readdirSync(OUT, { withFileTypes: true })) if (d.isDirectory() && d.name !== "img" && !keep.has(d.name)) fs.rmSync(path.join(OUT, d.name), { recursive: true });
  for (const f of fs.readdirSync(path.join(OUT, "img"))) if (!items.some(it => it.slug + ".jpg" === f)) fs.rmSync(path.join(OUT, "img", f));
  // Sold out last, like the menu.
  items.sort((a, b) => (stockOf(a).avail === "OutOfStock") - (stockOf(b).avail === "OutOfStock") || a.name.localeCompare(b.name));
  for (const it of items) { fs.mkdirSync(path.join(OUT, it.slug), { recursive: true }); fs.writeFileSync(path.join(OUT, it.slug, "index.html"), productPage(it, photos[it.slug])); }
  fs.writeFileSync(path.join(OUT, "index.html"), indexPage(items, photos, games));
  for (const g of games) { const d = path.join(OUT, GAME_PAGES[g].slug); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "index.html"), gamePage(g, items.filter(it => inGame(it, g)), photos, games)); }
  fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${BASE}/</loc></url>\n` + ["", "sell.html", "pricing.html"].map(p => `<url><loc>${BASE}/singles/${p}</loc></url>\n`).join("") + games.map(g => `<url><loc>${BASE}/${GAME_PAGES[g].slug}/</loc></url>\n`).join("") +
    items.map(it => `<url><loc>${BASE}/${it.slug}/</loc></url>`).join("\n") + "\n</urlset>\n");
  fs.writeFileSync(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
  fs.writeFileSync(path.join(OUT, "CNAME"), "shop.kungfuteacalgary.ca\n");
  fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
  fs.writeFileSync(path.join(OUT, INDEXNOW_KEY + ".txt"), INDEXNOW_KEY);
  console.log(`${items.length} pages, ${games.length} game pages, ${Object.values(photos).filter(Boolean).length} photos`);
}

module.exports = { inGame, INDEXNOW_KEY, cleanName, slugOf, esc, jsonLd, parseMenu, stockOf, titleName, groupOf, GAME_PAGES };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
