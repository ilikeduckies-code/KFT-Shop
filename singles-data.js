// Builds docs/singles/data/riftbound.json: every Riftbound card with today's market price.
// Prices: TCGCSV (a daily copy of TCGplayer market prices, USD). Rate: Bank of Canada daily USD/CAD.
// Images and set names: Riot's own card gallery. No dependencies: Node 20+. Run: node singles-data.js
"use strict";
const fs = require("fs"), path = require("path");
const CAT = 89; // TCGplayer category: Riftbound
const OUT = path.join(__dirname, "docs", "singles", "data", "riftbound.json");
// TCGCSV keeps no free price history, so we keep our own: one snapshot per price date, last 8 dates.
const HIST = path.join(__dirname, "docs", "singles", "data", "history.json");
const SETS = { OGN: "Origins", OGS: "Origins: Proving Grounds", SFD: "Spiritforged", UNL: "Unleashed", VEN: "Vendetta", RAD: "Radiance", LGC: "Legacy", PR: "Promos", OPP: "Organized Play Promos", JDG: "Judge Promos" };

const get = async (url, as = "json") => { const r = await fetch(url, { headers: { "user-agent": "kft-singles-builder" } }); if (!r.ok) throw new Error(url + " → " + r.status); return as === "json" ? r.json() : r.text(); };

// Vendors' public Collectr showcases, for the vendor's tab on the request page. Each vendor links theirs in Terms & settings.
async function showcases() {
  const cfg = fs.readFileSync(path.join(__dirname, "docs", "singles", "config.js"), "utf8"), url = /url:\s*"([^"]+)"/.exec(cfg)[1], key = /anonKey:\s*"([^"]+)"/.exec(cfg)[1];
  const r = await fetch(url + "/rest/v1/vendors_public?select=id,name,collectr&collectr=not.is.null", { headers: { apikey: key, authorization: "Bearer " + key } });
  if (!r.ok) throw new Error("vendors → " + r.status);
  return Object.fromEntries((await r.json()).map(v => [v.id, { name: v.name, handle: v.collectr }]));
}
async function showcase(handle) {
  // Collectr has no public API; its showcase page embeds the portfolio as JSON. Its product_id is TCGplayer's, same as our card ids.
  const html = (await get(`https://app.getcollectr.com/showcase/profile/@${handle}`, "text")).replace(/\\"/g, '"');
  const out = [], seen = new Set();
  for (const m of html.matchAll(/\{"product_id":"(\d+)"[^{}]*?"quantity":"(\d+)"[^{}]*?"product_sub_type":"([^"]*)"/g)) {
    const id = +m[1], ver = m[3] === "Foil" ? "F" : "N";
    if (+m[2] > 0 && !seen.has(id + ver)) { seen.add(id + ver); out.push({ id, ver }); }
  }
  return out;
}

async function riotImages() {
  // The gallery page embeds every card as JSON; we only keep the image file per "SET-NUM".
  const html = await get("https://riftbound.leagueoflegends.com/en-us/card-gallery/", "text");
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Riot gallery layout changed");
  const out = {};
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    if (o.publicCode && o.cardImage && o.cardImage.url) {
      const f = o.cardImage.url.match(/game_data_live\/([0-9a-f]+-\d+x\d+)\.png/);
      if (f) out[keyOf(o.publicCode.split("-")[0], o.publicCode.split("-").slice(1).join("-"))] = f[1];
      return;
    }
    Object.values(o).forEach(walk);
  })(JSON.parse(m[1]));
  return out;
}
// "RAD" + "038/167" → "RAD-038"; "OGN" + "066a/298" → "OGN-066A"
function keyOf(set, number) { return (set + "-" + String(number).split("/")[0].trim()).toUpperCase(); }

async function main() {
  const [groups, rate, updated, imgs] = await Promise.all([
    get(`https://tcgcsv.com/tcgplayer/${CAT}/groups`),
    get("https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1"),
    get("https://tcgcsv.com/last-updated.txt", "text"),
    riotImages(),
  ]);
  const obs = rate.observations[0], usdcad = +obs.FXUSDCAD.v;
  if (!(usdcad > 1 && usdcad < 2)) throw new Error("odd USD/CAD rate " + usdcad);
  const cards = [];
  for (const g of groups.results) {
    const set = g.abbreviation;
    if (!SETS[set]) continue; // bundles and sealed-only groups
    const [prods, prices] = await Promise.all([get(`https://tcgcsv.com/tcgplayer/${CAT}/${g.groupId}/products`), get(`https://tcgcsv.com/tcgplayer/${CAT}/${g.groupId}/prices`)]);
    const byId = {};
    for (const p of prices.results) (byId[p.productId] = byId[p.productId] || {})[p.subTypeName === "Foil" ? "F" : "N"] = p.marketPrice;
    for (const p of prods.results) {
      const x = Object.fromEntries((p.extendedData || []).map(e => [e.name, e.value]));
      if (!x.Number) continue; // sealed product, not a single
      const k = keyOf(set, x.Number);
      // "Ahri, Confident (K/DA Special Art Card)" → name "Ahri, Confident", variant "K/DA Special Art Card"
      const vm = p.name.match(/^(.*?)((?:\s*\([^()]*\))+)\s*$/), n = vm ? vm[1] : p.name, v = vm ? vm[2].trim().slice(1, -1).replace(/\)\s*\(/g, " · ") : "";
      cards.push({ id: p.productId, k, n, v, s: set, no: x.Number, r: x.Rarity || "", t: x["Card Type"] || "", img: imgs[k] || null, usd: byId[p.productId] || {} });
    }
  }
  if (cards.length < 500) throw new Error(`only ${cards.length} cards; refusing to publish`);
  // no build timestamp: the file only changes when prices or the rate do, so the bot commits once a day, not every run
  // A Collectr hiccup must not break prices: keep the last good showcase instead.
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")).showcase || {}; } catch (e) {}
  const ids = new Set(cards.map(c => c.id)), show = {};
  let list = null; try { list = await showcases(); } catch (e) { console.warn(`vendor list: ${e.message}; keeping the last showcases`); Object.assign(show, old); }
  for (const [v, s] of Object.entries(list || {})) {
    try { const list = (await showcase(s.handle)).filter(x => ids.has(x.id)); if (!list.length) throw new Error("no Riftbound cards found");
      show[v] = { name: s.name, url: `https://app.getcollectr.com/showcase/profile/@${s.handle}`, cards: list }; }
    catch (e) { console.warn(`Collectr ${s.handle}: ${e.message}; keeping the last copy`); if (old[v]) show[v] = old[v]; }
  }
  const movers = priceMovers(cards, updated.trim().slice(0, 10), HIST, usdcad);
  const data = { prices: updated.trim(), rate: { usdcad, date: obs.d }, sets: SETS, cards, showcase: show, movers };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${cards.length} cards, ${cards.filter(c => c.img).length} with Riot images, USD/CAD ${usdcad} (${obs.d}), showcase: ${Object.entries(show).map(([v, s]) => v + " " + s.cards.length).join(", ") || "none"}`);
}
// Adds today's prices to the history file and returns the biggest day-over-day moves (USD, TCGplayer market).
function priceMovers(cards, day, file = HIST, rate = 1) {
  let h = { dates: [], p: {} }; try { h = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {}
  if (h.dates[h.dates.length - 1] !== day) { // a new price day: append a column
    h.dates.push(day);
    for (const k in h.p) h.p[k].push(null);
  }
  const col = h.dates.length - 1;
  for (const c of cards) for (const v in c.usd) {
    const k = c.id + v; if (c.usd[v] == null) continue;
    (h.p[k] = h.p[k] || Array(h.dates.length).fill(null))[col] = c.usd[v];
  }
  const drop = Math.max(0, h.dates.length - 8); // keep 8 price days
  if (drop) { h.dates = h.dates.slice(drop); for (const k in h.p) { h.p[k] = h.p[k].slice(drop); if (h.p[k].every(x => x == null)) delete h.p[k]; } }
  fs.writeFileSync(file, JSON.stringify(h));
  if (h.dates.length < 2) return null; // need two days to compare
  const now = h.dates.length - 1, prev = now - 1, moves = [];
  for (const [k, a] of Object.entries(h.p)) {
    const from = a[prev], to = a[now];
    // ignore pennies and tiny moves: both prices at least C$1 and at least 25 cents (CAD) apart
    if (from == null || to == null || from * rate < 1 || to * rate < 1 || Math.abs(to - from) * rate < 0.25) continue;
    moves.push({ id: +k.slice(0, -1), ver: k.slice(-1), from, to, pct: Math.round((to - from) / from * 1000) / 10 });
  }
  moves.sort((a, b) => b.pct - a.pct);
  return { from: h.dates[prev], to: h.dates[now], up: moves.filter(m => m.pct > 0).slice(0, 10), down: moves.filter(m => m.pct < 0).slice(-10).reverse() };
}
// Self-check of the mover maths on a temp history file: node singles-data.js --test
if (process.argv[2] === "--test") {
  const assert = require("assert"), tmp = path.join(require("os").tmpdir(), "kft-hist-test.json");
  try { fs.unlinkSync(tmp); } catch (e) {}
  const run = (day, usd) => priceMovers([{ id: 1, usd }, { id: 2, usd: { N: 0.1 } }], day, tmp);
  assert.strictEqual(run("2026-12-16", { N: 10 }), null);
  const m = run("2026-12-17", { N: 12 });
  assert.deepStrictEqual(m.up.map(x => [x.id, x.ver, x.pct]), [[1, "N", 20]]);
  assert.strictEqual(m.down.length, 0); // card 2 is under $1
  assert.strictEqual(run("2026-12-17", { N: 12 }).up.length, 1); // same day again: no new column
  console.log("movers self-check ok"); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
