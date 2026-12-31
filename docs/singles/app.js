// KFT Singles: shared code for every page (cards, prices, buy offers, deck parsing, storage).
"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = n => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2);
const VER = { N: "Normal", F: "Foil" };

/* ---------- Event nights ---------- */
// Riftbound game nights, [{ iso, time }], from the official event page. singles-data.js refreshes the file every 3 hours; loadCards reads it.
let EVENTS = [];
const NO_PICKUP = ["2026-12-25", "2027-01-01"]; // no pickups or game nights on these dates
const PLACE = "Kung Fu Tea Huntington, 564 64 Ave NE, Calgary";
const calgaryDay = (now = new Date(), plus = 0) => new Date(+now - 6 * 36e5 + plus * 864e5).toISOString().slice(0, 10); // Alberta is UTC-6 all year
const dayOf = iso => new Date(iso + "T12:00");
// Next n event dates, up to the 60 days place_order takes. Same-day cutoff: a request made on an event day goes to the following event.
const nextEvents = (n = 4, now = new Date()) => EVENTS.filter(e => e.iso > calgaryDay(now) && e.iso < calgaryDay(now, 60) && !NO_PICKUP.includes(e.iso)).slice(0, n).map(e => ({ ...e, date: dayOf(e.iso) }));
const nightText = iso => { const e = EVENTS.find(e => e.iso === iso); return fmtDate(dayOf(iso)) + (e ? ", " + e.time : ""); };
// Fills the pickup list, with the vendor's away days greyed out. Keeps the day already picked if it's still open.
function fillNights(v, days, note = "") {
  const el = $("#event"), was = el.value, off = days.filter(p => v && v.away.includes(p.iso));
  el.innerHTML = (off.length < days.length ? "" : '<option value="">No open days right now</option>') + days.map(p => { const gone = off.includes(p);
    return `<option value="${p.iso}"${gone ? " disabled" : p.iso === was ? " selected" : ""}>${fmtDate(p.date)}${p.time ? ", " + p.time : ""}${gone ? " (vendor away)" : ""}</option>`; }).join("");
  $("#eventNote").textContent = note + (off.length ? ` ${v.name} can't make it on ${off.map(p => fmtDate(p.date)).join(" or ")}.` : "");
}
// Older requests could pick another day and time on the form; now players agree on one with the vendor.
const fmtTime = t => `${t.split(":")[0] - 12}:${t.split(":")[1]} p.m.`;
const pickupText = o => o.otherDay && o.time ? `${fmtDate(new Date(o.event + "T12:00"))}, ${fmtTime(o.time)}` : null;
const fmtDate = d => d.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });

/* ---------- Cards and prices ---------- */
let DATA = null, BYID = {};
async function loadCards() {
  if (DATA) return DATA;
  const [r, nights] = await Promise.all([fetch("data/riftbound.json"), fetch("data/events.json").then(x => x.json()).catch(e => (console.error(e), []))]);
  EVENTS = nights;
  if (!r.ok) throw new Error("card data " + r.status);
  DATA = await r.json();
  for (const c of DATA.cards) { BYID[c.id] = c; c._s = (c.n + " " + c.v + " " + c.s + " " + c.no + " " + (DATA.sets[c.s] || "")).toLowerCase(); }
  return DATA;
}
const card = id => BYID[id];
const versionsOf = c => ["N", "F"].filter(v => v in c.usd);
// Market price in CAD: TCGplayer market price (USD) × Bank of Canada USD/CAD, rounded to the cent. null = no recent sales.
function cadOf(c, ver) { const u = c && c.usd[ver]; return u == null ? null : Math.round(u * DATA.rate.usdcad * 100) / 100; }
const rateLine = () => `US$1 = C$${DATA.rate.usdcad.toFixed(4)} (Bank of Canada, ${DATA.rate.date})`;
function priceMath(c, ver) { return c.usd[ver] == null ? "No recent sales, so no market price" : `${money(cadOf(c, ver))} CAD: TCGplayer market price at the Bank of Canada rate`; }
const imgOf = (c, w = 300) => !c || !c.img ? null : /^tcg-\d+$/.test(c.img) ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.img.slice(4)}_in_${w > 200 ? "1000x1000" : "400x400"}.jpg`
  : `https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/${c.img}.png?accountingTag=RB&fm=webp&q=80&w=${w}`;
const haveOf = l => l.dropped ? 0 : l.have ?? (l.bring === false ? 0 : l.qty);
// Open cards: what the first vendor doesn't have goes to the others as offers (see winner). A won offer is its own order with `parent`, called a claim;
// each of its lines points back with `of`. A card the player turned down stays closed; one the vendor put back opens again.
const claimedOf = (l, claims) => (claims || []).reduce((n, o) => n + o.lines.reduce((m, x) => m + (x.of !== l.n ? 0 : x.dropped ? x.qty : haveOf(x)), 0), 0);
const openOf = (l, claims) => l.dropped ? 0 : Math.max(0, l.qty - haveOf(l) - claimedOf(l, claims));
const claimsOpen = (o, now = new Date()) => o.kind === "request" && !!o.share && !o.parent && !!o.confirm && !o.otherDay && ["open", "unfilled"].includes(o.status) && now < new Date(o.event + "T18:00Z"); // until noon in Calgary on pickup day
// Who gets the open cards. An offer for all of them wins at once. Otherwise offers wait until `ends`, then the one with the most cards wins.
// Ties go to the earlier offer. offers: [{ vendorId, at, lines: { n: qty } }], open: { n: qty still open }.
const OFFER_WAIT = 12 * 36e5;
const offerSize = (f, open) => Object.entries(open).reduce((n, [k, q]) => n + Math.min(q, f.lines[k] || 0), 0);
function winner(offers, open, ends, now = new Date()) {
  const all = Object.values(open).reduce((a, b) => a + b, 0), best = offers.map(f => ({ f, n: offerSize(f, open) })).filter(x => x.n).sort((a, b) => b.n - a.n || a.f.at.localeCompare(b.f.at))[0];
  return best && (best.n === all || now >= new Date(ends)) ? best.f : null;
}
// A lost offer stays on the vendor's page for 3 days, or until the pickup day is over if that's sooner.
const lostShown = (x, event, now = new Date()) => now - new Date(x.at) < 3 * 864e5 && event >= calgaryDay(now);
// Pickup is today or tomorrow and the vendor hasn't confirmed their count. A card left blank on a confirmed request means they have it.
const countDue = (r, now = new Date()) => r.status === "open" && !r.confirm && r.event >= calgaryDay(now) && r.event <= calgaryDay(now, 1);
// Late only once the vendor has had a full day. A moved request is never late: the move clears their count, and we don't save when it happened.
const countLate = (r, now = new Date()) => countDue(r, now) && !r.moved && now - new Date(r.created) >= 864e5;
// How long a vendor usually takes to first confirm (the middle value, in hours), and how often that was by the day before pickup.
// On time leaves out moved requests, ones sent with less than a full day to answer, and ones that closed or aren't due yet with no confirm.
function confirmTimes(reqs, now = new Date()) {
  reqs = reqs.filter(r => !r.parent); // a claim is counted the moment it's made
  const hours = reqs.filter(r => r.countedAt).map(r => (new Date(r.countedAt) - new Date(r.created)) / 36e5).sort((a, b) => a - b), m = hours.length >> 1;
  const judged = reqs.filter(r => { const due = new Date(r.event + "T06:00Z"); // midnight in Calgary as pickup day starts
    return !r.moved && due - new Date(r.created) >= 864e5 && (r.countedAt || (r.status === "open" ? now : r.closed ? new Date(r.closed) : 0) > due); });
  return { n: hours.length, middle: hours.length ? (hours.length % 2 ? hours[m] : (hours[m - 1] + hours[m]) / 2) : null,
    judged: judged.length, onTime: judged.filter(r => r.countedAt && new Date(r.countedAt) <= new Date(r.event + "T06:00Z")).length };
}
// Cards vendors didn't have, most players first. A player counts once per card, at their biggest gap, so asking again doesn't count twice.
function missedCards(reqs) {
  const all = new Map();
  for (const r of reqs) for (const l of r.lines) {
    const n = l.dropped ? 0 : l.qty - haveOf(l), k = l.id + l.ver, who = r.nickname.trim().toLowerCase();
    if (n <= 0) continue;
    if (!all.has(k)) all.set(k, { id: l.id, ver: l.ver, by: new Map() });
    const by = all.get(k).by; by.set(who, Math.max(by.get(who) || 0, n));
  }
  return [...all.values()].map(({ id, ver, by }) => ({ id, ver, players: by.size, copies: [...by.values()].reduce((a, b) => a + b) })).sort((a, b) => b.players - a.players || b.copies - a.copies);
}
const DISCORD = "https://discord.gg/ZrfxZWkZ9J";
// A request line's price now: a firm price stays put, a market price follows the market.
const lineNow = (l, min) => l.firm ? l.est : atLeast(cadOf(card(l.id), l.ver), min);
// A vendor's minimum lifts a cheaper market price. No market price stays "No price", and firm prices are left alone.
const atLeast = (p, min) => p == null ? p : Math.max(p, min || 0);
// A vendor's showcase: the cards they added or imported, each with a firm price or null (market).
const showcaseOf = (vid, stock) => (stock || []).filter(r => r.added && card(r.id));
// "Save your code" box: no accounts, so the code is the only way back to a request.
function keepCodeHTML(code, kind) {
  const url = location.origin + location.pathname.replace(/[^/]*$/, "") + "status.html?code=" + code;
  return `<div class="keep"><b>Save your code: ${code}</b>
    <p>There are no accounts, so this code is the only way back to your ${kind === "request" ? "request" : "offer"}. Screenshot it or bookmark the link.</p>
    <p class="keeplink"><a href="status.html?code=${code}">${url.replace(/^https?:\/\//, "")}</a> <button type="button" class="btn ghost small" data-copy="${url}">Copy link</button></p>
    ${kind === "request" ? `<p><b>Check back the day before pickup.</b><br>Once the vendor confirms how many cards they have, your request page shows it. Confirm pickup there, or remove cards or cancel.</p>` : ""}</div>`;
}
// Calendar buttons, since the site sends no reminders. Times have no zone on purpose: 6:30 p.m. stays 6:30 p.m. on any phone. The code stays out, as calendars get shared.
function calLinks(o) {
  const e = EVENTS.find(e => e.iso === o.event), m = /^(\d+):(\d\d) ([ap])/.exec(e ? e.time : ""), t = o.otherDay && o.time ? o.time : m ? String(m[1] % 12 + (m[3] === "p" ? 12 : 0)).padStart(2, "0") + ":" + m[2] : null;
  const day = o.event.replace(/-/g, ""), next = calgaryDay(new Date(o.event + "T18:00Z"), 1).replace(/-/g, ""), hm = t && t.replace(":", "");
  const from = t ? `${day}T${hm}00` : day, to = t ? `${day}T${String(+hm.slice(0, 2) + 1).padStart(2, "0")}${hm.slice(2)}00` : next; // no time known: an all-day entry
  const who = o.vendor || "the vendor", title = o.kind === "sell" ? `Sell Riftbound cards to ${who}` : `Pick up Riftbound cards from ${who}`, link = "https://shop.kungfuteacalgary.ca/singles/status.html";
  const text = `Check your request the day before: ${link}`, ics = s => s.replace(/[\r\n]+/g, " ").replace(/[\\;,]/g, "\\$&"), T = t ? "" : ";VALUE=DATE";
  return { google: "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${from}/${to}`, location: PLACE, details: text }),
    ics: ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KFTCG Singles//EN", "BEGIN:VEVENT", `UID:${Math.random().toString(36).slice(2)}@kftcg-singles`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`,
      `DTSTART${T}:${from}`, `DTEND${T}:${to}`, `SUMMARY:${ics(title)}`, `LOCATION:${ics(PLACE)}`, `DESCRIPTION:${ics(text)}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${ics(title)}`, "TRIGGER:-P1D", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n") };
}
function calHTML(o) {
  const c = calLinks(o);
  return `<div class="keep"><b>Add it to your calendar</b><p>We don't send reminders, so this saves the night for you.</p>
    <div class="askrow"><a class="btn ghost small" href="${esc(c.google)}" target="_blank" rel="noopener">Google Calendar</a><a class="btn ghost small" href="data:text/calendar;charset=utf-8,${encodeURIComponent(c.ics)}" download="kftcg-singles-pickup.ics">Apple or Outlook</a></div></div>`;
}
const discordHTML = () => `<p class="dnote">Want to hear what's in stock and when vendors are coming? <a href="${DISCORD}" target="_blank" rel="noopener">Join the KFT Discord</a>.</p>`;
// Ways to talk to a vendor: the KFT Discord, plus the vendor's own socials that take messages. Keys match orders.contact (singles/contact.sql).
const contactsOf = v => [["discord", "Discord", DISCORD], ...SOCIALS.filter(([k]) => ["instagram", "facebook", "x", "tiktok"].includes(k) && SOCIAL_OK.test((v.socials || {})[k] || "")).map(([k, t]) => [k, t, v.socials[k]])];
const contactName = k => k === "discord" ? "Discord" : (SOCIALS.find(s => s[0] === k) || [])[1];
// "Message the vendor" box: the player starts the chat with their code, so we never ask for a username.
function contactHTML(code, kind, vendor, picked) {
  const what = kind === "request" ? "request" : "offer", ways = contactsOf(vendor).sort((a, b) => (b[0] === picked) - (a[0] === picked));
  return `<div class="keep"><b>Talk to ${esc(vendor.name)} about this ${what}</b>
    <p>${picked === "none" ? "You chose no messages, so this request isn't prioritized. You can still message them any time." : `Send them your code, <b>${code}</b>, so they know which ${what} is yours. Then you can both ask questions and get updates there.`}</p>
    <div class="askrow">${ways.map(([k, t, u], i) => `<a class="btn small${i ? " ghost" : ""}" href="${esc(u)}" target="_blank" rel="noopener nofollow ugc">${k === "discord" ? "Join the KFT Discord" : "Message on " + t}</a>`).join("")}<button type="button" class="btn ghost small" data-copy="${esc(`Hi ${vendor.name}! This is about my KFTCG Singles ${what} ${code}.`)}">Copy a first message</button></div>
    <p class="note">On Discord, join and send ${esc(vendor.name)} a direct message. Don't post your code in a public channel: anyone who has it can change or cancel your ${what}.</p></div>`;
}
document.addEventListener("click", e => { const b = e.target.closest("[data-copy]"); if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => b.textContent = "Copied", () => {}); });
const label = c => c.n + (c.v ? ` (${c.v})` : "");
const setLine = c => `${DATA.sets[c.s] || c.s} · ${c.no} · ${c.r}`;
const isRune = c => /rune/i.test(c.t);
// Search: every word must appear. Cheaper printings and base art first.
function search(q, set = "") {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let list = DATA.cards.filter(c => (!set || c.s === set) && words.every(w => c._s.includes(w)));
  return list.sort((a, b) => (a.v ? 1 : 0) - (b.v ? 1 : 0) || a.n.localeCompare(b.n) || a.no.localeCompare(b.no));
}
// Battlefields are printed landscape; Riot's file name ends in its size, e.g. "-1039x744".
const isLand = c => { const m = c && c.img && c.img.match(/-(\d+)x(\d+)$/); return !!m && +m[1] > +m[2]; };
function faceHTML(c, w = 300) {
  const u = imgOf(c, w);
  return `<div class="face${isLand(c) ? " land" : ""}">${u ? `<img loading="lazy" src="${u}" alt="${esc(label(c))}">` : `<span class="noimg">${esc(label(c))}</span>`}</div>`;
}

/* ---------- Deck lists and deck codes ---------- */
const MAIN_SETS = ["OGN", "SFD", "UNL", "VEN", "RAD", "OGS", "LGC"];
// One name can have many printings: pick the plain one from a main set (what a deck builder means).
function baseByName(name) {
  const n = name.toLowerCase().trim();
  const hits = DATA.cards.filter(c => c.n.toLowerCase() === n);
  return hits.sort((a, b) => (a.v ? 1 : 0) - (b.v ? 1 : 0) || (MAIN_SETS.indexOf(a.s) + 1 || 99) - (MAIN_SETS.indexOf(b.s) + 1 || 99))[0] || null;
}
function byKey(k) { return DATA.cards.filter(c => c.k === k).sort((a, b) => (MAIN_SETS.includes(a.s) ? 0 : 1) - (MAIN_SETS.includes(b.s) ? 0 : 1))[0] || null; }
/* Deck codes (format 1, versions 1-4). Riftatlas counts the chosen champion in the single-copy group total
   but stores it in the champion slot, so a strict read fails; we retry with that count lowered by one. */
const DC_SETS = ["OGN", "OGS", "ARC", "SFD", "UNL", "VEN", "RAD", "LGC"], DC_VARS = ["", "a", "s", "b"];
function b32(s) { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0; const out = [];
  for (const ch of s) { val = ((val << 5) | A.indexOf(ch)) & 0xffff; bits += 5; if (bits >= 8) { out.push((val >> (bits - 8)) & 255); bits -= 8; } } return out; }
function readDeckCode(code, quirk) {
  const b = b32(code), ver = b[0] & 15; let p = 1;
  if ((b[0] >> 4) !== 1 || ver < 1 || ver > 4) throw new Error("version");
  const vi = () => { let r = 0, s = 0, x; do { if (p >= b.length) throw new Error("short"); x = b[p++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return r; };
  const num = () => { let rune = 0; if (ver >= 4) rune = b[p++]; const n = vi(); return rune === 1 ? "R" + String(n).padStart(2, "0") : String(n).padStart(3, "0"); };
  const ref = () => { const set = DC_SETS[b[p++]], v = DC_VARS[b[p++]]; if (!set || v == null) throw new Error("card"); return set + "-" + num() + v; };
  const section = (max, isMain) => { const out = [];
    for (let c = max; c >= 1; c--) { let groups = vi(); if (quirk && isMain && c === 1) groups--;
      for (let g = 0; g < groups; g++) { const n = vi(), set = DC_SETS[b[p++]], v = DC_VARS[b[p++]]; if (!set || v == null) throw new Error("card");
        for (let j = 0; j < n; j++) out.push({ code: set + "-" + num() + v, qty: c }); } }
    return out; };
  const deck = { main: section(12, true), side: ver >= 2 ? section(3, false) : [], champion: null };
  if (ver >= 3 && b[p++] === 1) deck.champion = ref();
  if (p < b.length - 1) throw new Error("leftover");
  return deck;
}
function decodeDeckCode(code) { try { return readDeckCode(code, false); } catch (e) { return readDeckCode(code, true); } }
// Returns { lines:[{c, qty}], unknown:[text], skipped:n }
function parseDeck(text, { skipRunes = true, side = false } = {}) {
  const t = text.trim(), lines = [], unknown = []; let skipped = 0;
  const add = (c, qty, raw) => { if (!c) return unknown.push(raw); if (skipRunes && isRune(c)) { skipped++; return; } const l = lines.find(x => x.c === c); l ? l.qty += qty : lines.push({ c, qty }); };
  if (/^[A-Z2-7]{16,}$/.test(t)) {
    const d = decodeDeckCode(t); // throws on a bad code
    d.main.forEach(l => add(byKey(l.code.toUpperCase()), l.qty, l.code));
    if (d.champion) add(byKey(d.champion.toUpperCase()), 1, d.champion);
    if (side) d.side.forEach(l => add(byKey(l.code.toUpperCase()), l.qty, l.code));
    return { lines, unknown, skipped };
  }
  let inSide = false;
  for (const raw of t.split(/\n/)) {
    const s = raw.trim(); if (!s) continue;
    if (/^(sideboard|side deck)/i.test(s)) { inSide = true; continue; }
    if (/^[A-Za-z ]+:$/.test(s)) continue; // section headings like "Main Deck:"
    if (inSide && !side) continue;
    const m = s.match(/^(\d+)\s*x?\s+(.+)$/i); if (!m) { unknown.push(s); continue; }
    const name = m[2].replace(/\s*\(.*\)\s*$/, "").trim(), codeM = m[2].match(/\b([A-Z]{2,3})-?(\d{3}[a-z]?)\b/);
    add((codeM && byKey(codeM[1] + "-" + codeM[2].toUpperCase())) || baseByName(name), +m[1], s);
  }
  return { lines, unknown, skipped };
}

/* ---------- Vendor buy prices ---------- */
// A vendor pays: (1) its buy list price for that exact card, else (2) the first of its rules that matches.
// pay = { type: "pct", value: 60 } means 60% of the CAD market price; { type: "flat", value: 0.5 } means $0.50 each.
function applyPay(pay, mkt) {
  if (!pay) return null;
  if (pay.type === "flat") return Math.round(pay.value * 100) / 100;
  return mkt == null ? null : Math.round(mkt * pay.value) / 100;
}
// Vendor socials: [key, label, base for a bare handle]. The database only accepts https links under these keys (singles/socials.sql).
const SOCIALS = [["instagram", "Instagram", "https://instagram.com/"], ["tiktok", "TikTok", "https://tiktok.com/@"], ["youtube", "YouTube", "https://youtube.com/@"], ["facebook", "Facebook", "https://facebook.com/"],
  ["x", "X", "https://x.com/"], ["twitch", "Twitch", "https://twitch.tv/"], ["discord", "Discord", "https://discord.gg/"], ["website", "Website", ""]];
const SOCIAL_OK = /^https:\/\/[^\s<>"'`]{4,200}$/;
// "@name", "name", "instagram.com/name" or a full link -> an https link, or "" if it can't be one.
const socialURL = (k, s) => { s = (s || "").trim(); if (!s || /^[a-z][\w+.-]*:(?!\/\/)/i.test(s) && !/^https?:/i.test(s)) return ""; const base = (SOCIALS.find(x => x[0] === k) || [])[2];
  const u = /^https?:\/\//i.test(s) ? s.replace(/^http:/i, "https:") : /\./.test(s) || !base ? "https://" + s.replace(/^\/+/, "") : base + s.replace(/^@/, "");
  return SOCIAL_OK.test(u) ? u : ""; };
// Brand icons from Simple Icons (CC0, simpleicons.org), 24x24; website is a plain globe.
const SOCIAL_ICONS = {
  instagram: '<path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/>',
  tiktok: '<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>',
  youtube: '<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>',
  facebook: '<path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/>',
  x: '<path d="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"/>',
  twitch: '<path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/>',
  discord: '<path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/>',
  website: '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/></g>'
};
const socialsHTML = v => { const ls = SOCIALS.filter(([k]) => SOCIAL_OK.test((v.socials || {})[k] || ""));
  return ls.length ? `<p class="socials">${ls.map(([k, t]) => `<a href="${esc(v.socials[k])}" target="_blank" rel="noopener nofollow ugc" aria-label="${t}" title="${t}"><svg viewBox="0 0 24 24" aria-hidden="true">${SOCIAL_ICONS[k]}</svg></a>`).join("")}</p>` : ""; };
const payText = p => p.type === "pct" ? `${p.value}% of market` : `${money(p.value)} each`;
function ruleMatches(rule, c, ver, mkt) {
  const w = rule.when || {};
  if (c === "bulk") return w.maxPrice != null && w.maxPrice <= 1 && !(w.sets || []).length && !(w.rarities || []).length && rule.pay.type === "flat";
  if (w.sets && w.sets.length && !w.sets.includes(c.s)) return false;
  if (w.rarities && w.rarities.length && !w.rarities.includes(c.r)) return false;
  if (w.versions && w.versions.length && !w.versions.includes(ver)) return false;
  if (w.minPrice != null && (mkt == null || mkt < w.minPrice)) return false;
  if (w.maxPrice != null && (mkt == null || mkt >= w.maxPrice)) return false;
  return true;
}
// lines: [{c, ver, qty}] where c may be "bulk" (a counted pile of cards each under $1). Returns lines with offer info.
function offers(vendor, lines) {
  const inList = l => l.c !== "bulk" && vendor.buyList.items.find(i => i.cardId === l.c.id && (i.ver === l.ver || i.ver === "*"));
  const rules = (vendor.rules || []).filter(r => r.on !== false);
  // Minimum quantities count every card in this offer that the rule covers.
  const count = rules.map(r => lines.reduce((n, l) => n + (!inList(l) && ruleMatches(r, l.c, l.ver, l.c === "bulk" ? null : cadOf(l.c, l.ver)) ? l.qty : 0), 0));
  return lines.map(l => {
    const mkt = l.c === "bulk" ? null : cadOf(l.c, l.ver), item = inList(l);
    if (item) { const pay = item.pay || vendor.buyList.defaultPay, each = applyPay(pay, mkt);
      return { ...l, mkt, each, firm: pay.type === "flat", why: each == null ? "On the buy list, but no market price to work from" : `Buy list: ${payText(pay)}` }; }
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      if (!ruleMatches(r, l.c, l.ver, mkt)) continue;
      if (count[i] < (r.minQty || 1)) continue;
      const each = applyPay(r.pay, mkt);
      // firm: a flat $ each doesn't move with the market; bulk is still counted at the table.
      if (each != null) return { ...l, mkt, each, firm: r.pay.type === "flat" && l.c !== "bulk", why: `${r.name}: ${payText(r.pay)}${r.minQty > 1 ? `, ${r.minQty}+ cards` : ""}` };
    }
    const close = rules.find((r, i) => ruleMatches(r, l.c, l.ver, mkt) && count[i] < (r.minQty || 1));
    return { ...l, mkt, each: null, why: close ? `${close.name} needs ${close.minQty}+ cards (you have ${count[rules.indexOf(close)]})` : "Not buying this card right now" };
  });
}

/* ---------- Storage ----------
   One API for every page. With config.js filled in it talks to Supabase (schema in kft-shop/singles/schema.sql);
   without it, it runs as a preview that saves in this browser only. */
const CFG = window.SINGLES_CONFIG || {};
const LIVE = !!(CFG.url && CFG.anonKey);
const SEED_VENDOR = () => ({
  id: "j3", name: "J3Origins", blurb: "Riftbound singles every week. High-end binders (cards over about $5) at every game night.",
  notify: ["discord"], buying: true,
  terms: { text: "I check every card at the table. Near mint and lightly played only. Paid on the spot.", pays: "Cash or e-transfer", condition: "Near mint or lightly played" },
  buyList: { defaultPay: { type: "pct", value: 55 }, items: [] },
  rules: [
    { id: "r1", name: "Bulk", on: true, when: { maxPrice: 1 }, minQty: 500, pay: { type: "flat", value: 0.01 } },
    { id: "r2", name: "Cards $10 and up", on: true, when: { minPrice: 10 }, minQty: 1, pay: { type: "pct", value: 65 } },
    { id: "r3", name: "Cards $2 to $10", on: true, when: { minPrice: 2, maxPrice: 10 }, minQty: 1, pay: { type: "pct", value: 50 } },
  ],
});
const SEED = () => ({ vendors: [SEED_VENDOR()], orders: [] }); // kept for selfCheck
function newCode(prefix) { const A = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; let s = ""; for (const n of crypto.getRandomValues(new Uint32Array(6))) s += A[n % A.length]; return prefix + "-" + s; }

// Preview: everything in localStorage.
const DEMO = (() => {
  const KEY = "kftSingles.v2", SESS = "kftSingles.vendor";
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)) || SEED(); } catch (e) { return SEED(); } };
  const put = d => localStorage.setItem(KEY, JSON.stringify(d));
  const byCode = (d, c) => d.orders.find(o => o.code === String(c).toUpperCase().trim());
  // Same as ask_player: short cards go on the vendor's Out of stock list, once per count.
  const listOut = (d, o) => o.parent || o.lines.filter(l => l.id !== "bulk" && !l.dropped && haveOf(l) < l.qty && (!o.confirm || !l.listed)).forEach(l => { l.listed = true;
    const s = (d.stock = d.stock || []).find(s => s.vendorId === o.vendorId && s.id === l.id && s.ver === l.ver); s ? s.out = true : d.stock.push({ vendorId: o.vendorId, id: l.id, ver: l.ver, added: false, price: null, out: true }); });
  const claimsOn = (d, o) => d.orders.filter(x => x.parent === o.code);
  const live = o => o.lines.some(l => !l.dropped && !l.released);
  const openMap = (d, o) => Object.fromEntries(o.lines.map(l => [l.n, openOf(l, claimsOn(d, o))]).filter(x => x[1]));
  // Turns a won offer into the vendor's own order, with its own code: the player's code can change or cancel the first vendor's part.
  const award = (d, o, f) => { const v = d.vendors.find(v => v.id === f.vendorId), open = openMap(d, o), now = new Date().toISOString();
    const k = { code: newCode("RB"), parent: o.code, kind: "request", vendorId: v.id, vendor: v.name, nickname: o.nickname, event: o.event, contact: o.contact, minPrice: v.minPrice || null, status: "open", confirm: "asked", askedAt: now, created: now, countedAt: now, lines: [] };
    d.orders.push(k);
    for (const [n, q] of Object.entries(open)) { const got = Math.min(q, f.lines[n] || 0), l = o.lines.find(l => l.n === +n); if (!got) continue;
      const firm = (d.stock || []).find(s => s.vendorId === v.id && s.id === l.id && s.ver === l.ver && s.price != null);
      k.lines.push({ n: k.lines.length + 1, of: l.n, id: l.id, ver: l.ver, qty: got, have: got, bring: true, est: firm ? firm.price : atLeast(cadOf(card(l.id), l.ver), v.minPrice), firm: !!firm }); } };
  // why: "all" or "more" (another vendor had all of the cards, or more of them), "gone" (the player or first vendor changed the request).
  const lose = (o, fs, why, of) => { o.lost = [...(o.lost || []), ...fs.map(f => ({ vendorId: f.vendorId, at: new Date().toISOString(), why, of, event: o.event, lines: o.lines.filter(l => f.lines[l.n]).map(l => ({ id: l.id, ver: l.ver, qty: f.lines[l.n] })) }))]; };
  // Settles finished offers whenever the data is read. After the best offer wins, the next best get what's left of theirs.
  const settled = () => { const d = get(); let moved = false;
    for (const o of d.orders) { if (!(o.offers || []).length) continue;
      if (!o.share || !o.confirm || !["open", "unfilled"].includes(o.status)) { lose(o, o.offers, "gone"); o.offers = []; moved = true; continue; }
      o.offers = o.offers.filter(f => !(d.vendors.find(v => v.id === f.vendorId).away || []).includes(o.event));
      let why = "gone", of;
      for (let f; f = winner(o.offers, openMap(d, o), o.offersEnd);) { const open = openMap(d, o), all = Object.values(open).reduce((a, b) => a + b, 0);
        if (why === "gone") { of = all; why = offerSize(f, open) === all ? "all" : "more"; } // the first winner is the one who beat the rest
        award(d, o, f); o.offers = o.offers.filter(x => x !== f); moved = true; }
      const left = openMap(d, o), out = o.offers.filter(f => !offerSize(f, left));
      if (out.length) { lose(o, out, why, of); o.offers = o.offers.filter(f => !out.includes(f)); moved = true; } }
    if (moved) put(d); return d; };
  return {
    async vendors() { return get().vendors.filter(v => v.active !== false).map(v => ({ away: [], ...v })); },
    async placeOrder(kind, o) { const d = get(), code = newCode(kind === "request" ? "RB" : "SL"); const v = d.vendors.find(x => x.id === o.vendorId);
      d.orders.push({ code, kind, vendorId: o.vendorId, vendor: v.name, nickname: o.nickname, email: o.email || null, event: o.event, otherDay: !!o.otherDay, time: o.otherDay ? o.time : null, contact: o.contact || null, minPrice: kind === "request" ? v.minPrice || null : null, note: o.note || null, share: !!o.share, status: "open", created: new Date().toISOString(),
        lines: o.lines.map((l, i) => ({ n: i + 1, id: l.id, ver: l.ver, qty: l.qty, est: l.est, why: l.why || null, bring: true,
          ...(kind === "request" && (d.stock || []).some(s => s.vendorId === o.vendorId && s.id === l.id && s.ver === l.ver && s.out) ? { have: 0, bring: false } : {}) })) }); put(d); return code; },
    async getOrder(c) { const d = settled(), o = byCode(d, c); return o && !o.parent ? { ...o, offers: undefined, lost: undefined, offersEnd: (o.offers || []).length ? o.offersEnd : null,
      others: claimsOn(d, o).filter(x => x.status !== "released").map(x => { const v = d.vendors.find(v => v.id === x.vendorId); return { code: x.code, vendorId: x.vendorId, vendor: v.name, socials: v.socials, reliable: v.reliable, minPrice: x.minPrice, status: x.status, confirm: x.confirm, vendorNote: x.vendorNote, lines: x.lines }; }), socials: (get().vendors.find(v => v.id === o.vendorId) || {}).socials, reliable: (get().vendors.find(v => v.id === o.vendorId) || {}).reliable, awayDays: (get().vendors.find(v => v.id === o.vendorId) || {}).away || [], away: ((get().vendors.find(v => v.id === o.vendorId) || {}).away || []).includes(o.event), hasEmail: !!o.email, email: undefined } : null; },
    async cancel(c) { const d = get(), o = byCode(d, c); if (!o) return; o.share = false; // ends the whole request, other vendors' cards too
      [o, ...claimsOn(d, o)].filter(x => x.status === "open").forEach(x => { x.status = "cancelled"; x.closed = new Date().toISOString(); }); put(d); },
    async move(c, iso) { const d = get(), o = byCode(d, c); if (o && o.status === "open") { lose(o, o.offers || [], "gone"); o.offers = [];
      Object.assign(o, { event: iso, otherDay: false, time: null, moved: (o.moved || 0) + 1, confirm: null, askedAt: null, repliedAt: null });
      // Claims were for the old night, so those cards open again once the first vendor recounts.
      claimsOn(d, o).filter(x => x.status === "open").forEach(x => { x.lines.forEach(l => { if (!l.dropped) Object.assign(l, { have: 0, bring: false, released: true }); }); Object.assign(x, { status: "cancelled", closed: new Date().toISOString() }); }); put(d); } },
    async forgetEmail(c) { const d = get(), o = byCode(d, c); if (o) { o.email = null; put(d); } },
    async sendLink() { return { preview: true }; },
    async me() { const v = get().vendors.find(v => v.id === sessionStorage.getItem(SESS)); return v ? { away: [], ...v } : null; },
    previewSignIn(id) { sessionStorage.setItem(SESS, id); },
    async signOut() { sessionStorage.removeItem(SESS); },
    async adminVendors() { const d = get(), count = (id, kind) => d.orders.filter(o => o.vendorId === id && o.kind === kind).reduce((n, o) => ({ ...n, [o.status]: (n[o.status] || 0) + 1 }), {});
      return sessionStorage.getItem(SESS) ? d.vendors.map(v => ({ id: v.id, name: v.name, blurb: v.blurb, active: true, buying: v.buying, showcase_only: v.showcaseOnly, min_price: v.minPrice, reliable: v.reliable, away: v.away || [], socials: v.socials, notify: v.notify, terms_text: v.terms.text, terms_pays: v.terms.pays, terms_condition: v.terms.condition,
        discord_set: true, sheet_set: false, signins: [{ email: "vendor@example.com", last: null }], showcase: 0, outs: 0, buy_list: v.buyList.items.length, rules: v.rules.length, created_at: "2026-12-17T12:00:00Z", last_request: null, requests: count(v.id, "request"), sells: count(v.id, "sell"), sold: 0, reqs: d.orders.filter(o => o.vendorId === v.id && o.kind === "request").map(o => ({ ...o, ref: o.code, seeking: claimsOpen(o), offers: (o.offers || []).length })) })) : null; },
    async saveVendor(v) { const d = get(); d.vendors = d.vendors.map(x => x.id === v.id ? v : x); put(d); },
    async myOrders(vid) { const d = settled(); return d.orders.filter(o => o.vendorId === vid).map(o => ({ ...o, email: undefined, lines: o.lines.map(l => ({ ...l, claimed: o.parent ? 0 : claimedOf(l, claimsOn(d, o)) })) })); },
    // What this vendor can offer. No code or nickname: those come with the sale. Other vendors' offers aren't shown.
    async openCards(vid) { const d = settled(), v = d.vendors.find(v => v.id === vid);
      return d.orders.map((o, ref) => ({ ref, event: o.event, o })).filter(({ o }) => claimsOpen(o) && o.vendorId !== vid && !(v.away || []).includes(o.event))
        .map(({ ref, event, o }) => { const f = (o.offers || []).find(f => f.vendorId === vid); return { ref, event, held: f ? o.offersEnd : null, lines: o.lines.map(l => ({ n: l.n, id: l.id, ver: l.ver, want: openOf(l, claimsOn(d, o)), mine: f && f.lines[l.n] || 0 })).filter(l => l.want) }; }).filter(x => x.lines.length).sort((a, b) => a.event.localeCompare(b.event)); },
    // Offers this vendor lost lately. Never says who won.
    async lostOffers(vid) { return settled().orders.flatMap(o => (o.lost || []).filter(x => x.vendorId === vid && lostShown(x, x.event))).sort((a, b) => b.at.localeCompare(a.at)); },
    // lines: { n: how many this vendor has }. All zeros takes the offer back. Answers "won", "held" or "back".
    async offer(vid, ref, lines) { const d = settled(), o = d.orders[ref], v = d.vendors.find(v => v.id === vid), open = o ? openMap(d, o) : {};
      if (!o || !claimsOpen(o) || o.vendorId === vid || (v.away || []).includes(o.event) || !Object.keys(lines).every(n => open[n])) throw new Error("This card isn't open anymore. Another vendor may have it");
      const f = { vendorId: vid, at: new Date().toISOString(), lines: Object.fromEntries(Object.entries(lines).map(([n, q]) => [n, Math.max(0, Math.min(open[n], Math.round(q) || 0))])) }, rest = (o.offers || []).filter(x => x.vendorId !== vid);
      if (!offerSize(f, open)) { o.offers = rest; put(d); return "back"; }
      if (!rest.length && !(o.offers || []).length) o.offersEnd = new Date(Math.min(Date.now() + OFFER_WAIT, new Date(o.event + "T18:00Z"))).toISOString(); // never past noon on pickup day
      o.offers = [...rest, f]; put(d); return settled().orders[ref].offers.some(x => x.vendorId === vid) ? "held" : "won"; },
    async release(c, n) { const d = get(), k = byCode(d, c); Object.assign(k.lines.find(l => l.n === n), { have: 0, bring: false, released: true });
      if (!live(k)) Object.assign(k, { status: "released", closed: new Date().toISOString() }); put(d); },
    async closeOrder(c, status, extra = {}) { const d = get(), o = byCode(d, c); Object.assign(o, extra, { status, closed: new Date().toISOString() }); put(d); },
    async markLine(c, n, bring) { const d = get(), o = byCode(d, c); o.lines.find(l => l.n === n).bring = bring; put(d); },
    async setHave(c, n, have) { const d = get(), l = byCode(d, c).lines.find(l => l.n === n); l.have = have; l.bring = have > 0; put(d); },
    async askPlayer(c) { const d = get(), o = byCode(d, c); listOut(d, o); Object.assign(o, { confirm: "asked", askedAt: new Date().toISOString(), countedAt: o.countedAt || new Date().toISOString(), repliedAt: null }); put(d); },
    async confirmPickup(c) { const d = get(), o = byCode(d, c); if (o) [o, ...claimsOn(d, o)].filter(x => x.status === "open" && x.confirm).forEach(x => Object.assign(x, { confirm: "yes", repliedAt: new Date().toISOString() })); put(d); },
    async addNote(c, note) { const d = get(), o = byCode(d, c); if (o && o.status === "open") o.note = [o.note, `${new Date().toLocaleDateString("en-CA", { month: "short", day: "numeric" })}: ${note.trim()}`].filter(Boolean).join("\n"); put(d); },
    async setVendorNote(c, note) { const d = get(); byCode(d, c).vendorNote = note.trim() || null; put(d); },
    async dropLine(c, n) { const d = get(), o = byCode(d, c); if (o && o.status === "open") { o.lines.find(l => l.n === n).dropped = true; if (o.parent && !live(o)) Object.assign(o, { status: "cancelled", closed: new Date().toISOString() }); } put(d); },
    async noStock(c) { const d = get(), o = byCode(d, c); o.lines.forEach(l => { l.have = 0; l.bring = false; }); listOut(d, o); Object.assign(o, { status: "unfilled", confirm: "asked", countedAt: o.countedAt || new Date().toISOString(), closed: new Date().toISOString() }); put(d); },
    async stock(vid) { return (get().stock || []).filter(r => r.vendorId === vid); },
    async saveStock(rs) { const d = get(); for (const r of [].concat(rs)) { d.stock = (d.stock || []).filter(x => !(x.vendorId === r.vendorId && x.id === r.id && x.ver === r.ver)); d.stock.push(r); } put(d); },
    async delStock(r) { const d = get(); d.stock = (d.stock || []).filter(x => !(x.vendorId === r.vendorId && x.id === r.id && x.ver === r.ver)); put(d); },
  };
})();

// Live: Supabase. The anon key is public by design; row-level security decides what it can do.
const SUPA = (() => {
  let sb = null;
  const client = async () => {
    if (sb) return sb;
    if (!window.supabase) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js"; s.integrity = "sha384-2zrRDgDHSYB/GN3nFW3fsZXoxEhKIr3N2h63Tc6DEOB9JJdFIu8xMJT2Cph/gBil"; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = () => no(new Error("Couldn't load Supabase")); document.head.append(s); });
    return sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, detectSessionInUrl: true } });
  };
  const must = ({ data, error }) => { if (error) throw error; return data; };
  const num = x => x == null ? undefined : +x;
  const toVendor = (v, items, rules) => ({ id: v.id, name: v.name, blurb: v.blurb, collectr: v.collectr || "", socials: v.socials || {}, notify: [].concat(v.notify || []), buying: v.buying, showcaseOnly: !!v.showcase_only, minPrice: v.min_price == null ? null : +v.min_price, reliable: !!v.reliable, away: v.away || [],
    terms: { text: v.terms_text, pays: v.terms_pays, condition: v.terms_condition },
    buyList: { defaultPay: { type: v.default_pay_type, value: +v.default_pay_value }, items: items.filter(i => i.vendor_id === v.id).sort((a, b) => a.position - b.position).map(i => ({ cardId: i.card_id, ver: i.ver, pay: i.pay_type ? { type: i.pay_type, value: +i.pay_value } : null })) },
    rules: rules.filter(r => r.vendor_id === v.id).sort((a, b) => a.position - b.position).map(r => ({ id: r.id, name: r.name, on: r.enabled, minQty: r.min_qty, pay: { type: r.pay_type, value: +r.pay_value },
      when: { minPrice: num(r.min_price), maxPrice: num(r.max_price), sets: r.sets, rarities: r.rarities, versions: r.versions } })) });
  const orderOut = o => ({ code: o.code, kind: o.kind, vendorId: o.vendor_id, nickname: o.nickname, event: o.event_date, otherDay: o.other_day, time: o.pickup_time, contact: o.contact, minPrice: o.min_price == null ? null : +o.min_price, note: o.note, vendorNote: o.vendor_note, moved: o.moved, status: o.status, closed: o.closed_at, created: o.created_at, parent: o.parent, share: o.share, ref: o.open_ref, seeking: o.seeking, offers: o.offers, offersEnd: o.offers_end,
    confirm: o.confirm, askedAt: o.asked_at, countedAt: o.counted_at, repliedAt: o.replied_at, paid: o.paid == null ? null : +o.paid,
    lines: (o.order_lines || []).sort((a, b) => a.n - b.n).map(l => ({ n: l.n, id: l.card_id == null ? "bulk" : l.card_id, ver: l.ver, qty: l.qty, est: l.est == null ? null : +l.est, why: l.why, bring: l.bring, have: l.have, dropped: l.dropped, released: l.released, of: l.of_n, firm: l.firm })) });
  let vid = null;
  return {
    async vendors() { const c = await client();
      const [vs, items, rules] = await Promise.all([c.from("vendors_public").select("*"), c.from("buy_list_items").select("*"), c.from("buy_rules").select("*")]).then(r => r.map(must));
      return vs.map(v => toVendor(v, items, rules)); },
    async placeOrder(kind, o) { const c = await client();
      return must(await c.rpc("place_order", { p_kind: kind, p_vendor: o.vendorId, p_nick: o.nickname, p_email: o.email || "", p_event: o.event, p_other_day: !!o.otherDay, p_time: o.otherDay ? o.time : null, p_contact: o.contact || null, p_note: o.note || null, p_share: !!o.share,
        p_lines: o.lines.map(l => ({ id: l.id === "bulk" ? null : l.id, ver: l.ver, qty: l.qty, est: l.est, why: l.why || null, name: l.name || null })) })); },
    async getOrder(code) { const c = await client(); const o = must(await c.rpc("get_order", { p_code: code })); if (!o) return null;
      const lines = ls => (ls || []).map(l => ({ ...l, id: l.id == null ? "bulk" : l.id, est: l.est == null ? null : +l.est }));
      return { ...o, lines: lines(o.lines), others: (o.others || []).map(x => ({ ...x, lines: lines(x.lines) })) }; },
    async cancel(code) { must(await (await client()).rpc("cancel_order", { p_code: code })); },
    async move(code, iso) { must(await (await client()).rpc("move_order", { p_code: code, p_event: iso })); },
    async forgetEmail(code) { must(await (await client()).rpc("forget_email", { p_code: code })); },
    async sendLink(email) { const c = await client();
      // shouldCreateUser:false: only people Kung Fu Tea already added can sign in.
      must(await c.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } })); return {}; },
    async me() { const c = await client(); const { data: { session } } = await c.auth.getSession(); if (!session) return null;
      const m = must(await c.from("vendor_members").select("vendor_id").eq("user_id", session.user.id)); if (!m.length) return { notVendor: session.user.email };
      vid = m[0].vendor_id;
      const [v, items, rules] = await Promise.all([c.from("vendors").select("id,name,blurb,collectr,socials,notify,buying,showcase_only,min_price,reliable,away,terms_text,terms_pays,terms_condition,default_pay_type,default_pay_value").eq("id", vid).single(),
        c.from("buy_list_items").select("*").eq("vendor_id", vid), c.from("buy_rules").select("*").eq("vendor_id", vid)]).then(r => r.map(must));
      return toVendor(v, items, rules); },
    // Every vendor, for the site owner only: null for anyone else (admin_vendors in singles/admin.sql decides).
    async adminVendors() { const vs = must(await (await client()).rpc("admin_vendors")); return vs && vs.map(v => ({ ...v, reqs: (v.reqs || []).map(orderOut) })); },
    async signOut() { await (await client()).auth.signOut({ scope: "local" }); },
    async signOutEverywhere() { await (await client()).auth.signOut({ scope: "global" }); },
    async saveVendor(v) { const c = await client();
      must(await c.from("vendors").update({ blurb: v.blurb || "", collectr: v.collectr || null, socials: v.socials || {}, notify: v.notify, buying: !!v.buying, showcase_only: !!v.showcaseOnly, min_price: v.minPrice || null, away: v.away, terms_text: v.terms.text, terms_pays: v.terms.pays, terms_condition: v.terms.condition,
        default_pay_type: v.buyList.defaultPay.type, default_pay_value: v.buyList.defaultPay.value || 0 }).eq("id", v.id));
      must(await c.rpc("save_buy_list", { p_vendor: v.id, p_items: v.buyList.items.map((i, n) => ({ card_id: i.cardId, ver: i.ver, pay_type: i.pay ? i.pay.type : null, pay_value: i.pay ? i.pay.value : null, position: n })) }));
      must(await c.rpc("save_rules", { p_vendor: v.id, p_rules: v.rules.map((r, n) => ({ id: r.id, position: n, name: r.name || "Rule", enabled: r.on !== false, min_price: r.when.minPrice ?? null, max_price: r.when.maxPrice ?? null,
        sets: r.when.sets || [], rarities: r.when.rarities || [], versions: r.when.versions || [], min_qty: r.minQty || 1, pay_type: r.pay.type, pay_value: r.pay.value || 0 })) })); },
    async myOrders(id) { const c = await client();
      const [rows, taken] = (await Promise.all([c.from("orders").select("*, order_lines(*)").eq("vendor_id", id).order("created_at", { ascending: false }).limit(500), c.rpc("claimed_lines", { p_vendor: id })])).map(must);
      const by = Object.fromEntries(taken.map(t => [t.code + t.n, t.claimed]));
      return rows.map(orderOut).map(o => ({ ...o, lines: o.lines.map(l => ({ ...l, claimed: by[o.code + l.n] || 0 })) })); },
    // Open cards: the rules are in singles/open.sql.
    async openCards(id) { return must(await (await client()).rpc("open_cards", { p_vendor: id })); },
    async lostOffers(id) { return must(await (await client()).rpc("lost_cards", { p_vendor: id })); },
    async offer(id, ref, lines, ests) { return must(await (await client()).rpc("offer_cards", { p_vendor: id, p_ref: ref, p_lines: lines, p_ests: ests })); },
    async release(code, n) { must(await (await client()).rpc("release_card", { p_code: code, p_n: n })); },
    async closeOrder(code, status, extra = {}) { must(await (await client()).from("orders").update({ status, closed_at: new Date().toISOString(), ...("paid" in extra ? { paid: extra.paid, track_missed: extra.trackMissed } : {}) }).eq("code", code)); },
    async markLine(code, n, bring) { must(await (await client()).from("order_lines").update({ bring }).eq("code", code).eq("n", n)); },
    async setHave(code, n, have) { must(await (await client()).from("order_lines").update({ have, bring: have > 0 }).eq("code", code).eq("n", n)); },
    async askPlayer(code) { must(await (await client()).rpc("ask_player", { p_code: code })); },
    async confirmPickup(code) { must(await (await client()).rpc("confirm_pickup", { p_code: code })); },
    async addNote(code, note) { must(await (await client()).rpc("add_note", { p_code: code, p_note: note })); },
    async setVendorNote(code, note) { must(await (await client()).from("orders").update({ vendor_note: note.trim() || null }).eq("code", code)); },
    async dropLine(code, n) { must(await (await client()).rpc("drop_line", { p_code: code, p_n: n })); },
    async noStock(code) { const c = await client(); must(await c.from("order_lines").update({ have: 0, bring: false }).eq("code", code)); must(await c.rpc("ask_player", { p_code: code })); },
    async stock(vid) { return must(await (await client()).from("vendor_stock").select("*").eq("vendor_id", vid)).map(r => ({ vendorId: r.vendor_id, id: r.card_id, ver: r.ver, added: r.added, out: !!r.out, price: r.price == null ? null : +r.price })); },
    async saveStock(rs) { must(await (await client()).from("vendor_stock").upsert([].concat(rs).map(r => ({ vendor_id: r.vendorId, card_id: r.id, ver: r.ver, added: r.added, out: !!r.out, price: r.price })))); },
    async delStock(r) { must(await (await client()).from("vendor_stock").delete().eq("vendor_id", r.vendorId).eq("card_id", r.id).eq("ver", r.ver)); },
  };
})();
const API = LIVE ? SUPA : DEMO;
const MINE = "kftSingles.mine", CART = "kftSingles.cart";
const myCodes = () => { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch (e) { return []; } };
const rememberCode = c => { try { localStorage.setItem(MINE, JSON.stringify([c, ...myCodes().filter(x => x !== c)].slice(0, 20))); } catch (e) {} };
// Reliable vendors first; showcase-only vendors last, so the default vendor takes any card.
{ const all = API.vendors; API.vendors = async () => (await all()).sort((a, b) => !!a.showcaseOnly - !!b.showcaseOnly || !!b.reliable - !!a.reliable); }
{ const place = API.placeOrder; API.placeOrder = async (k, o) => { const c = await place(k, o); rememberCode(c); return c; }; }
// Plain-language message for a failed call.
const oops = e => (console.error(e), e && /^(Too many|This vendor|This request|This card|No room)/.test(e.message) ? e.message + "." : "Something went wrong" + (e && e.message ? `: ${e.message}` : "") + ". Please try again.");

/* ---------- Add buttons: magnetic pull and a liquid glass fill ---------- */
const FINE = matchMedia("(hover:hover) and (pointer:fine)").matches, CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Buttons inside `root` matching `sel` lean toward the pointer while it's over them.
function magnetic(root, sel) {
  if (!FINE || CALM || !root) return;
  let on = null;
  const inner = b => b.querySelector(".mv") || b; // the label and price move, the button stays put
  const release = () => { if (on) { const m = inner(on); m.classList.remove("pull"); m.style.translate = ""; on = null; } };
  root.addEventListener("pointermove", e => {
    const b = e.target.closest(sel);
    if (b !== on) release();
    if (!b || b.disabled) return;
    on = b; inner(b).classList.add("mag", "pull");
    const r = b.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const cap = (v, m) => Math.max(-m, Math.min(m, v)).toFixed(1);
    inner(b).style.translate = `${cap(dx * .3, 7)}px ${cap(dy * .4, 4)}px`; // a gentle lean that stays inside the button
  });
  root.addEventListener("pointerleave", release);
}
// Pour the glass fill into a button, hold, then drain. Tapping again tops it up.
function pour(b, hold = 500) {
  let q = b.querySelector(".liq"); if (!q) { q = document.createElement("span"); q.className = "liq"; b.prepend(q); }
  clearTimeout(b._drain); clearTimeout(b._light);
  b._light = setTimeout(() => b.classList.add("full"), CALM ? 0 : 240); // text turns white once the level passes it
  const from = getComputedStyle(q).transform;
  q.getAnimations().forEach(a => a.cancel());
  q.animate([{ transform: from === "none" ? "translateY(64%)" : from }, { transform: "translateY(-26%)", offset: .75 }, { transform: "translateY(-22%)" }], // ends with the ripple just above the top edge
    { duration: CALM ? 1 : hold, easing: "cubic-bezier(.33,1,.68,1)", fill: "forwards" });
  b._drain = setTimeout(() => {
    b._light = setTimeout(() => b.classList.remove("full"), CALM ? 0 : 340); // text turns dark once the level is below it
    q.getAnimations().forEach(a => a.cancel());
    q.animate([{ transform: "translateY(-22%)" }, { transform: "translateY(64%)" }], { duration: CALM ? 300 : 800, easing: "cubic-bezier(.65,0,.35,1)", fill: "forwards" })
      .finished.then(() => q.parentNode && q.parentNode.removeChild(q), () => {});
  }, hold);
}

/* ---------- Price movers ticker (GSAP) ---------- */
const loadGsap = () => window.gsap ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js"; s.integrity = "sha384-HOvlOYPIs/zjoIkWUGXkVmXsjr8GuZLV+Q+rcPwmJOVZVpvTSXQChiN4t9Euv9Vc"; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = no; document.head.append(s); });
// Biggest day-over-day moves in TCGplayer market price, scrolling under the header. Tapping one searches for that card.
function ticker(onPick) {
  if (!DATA) return;
  const m = DATA.movers;
  let list = m ? m.up.map(x => ({ ...x, d: 1 })).concat(m.down.map(x => ({ ...x, d: -1 }))).filter(x => card(x.id)) : [];
  // No price moves yet (needs two price days): show today's 20 most valuable cards instead.
  const top = !list.length;
  if (top) list = DATA.cards.flatMap(c => versionsOf(c).filter(v => cadOf(c, v) != null).map(ver => ({ id: c.id, ver, d: 0 }))).sort((a, b) => cadOf(card(b.id), b.ver) - cadOf(card(a.id), a.ver)).slice(0, 20);
  if (!list.length) return;
  const day = s => new Date(s + "T12:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  const item = x => { const c = card(x.id), now = cadOf(c, x.ver);
    if (!x.d) return `<button type="button" class="tk-i" data-id="${c.id}" title="${esc(label(c))}">${esc(c.n.split(",")[0])}${x.ver === "F" ? " <small>foil</small>" : ""} <small>${esc(c.s)} ${esc(c.no.split("/")[0])}</small> <b>${money(now)}</b></button>`;
    return `<button type="button" class="tk-i ${x.d > 0 ? "up" : "dn"}" data-id="${c.id}" title="${esc(label(c))} · ${money(x.from * DATA.rate.usdcad)} → ${money(x.to * DATA.rate.usdcad)} CAD">
      <span class="tk-a" aria-hidden="true">${x.d > 0 ? "▲" : "▼"}</span>${esc(c.n.split(",")[0])}${x.ver === "F" ? " <small>foil</small>" : ""} <small>${esc(c.s)} ${esc(c.no.split("/")[0])}</small>
      <b>${now == null ? "" : money(now)}</b><span class="tk-p" data-p="${x.pct}">${x.pct > 0 ? "+" : ""}${x.pct.toFixed(1)}%</span></button>`; };
  const row = list.map(item).join("");
  document.querySelector("header.top").insertAdjacentHTML("afterend", `<div class="ticker" role="region" aria-label="${top ? "Most valuable cards" : "Biggest price moves"}">
    <div class="tk-l">${top ? `Top cards<small>Today · TCGplayer</small>` : `Price moves<small>${day(m.from)} → ${day(m.to)} · TCGplayer</small>`}</div>
    <div class="tk-win"><div class="tk-track"><div class="tk-set">${row}</div><div class="tk-set" aria-hidden="true">${row}</div></div></div></div>`);
  const bar = $(".ticker");
  bar.onclick = e => { const b = e.target.closest(".tk-i"); if (b && onPick) onPick(card(+b.dataset.id)); };
  if (CALM) { bar.classList.add("still"); return; } // reduced motion: no scrolling, swipe or scroll it by hand
  loadGsap().then(() => {
    const track = $(".tk-track", bar), w = $(".tk-set", bar).offsetWidth;
    // Endless scroll: two copies side by side, slide one copy's width, repeat. ~45px a second.
    const roll = gsap.to(track, { x: -w, duration: w / 45, ease: "none", repeat: -1 });
    // Entrance: items rise in, percentages count up from zero.
    gsap.from($$(".tk-set:first-child .tk-i", bar), { autoAlpha: 0, y: 10, duration: .5, ease: "power3.out", stagger: .05 });
    $$(".tk-p", bar).forEach(el => { const end = +el.dataset.p, o = { v: 0 };
      gsap.to(o, { v: end, duration: 1.2, ease: "power2.out", delay: .2, onUpdate: () => el.textContent = `${end > 0 ? "+" : ""}${o.v.toFixed(1)}%` }); });
    // Hover or focus eases the scroll to a stop so a mover can be read and clicked; it picks back up after.
    const ease = to => gsap.to(roll, { timeScale: to, duration: .5, ease: "power2.out", overwrite: true });
    bar.addEventListener("pointerenter", () => ease(0)); bar.addEventListener("pointerleave", () => ease(1));
    bar.addEventListener("focusin", () => ease(0)); bar.addEventListener("focusout", () => ease(1));
  }).catch(() => bar.classList.add("still"));
}

/* ---------- Motion helpers ---------- */
// Dark mode toggle: the new theme wipes out from the button as a growing circle.
function toggleTheme(btn) {
  const html = document.documentElement, flip = () => { const dk = html.classList.toggle("dk"); localStorage.theme = dk ? "dark" : "light"; btn.setAttribute("aria-pressed", dk); };
  if (!document.startViewTransition || CALM) return flip();
  const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(flip).ready.then(() => html.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
    { duration: 650, easing: "cubic-bezier(.77,0,.175,1)", pseudoElement: "::view-transition-new(root)" }));
}
// Headline decode: letters scramble, then lock in left to right. Screen readers get the plain text.
function decode(el) {
  if (CALM || !el) return;
  el.setAttribute("aria-label", [...el.childNodes].map(n => n.nodeName === "BR" ? " " : n.textContent).join("").replace(/\s+/g, " ").trim()); el.classList.add("dec");
  const word = w => `<span class="w" aria-hidden="true">${[...w].map(ch => `<span class="c" data-c="${esc(ch)}">${esc(ch)}</span>`).join("")}</span>`;
  el.innerHTML = [...el.childNodes].map(n => n.nodeType === 1 ? n.outerHTML : n.textContent.split(/(\s+)/).map(w => /^\s+$/.test(w) ? " " : w ? word(w) : "").join("")).join("");
  const cs = $$(".c", el), POOL = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789#%&";
  document.fonts.ready.then(() => {
    const size = parseFloat(getComputedStyle(el).fontSize); // widths in em, so they follow the headline when the window is resized
    cs.forEach(c => c.style.width = c.getBoundingClientRect().width / size + "em");
    const t0 = performance.now(), STEP = 26, HOLD = 260;
    const tick = now => { const t = now - t0; let busy = false;
      cs.forEach((c, i) => { const at = HOLD + i * STEP;
        if (t >= at) { if (c.classList.contains("s") || c.textContent !== c.dataset.c) { c.textContent = c.dataset.c; c.classList.remove("s"); } }
        else { busy = true; if (t > i * STEP * .35) { c.classList.add("s"); c.textContent = POOL[(Math.floor(t / 55) * 7 + i * 13) % POOL.length]; } } });
      if (busy) requestAnimationFrame(tick); };
    requestAnimationFrame(tick); });
}
// Same effect for amounts: the digits keep changing, then lock in left to right by `ms`. A redraw meanwhile replaces them, so it always shows the real amount.
function roll(el, ms) {
  const text = el.textContent;
  el.classList.add("dec"); el.innerHTML = esc(text).replace(/^\d+|\$[\d.]+/g, n => n.replace(/\d/g, d => `<span class="c s">${d}</span>`));
  const cs = $$(".c", el), last = cs.map(c => c.textContent), size = parseFloat(getComputedStyle(el).fontSize), t0 = performance.now(); if (!cs.length) return;
  cs.map(c => c.getBoundingClientRect().width).forEach((w, i) => cs[i].style.width = w / size + "em");
  const tick = now => { const t = now - t0;
    if (!cs[0].isConnected) return;
    if (t >= ms) { el.textContent = text; return; }
    cs.forEach((c, i) => { const on = t < ms * (.55 + .45 * (i + 1) / cs.length); c.classList.toggle("s", on); c.textContent = on ? (Math.floor(Math.max(t, 0) / 55) * 7 + i * 3 + 1) % 10 : last[i]; });
    requestAnimationFrame(tick); };
  tick(t0);
}
// Removing a line: it slides aside and its row closes up, then the list redraws.
function collapse(el, done) {
  if (CALM || !el || !el.animate) return done();
  const h = el.offsetHeight; el.style.overflow = "hidden";
  el.animate([{ height: h + "px", opacity: 1, transform: "none" }, { height: h + "px", opacity: 0, transform: "translateX(28px)", offset: .45 },
    { height: "0px", opacity: 0, transform: "translateX(28px)", paddingTop: 0, paddingBottom: 0, borderBottomWidth: 0 }],
    { duration: 340, easing: "cubic-bezier(.23,1,.32,1)", fill: "forwards" }).finished.then(done, done);
}

/* ---------- Shared header and footer ---------- */
function chrome(active) {
  const links = [["index.html", "Request cards"], ["sell.html", "Sell cards"], ["pricing.html", "How prices work"], ["vendor.html", "Vendors"], ["status.html", "My requests"]];
  document.body.insertAdjacentHTML("afterbegin", `<header class="top"><div class="wrap"><a class="logo" href="index.html"><i aria-hidden="true"></i>KFTCG&nbsp;<span>Singles</span></a>
    <nav class="nav">${links.map(([h, t]) => `<a href="${h}"${h === active ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav>
    <button class="theme" type="button" id="theme" aria-label="Dark mode" aria-pressed="${document.documentElement.classList.contains("dk")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></button>
    <a class="btn small" href="index.html#find">Find cards</a></div></header>${LIVE ? "" : '<div class="warn" style="margin:0;text-align:center">Preview: nothing here is sent anywhere yet. It saves only in this browser.</div>'}`);
  document.body.insertAdjacentHTML("beforeend", `<footer><div class="wrap cols">
    <div><h3>KFTCG Singles</h3><p>Trading cards at Kung Fu Tea Huntington. Local vendors list and sell these singles; Kung Fu Tea introduces you and hosts the meetup. We don't sell these cards, hold them or take payment.</p>
    <p class="mute" style="color:#9aa89d;margin-top:10px">Site design and text © 2026 Kung Fu Tea Calgary. Card images and names © Riot Games. Riftbound is a trademark of Riot Games. This site isn't made or endorsed by Riot Games.</p></div>
    <div><h3>Pages</h3>${links.map(([h, t]) => `<a href="${h}">${t}</a>`).join("<br>")}<br><a href="privacy.html">Privacy</a></div>
    <div><h3>Pickup</h3><p>${PLACE}</p><p>Questions: <a href="mailto:kftcgshop@gmail.com">kftcgshop@gmail.com</a></p><p>Updates: <a href="${DISCORD}" target="_blank" rel="noopener">KFT Discord</a></p></div></div></footer>`);
  $("#theme").onclick = e => toggleTheme(e.currentTarget);
  const io = new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); o.unobserve(e.target); } }), { threshold: .15 });
  $$(".rv").forEach((el, i) => { el.style.transitionDelay = [0, 60, 110, 150][i % 4] + "ms"; io.observe(el); });
}

/* ---------- Reliable badge ----------
   Kung Fu Tea switches it on per vendor (vendors.reliable, singles/contact.sql); vendors can't. The logo sits in foil on a
   dark disc with the cards' bubble tea glyph foil behind it. Moving the pointer over the badge (or its vendor card) shifts and tilts it. */
// Glyph shapes, each in a 20x20 box; every hero card and badge draws its foil from 3 picked at random.
const GLYPHS = [
  "<polygon points='10,1 12.12,7.09 18.56,7.22 13.42,11.11 15.29,17.28 10,13.6 4.71,17.28 6.58,11.11 1.44,7.22 7.88,7.09'/>", // star
  "<path d='M9 1a9 9 0 1 0 10 13 7.5 7.5 0 1 1-10-13z'/>", // moon
  "<circle cx='10' cy='10' r='4'/><circle cx='10' cy='10' r='7.5' fill='none' stroke='black' stroke-width='3' stroke-dasharray='1.6 3.11'/>", // sun
  "<path d='M10 0Q11 9 20 10Q11 11 10 20Q9 11 0 10Q9 9 10 0z'/>", // sparkle
  "<polygon points='10,0 17,10 10,20 3,10'/>", // diamond
  "<polygon points='12,0 3,11 9,11 7,20 17,8 11,8'/>", // bolt
  "<path d='M10 18C-4 8 4-2 10 5C16-2 24 8 10 18z'/>", // heart
  "<circle cx='10' cy='10' r='5'/><ellipse cx='10' cy='10' rx='9.5' ry='3' fill='none' stroke='black' stroke-width='1.5' transform='rotate(-20 10 10)'/>", // planet
  "<circle cx='10' cy='5' r='3.5'/><circle cx='15' cy='10' r='3.5'/><circle cx='10' cy='15' r='3.5'/><circle cx='5' cy='10' r='3.5'/>" // flower
];
const BBT = [ // bubble tea glyphs: every card gets at least one
  "<path d='M4 7h12l-1.5 12.5h-9z' fill='none' stroke='black' stroke-width='1.6'/><path d='M3 6.2h14M11 6.5L13.5 0' stroke='black' stroke-width='1.8'/><circle cx='8' cy='16.6' r='1.3'/><circle cx='11.2' cy='16.9' r='1.3'/><circle cx='9.6' cy='13.9' r='1.3'/><circle cx='12.4' cy='14.2' r='1.1'/>", // cup with straw and pearls
  "<circle cx='6' cy='7' r='2.8'/><circle cx='13' cy='6' r='2.8'/><circle cx='10' cy='12' r='2.8'/><circle cx='4' cy='14.5' r='2.8'/><circle cx='15' cy='13.5' r='2.8'/>", // tapioca pearls
  "<path d='M2 18C2 6 10 2 18 2C18 10 14 18 2 18z'/>" // tea leaf
];
const mix = a => a.slice().sort(() => Math.random() - 0.5); // shortcut: biased shuffle, fine for decoration
const glyphFoil = () => { const t = mix(BBT)[0], [a, b, c] = mix([t, ...mix([...GLYPHS, ...BBT].filter(x => x !== t)).slice(0, 2)]);
  const g = (x, sx, sy, k) => `<g transform='translate(${sx} ${sy}) scale(${k})'>${x}</g>`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 60'>${g(a, 3, 3, 0.9)}${g(b, 34, 22, 0.6)}${g(c, 8, 38, 0.7)}${g(a, 44, 46, 0.35)}<circle cx='54' cy='6' r='1'/><circle cx='30' cy='52' r='.8'/></svg>`)}")`; };
const RELIABLE = "Reliable: Kung Fu Tea has seen this vendor complete sales at game nights, with few or no complaints. Every sale is still between you and the vendor.";
const sealHTML = v => v && v.reliable ? `<span class="seal" style="--glyphs:${esc(glyphFoil())}" aria-hidden="true"><i></i></span>` : "";
const reliableHTML = v => v && v.reliable ? `<span class="reliable" title="${RELIABLE}">${sealHTML(v)}Reliable</span>` : "";
const sealHost = e => e.target.closest && e.target.closest(".reliable,.seal,.vspec,.vcard");
document.addEventListener("pointermove", e => { const s = sealHost(e), k = s && (s.matches(".seal") ? s : s.querySelector(".seal")); if (!k) return;
  const r = s.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, set = (p, v) => k.style.setProperty(p, v);
  set("--mx", x * 100 + "%"); set("--my", y * 100 + "%"); set("--dx", x - 0.5); set("--dy", y - 0.5);
  if (!CALM) { set("--rx", (0.5 - y) * 50 + "deg"); set("--ry", (x - 0.5) * 50 + "deg"); } });
document.addEventListener("pointerout", e => { const s = sealHost(e); if (s && !s.contains(e.relatedTarget)) s.parentNode.querySelectorAll(".seal").forEach(k => ["--mx", "--my", "--dx", "--dy", "--rx", "--ry"].forEach(p => k.style.removeProperty(p))); });

/* ---------- Self-check (runs once per page load, console only) ---------- */
function selfCheck() {
  { const l = { n: 1, qty: 4, have: 1 }, claim = x => [{ lines: [{ of: 1, qty: 2, have: 2, ...x }] }], o = { kind: "request", share: true, confirm: "asked", status: "unfilled", event: "2027-01-05" };
    console.assert(openOf(l) === 3 && openOf(l, claim()) === 1 && openOf(l, claim({ dropped: true })) === 1 && openOf(l, claim({ have: 0, released: true })) === 3 && openOf({ ...l, dropped: true }) === 0, "open cards: claimed and turned-down cards close, put-back ones reopen");
    console.assert(claimsOpen(o, new Date("2027-01-05T17:59Z")) && !claimsOpen(o, new Date("2027-01-05T18:00Z")) && !claimsOpen({ ...o, confirm: null }, new Date("2027-01-04")) && !claimsOpen({ ...o, share: false }, new Date("2027-01-04")), "claims need a count and the player's OK, and close at noon on pickup day"); }
  { const open = { 1: 3, 2: 2 }, f = (vendorId, at, a, b) => ({ vendorId, at, lines: { 1: a, 2: b } }), end = "2027-01-05T00:00Z", was = new Date("2027-01-04"), then = new Date("2027-01-06"), who = (fs, t) => (winner(fs, open, end, t) || {}).vendorId;
    console.assert(!who([f("b", "1", 2, 2)], was) && who([f("b", "1", 2, 2), f("c", "2", 3, 2)], was) === "c" && who([f("b", "1", 1, 2), f("c", "2", 2, 2)], then) === "c" && who([f("b", "2", 2, 2), f("c", "1", 3, 1)], then) === "c" && !who([f("b", "1", 0, 0)], then),
      "offers: all of the cards wins at once, otherwise the most cards after the wait, earliest on a tie"); }
  { const t = new Date("2026-12-22T18:00Z"), keep = EVENTS; EVENTS = ["2026-12-22", "2026-12-25", "2026-12-29", "2027-01-05", "2027-03-30"].map(iso => ({ iso, time: "6:30 p.m." }));
    console.assert(nextEvents(4, t).map(e => e.iso).join() === "2026-12-29,2027-01-05" && calgaryDay(new Date("2026-12-23T05:59Z")) === "2026-12-22", "pickup lists: not today, not closed dates, not past 60 days"); EVENTS = keep; }
  { const keep = EVENTS; EVENTS = [{ iso: "2026-12-31", time: "6:30 p.m." }, { iso: "2027-01-24", time: "12:00 p.m." }]; const at = o => /DTSTART(.*)\r\nDTEND(.*)\r/.exec(calLinks({ kind: "request", ...o }).ics).slice(1).join();
    console.assert(at({ event: "2026-12-31" }) === ":20261231T183000,:20261231T193000" && at({ event: "2027-01-24" }) === ":20270124T120000,:20270124T130000" && at({ event: "2026-12-30", otherDay: true, time: "20:00" }) === ":20261230T200000,:20261230T210000"
      && at({ event: "2027-02-28" }) === ";VALUE=DATE:20270228,;VALUE=DATE:20270301", "calendar times"); EVENTS = keep; }
  { const x = { at: "2027-01-02T18:00Z" }, at = t => new Date(t); console.assert(lostShown(x, "2027-01-08", at("2027-01-05T17:59Z")) && !lostShown(x, "2027-01-08", at("2027-01-05T18:00Z")) && lostShown(x, "2027-01-03", at("2027-01-04T05:59Z")) && !lostShown(x, "2027-01-03", at("2027-01-04T06:00Z")), "lost offers clear after 3 days or after the pickup day"); }
  const fake = { id: 1, s: "RAD", r: "Rare", usd: { N: 10 } }, cheap = { id: 2, s: "OGN", r: "Common", usd: { N: 0.1 } };
  const keep = DATA; DATA = { rate: { usdcad: 1.5 }, cards: [] };
  try {
    console.assert(imgOf({ img: "tcg-724656" }, 80).endsWith("724656_in_400x400.jpg") && imgOf({ img: "ab12-744x1039" }).includes("rgpub.io"), "imgOf picks the right image server");
    const v = SEED().vendors[0];
    console.assert(cadOf(fake, "N") === 15, "cad");
    console.assert(atLeast(0.05, 0.25) === 0.25 && atLeast(3, 0.25) === 3 && atLeast(null, 0.25) === null && atLeast(0.05, null) === 0.05 && lineNow({ firm: true, est: 0.1 }, 0.25) === 0.1, "minimum price");
    const o = offers(v, [{ c: fake, ver: "N", qty: 1 }, { c: cheap, ver: "N", qty: 10 }]);
    console.assert(o[0].each === 9.75 && /\$10 and up/.test(o[0].why), "rule pct", o[0]);
    console.assert(o[1].each === null && /needs 500/.test(o[1].why), "bulk min qty", o[1]);
    const o2 = offers(v, [{ c: "bulk", ver: "N", qty: 500 }]);
    console.assert(o2[0].each === 0.01, "bulk line", o2[0]);
    console.assert(!o[0].firm && !o2[0].firm, "pct and bulk are estimates");
    console.assert(socialURL("instagram", "@j3") === "https://instagram.com/j3" && socialURL("website", "j3.ca") === "https://j3.ca" && socialURL("website", "javascript:alert(1)") === "" && socialURL("website", 'https://x.ca/"a') === "", "socials");
    v.buyList.items.push({ cardId: 1, ver: "N", pay: { type: "flat", value: 4 } });
    console.assert(offers(v, [{ c: fake, ver: "N", qty: 1 }])[0].each === 4 && offers(v, [{ c: fake, ver: "N", qty: 1 }])[0].firm, "buy list flat wins, firm");
    const d = decodeDeckCode("CMAAAAAAAAAACAQAAB7KMAIAAABACBAAQAAQCBIAKYCQCAAAY4AQCAYASEAQEBAAO2IQCAYFABRWQ4YHAYAEMUK7MRUWU4YFAIAABRIBSYBACAYARMAQCBIATYAQKBQALJTZSAM2AGOQCAIBAYAGKAQBAQAIWAICAUAFK2YBAECQAZQBAQAI2AI");
    console.assert(d.champion === "UNL-141" && d.side.length === 5, "deck code", d);
  } finally { DATA = keep; }
}
