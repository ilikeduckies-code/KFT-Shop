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
const countLate = new Function(appJs.match(/^const calgaryDay = .*$/m)[0] + "\n" + appJs.match(/^const countDue = [^]*?^const countLate = .*$/m)[0] + "\nreturn countLate")();
const night = new Date("2026-12-29T05:30Z"), due = (event, confirm = null, status = "open", created = "2026-12-20T18:00Z", moved = 0) => countLate({ event, confirm, status, created, moved }, night); // 11:30 p.m. on the 28th in Calgary
assert.deepStrictEqual([due("2026-12-28"), due("2026-12-29"), due("2026-12-30"), due("2026-12-27"), due("2026-12-29", "asked"), due("2026-12-29", "yes"), due("2026-12-29", null, "cancelled")], [true, true, false, false, false, false, false]);
assert.deepStrictEqual([due("2026-12-29", null, "open", "2026-12-28T05:30Z"), due("2026-12-29", null, "open", "2026-12-28T05:31Z"), due("2026-12-29", null, "open", undefined, 1)], [true, false, false]); // a full day to answer, and a moved request is never late
const confirmTimes = new Function(appJs.match(/^function confirmTimes[^]*?^}/m)[0] + "return confirmTimes")();
const took = (created, countedAt, x = {}) => ({ event: "2027-01-05", status: "open", created, countedAt, ...x }), sent = "2027-01-01T18:00Z", timed = rs => Object.values(confirmTimes(rs, new Date("2027-01-05T07:00Z")));
assert.deepStrictEqual(timed([]), [0, null, 0, 0]);
assert.deepStrictEqual(timed([took(sent, "2027-01-02T18:00Z"), took(sent, "2027-01-05T06:00Z"), took(sent, "2027-01-05T06:01Z"), took(sent, null)]).slice(2), [4, 2]); // up to midnight before pickup day is on time; later or never isn't
assert.deepStrictEqual(timed([took("2027-01-04T07:00Z", "2027-01-05T07:00Z"), took(sent, "2027-01-01T20:00Z", { moved: 1 }), took(sent, null, { event: "2027-01-12" }), took(sent, null, { status: "cancelled", closed: "2027-01-02T00:00Z" })]), [2, 13, 0, 0]); // short notice, moved, not due and closed early aren't judged
console.log("ok missed cards");

// The shadow a singles card casts when another one glows (docs/singles/charge.js).
import("data:text/javascript," + encodeURIComponent(require("fs").readFileSync(require("path").join(__dirname, "docs/singles/charge.js"), "utf8"))).then(({ shade, stage }) => {
  assert.deepEqual([0, .1, .4, .69, .7, 1].map(stage), [0, 1, 2, 2, 3, 3]);
  const s = shade({ left: 100, top: 100, right: 200, bottom: 200 }, 0, 150, .5), xs = s.map(p => p[0]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), s.length], [100, 300, 6]); // only away from the light
  assert.equal(shade({ left: -10, top: -10, right: 10, bottom: 10 }, 0, 0, .5).length, 4); // light right above: a ring all round
  console.log("ok charge");
}).catch(e => { console.error(e); process.exit(1); });
// Flicking a singles card: which throws reach the request box (docs/singles/flick.js).
import("data:text/javascript," + encodeURIComponent(require("fs").readFileSync(require("path").join(__dirname, "docs/singles/flick.js"), "utf8"))).then(({ lands, banked, turned, power, heat }) => {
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
  assert.ok(heat(swing(circle(.5))) === 0 && heat(12) === .5 && heat(-20) === 1); // full throw power is only halfway up the glow
  console.log("ok flick");
});
