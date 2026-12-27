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
// Riftcodex (free community card database) maps TCGplayer ids to Riot's own image files: fills promos the Riot gallery leaves out.
// Riftcodex blocks GitHub's servers (403), so a run from a home PC saves the list to RC_CACHE and the bot reads that copy.
const RC_CACHE = path.join(__dirname, "singles", "riftcodex-images.json");
async function riftcodexImages() {
  const out = {};
  try {
    for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
      const d = await get(`https://api.riftcodex.com/cards?page=${page}&size=100`);
      pages = d.pages || 1;
      for (const it of d.items || []) { const f = imgFile(it.media && it.media.image_url); if (it.tcgplayer_id && f) out[it.tcgplayer_id] = f; }
    }
    fs.writeFileSync(RC_CACHE, JSON.stringify(out, null, 0));
    return out;
  } catch (e) {
    console.warn("Riftcodex live list skipped:", e.message);
    try { const c = JSON.parse(fs.readFileSync(RC_CACHE, "utf8")); return Object.fromEntries(Object.entries(c).filter(([, f]) => /^[0-9a-f]+-\d+x\d+$/.test(f))); } catch (e2) { return {}; }
  }
}
// Only Riot-hosted files, so every image keeps coming from the one server the site already uses.
const imgFile = url => (String(url || "").match(/^https:\/\/cmsassets\.rgpub\.io\/sanity\/images\/dsfx7636\/game_data_live\/([0-9a-f]+-\d+x\d+)\.png/) || [])[1] || null;
// TCGplayer scans, one card at a time, only for cards the owner picked (no Riot or Riftcodex art). Stored as "tcg-<productId>".
// shortcut: hand list until TCGplayer permission is sorted, then it can cover every card without art.
const TCG_IMAGES = new Set([724656]); // Ziggs, Hexplosives Expert (Signature)
// "RAD" + "038/167" → "RAD-038"; "OGN" + "066a/298" → "OGN-066A"
function keyOf(set, number) { return (set + "-" + String(number).split("/")[0].trim()).toUpperCase(); }

// Riftbound game nights for the pickup lists, from KFT-Events (a daily copy of the official Riftbound event page).
const NIGHTS = path.join(__dirname, "docs", "singles", "data", "events.json");
function gameNights(feed) {
  const out = {};
  for (const e of feed) {
    if (!/^https:\/\/playriftbound\.com\//.test(e.url) || isNaN(Date.parse(e.start))) continue; // other games come from other sites
    const s = new Date(Date.parse(e.start) - 6 * 36e5).toISOString(), iso = s.slice(0, 10), h = +s.slice(11, 13); // Alberta is UTC-6 all year
    if (!out[iso] || s < out[iso].s) out[iso] = { s, iso, time: `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "a.m." : "p.m."}` }; // two events in one day: the first one
  }
  return Object.values(out).sort((a, b) => a.s < b.s ? -1 : 1).map(({ iso, time }) => ({ iso, time }));
}
async function saveNights() {
  const n = gameNights(await get("https://ilikeduckies-code.github.io/KFT-Events/events.json"));
  if (!n.length) throw new Error("no Riftbound nights in the feed");
  fs.writeFileSync(NIGHTS, JSON.stringify(n));
  console.log(`${n.length} game nights, next ${n[0].iso}`);
}
async function main() {
  const [groups, rate, updated, imgs, rcImgs] = await Promise.all([
    get(`https://tcgcsv.com/tcgplayer/${CAT}/groups`),
    get("https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1"),
    get("https://tcgcsv.com/last-updated.txt", "text"),
    riotImages(),
    riftcodexImages(),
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
      cards.push({ id: p.productId, k, n, v, s: set, no: x.Number, r: x.Rarity || "", t: x["Card Type"] || "", img: imgs[k] || rcImgs[p.productId] || (TCG_IMAGES.has(p.productId) ? "tcg-" + p.productId : null), usd: byId[p.productId] || {} });
    }
  }
  if (cards.length < 500) throw new Error(`only ${cards.length} cards; refusing to publish`);
  // no build timestamp: the file only changes when prices or the rate do, so the bot commits once a day, not every run
  const movers = priceMovers(cards, updated.trim().slice(0, 10), HIST, usdcad);
  const data = { prices: updated.trim(), rate: { usdcad, date: obs.d }, sets: SETS, cards, movers };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${cards.length} cards, ${cards.filter(c => c.img).length} with Riot images, USD/CAD ${usdcad} (${obs.d})`);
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
  assert.strictEqual(imgFile("https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/0febae9c-744x1039.png?accountingTag=RB"), "0febae9c-744x1039");
  assert.strictEqual(imgFile("https://evil.example/game_data_live/0febae9c-744x1039.png"), null);
  const rb = "https://playriftbound.com/en-US/events/1";
  assert.deepStrictEqual(gameNights([{ start: "2027-01-24T19:00:00Z", url: rb }, { start: "2027-01-06T00:30:00Z", url: rb }, { start: "2027-01-24T17:00:00Z", url: rb }, { start: "2027-01-03T19:00:00Z", url: "https://www.bandai-tcg-plus.com/event/1" }, { start: null, url: rb }]),
    [{ iso: "2027-01-05", time: "6:30 p.m." }, { iso: "2027-01-24", time: "11:00 a.m." }]);
  console.log("movers and game nights self-check ok"); process.exit(0);
}
// If the event list can't be read, the last saved nights stay up and prices still update.
saveNights().catch(e => console.warn("Game nights kept as they were:", e.message)).then(main).catch(e => { console.error(e); process.exit(1); });
