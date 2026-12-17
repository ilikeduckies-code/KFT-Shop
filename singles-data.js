// Builds docs/singles/data/riftbound.json: every Riftbound card with today's market price.
// Prices: TCGCSV (a daily copy of TCGplayer market prices, USD). Rate: Bank of Canada daily USD/CAD.
// Images and set names: Riot's own card gallery. No dependencies: Node 20+. Run: node singles-data.js
"use strict";
const fs = require("fs"), path = require("path");
const CAT = 89; // TCGplayer category: Riftbound
const OUT = path.join(__dirname, "docs", "singles", "data", "riftbound.json");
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
  const data = { prices: updated.trim(), rate: { usdcad, date: obs.d }, sets: SETS, cards };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${cards.length} cards, ${cards.filter(c => c.img).length} with Riot images, USD/CAD ${usdcad} (${obs.d})`);
}
main().catch(e => { console.error(e); process.exit(1); });
