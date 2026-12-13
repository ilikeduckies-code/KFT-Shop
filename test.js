// Self-check for build.js. Run: node test.js
const assert = require("assert");
const { cleanName, slugOf, esc, jsonLd, parseMenu, stockOf } = require("./build.js");

assert.strictEqual(cleanName("POKEMON TCG ELITE TRAINER BOX (10/20/10)"), "Pokemon TCG Elite Trainer Box");
assert.strictEqual(slugOf("Pokémon TCG: Scarlet & Violet – Booster"), "pokemon-tcg-scarlet-violet-booster");
assert.strictEqual(esc(`<img src=x onerror="a">`), "&lt;img src=x onerror=&quot;a&quot;&gt;");
assert.ok(!jsonLd({ n: "</script><script>" }).includes("</script>"));

const col = l => ({ label: l }), cell = v => ({ v });
const table = { cols: ["Item Name", "Rec Sale Price", "Qty", "Pack Price", "Packs", "Packs/Box", "Full Bar", "Combo Deal", "Sale Price"].map(col), rows: [
  { c: [cell("Riftbound Booster Display"), cell(179.99), cell(1), null, null, null, cell(12), cell("$27.99 per 3 Packs"), cell(159.99)] },
  { c: [cell("Free Thing"), cell(0), cell(5)] },          // no price → left out
  { c: [cell("Typo Price"), cell(17999), cell(5)] },      // absurd price → left out
  { c: [cell("Riftbound Booster Display"), cell(179.99), cell(2)] }, // duplicate slug → first wins
  { c: [cell("Sleeves"), cell("$9.99"), cell(0), null, null, null, null, null, cell(12)] }, // sale above price ignored
] };
const items = parseMenu(table);
assert.deepStrictEqual(items.map(i => i.slug), ["riftbound-booster-display", "sleeves"]);
assert.strictEqual(items[0].sale, 159.99);
assert.strictEqual(items[1].sale, null);
assert.strictEqual(items[1].price, 9.99);
assert.strictEqual(stockOf(items[0]).avail, "LimitedAvailability"); // 1 of 12
assert.strictEqual(stockOf(items[1]).avail, "OutOfStock");
console.log("ok");

const { titleName, groupOf, GAME_PAGES } = require("./build.js");
assert.strictEqual(titleName("Riftbound - League of Legends TCG - Vendetta - Booster Display"), "Riftbound Vendetta Booster Box");
for (const n of ["Sleeves: Eclipse", "One Piece CG", "Pokemon Tin", "Riftbound X", "MTG Playmat", "Gundam", "Yu-Gi-Oh", "Lorcana", "Azul"]) assert.ok(GAME_PAGES[groupOf(n)], "no game page for " + n);
console.log("ok 2");
const { inGame } = require("./build.js");
const mat = { name: "Playmat: Riftbound Radiance", game: groupOf("Playmat: Riftbound Radiance") };
assert.ok(mat.game === "Accessories" && inGame(mat, "Riftbound") && inGame(mat, "Accessories") && !inGame(mat, "Pokémon"));
console.log("ok 3");
