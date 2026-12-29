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

// Item page: sale price, stock bar, sold-out boxes with packs left, and names escaped.
const { productPage } = require("./build.js");
const item = { name: "Riftbound <b> EB-03", slug: "x", game: "Riftbound", price: 100, sale: 70, qty: 0, full: 4, packs: 5, packPrice: 9.99, perBox: 20, deal: "3 for $25" };
const html = productPage(item, null, [items[1]], {});
assert.ok(html.includes("Save $30<") && html.includes("$70<sup>.00</sup>") && html.includes("Boxes sold out") && html.includes("Packs going fast") && html.includes("3 for $25"));
assert.ok(!html.includes("Riftbound <b>") && html.includes('<span class="nw">EB-03</span>') && html.includes('href="/sleeves/"'));
console.log("ok 4");

// Cards to restock on the owner's All vendors tab (docs/singles/app.js).
const appJs = require("fs").readFileSync(require("path").join(__dirname, "docs/singles/app.js"), "utf8").replace(/\r/g, "");
const missedCards = new Function(appJs.match(/^const haveOf = .*$/m)[0] + appJs.match(/^function missedCards[^]*?^}/m)[0] + "return missedCards")();
const ask = (nickname, ...lines) => ({ nickname, lines: lines.map(([id, qty, have, dropped]) => ({ id, ver: "N", qty, have, dropped, bring: true })) });
assert.deepStrictEqual(missedCards([ask("Ana", [1, 3, 1], [2, 9, 0]), ask(" ana ", [1, 3, 0]), ask("constructor", [1, 1, 0]), ask("Bo", [3, 2, null], [4, 2, 0, true], [5, 1, 1])]).map(m => [m.id, m.players, m.copies]),
  [[1, 2, 4], [2, 1, 9]]); // asked twice counts once; not counted yet, removed by the player and in stock don't count
console.log("ok missed cards");

// Flicking a singles card: which throws reach the request box (docs/singles/flick.js).
import("data:text/javascript," + encodeURIComponent(require("fs").readFileSync(require("path").join(__dirname, "docs/singles/flick.js"), "utf8"))).then(({ lands, banked, turned, power }) => {
  const box = { left: 900, right: 1200, top: 100, bottom: 900 }, bar = { left: 0, right: 375, top: 750, bottom: 812 };
  assert.ok(lands(170, 240, 2000, 0, box, 900) && lands(170, 700, 2000, -200, box, 900) && lands(100, 300, 50, 1200, bar, 812)); // good throws, computer and phone
  for (const [vx, vy] of [[700, 0], [-2000, 0], [0, 2000], [900, -3000]]) assert.ok(!lands(170, 240, vx, vy, box, 900)); // slow, away, down, too steep
  for (const vy of [-1500, 100]) assert.ok(!lands(100, 300, 0, vy, bar, 812)); // phone: thrown up, or just let go
  assert.ok(banked(box.left + 50, 300, 2000, box) && banked(100, 600, 1200, bar, true)); // bounced into the box, or came down on the phone bar
  assert.ok(!banked(box.left - 50, 300, 2000, box) && !banked(box.left + 50, 300, 700, box) && !banked(100, 600, 100, bar, true)); // beside it, or only dropped
  const swing = path => path.slice(2).reduce((w, p, i) => w + turned(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1], p[0] - path[i + 1][0], p[1] - path[i + 1][1]), 0);
  const circle = n => Array.from({ length: n * 24 }, (_, i) => [80 * Math.cos(i * Math.PI / 12), 80 * Math.sin(i * Math.PI / 12)]);
  assert.ok(power(swing(circle(2))) === 1 && power(swing(circle(2).reverse())) === 1); // two quick circles, either way round, are a full wind-up
  assert.ok(power(swing(circle(.5))) === 0 && power(swing([0, 90, 0, 90, 0, 90, 0].map((x, i) => [x, i * 3]))) === 0); // a curved flick or a shake is not
  console.log("ok flick");
});
