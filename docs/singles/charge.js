// A card wound up by swinging it in circles (flick.js) charges with energy and lights the page around it.
// Three stages as it spins faster: violet sparks, then pink with lightning and trails, then gold, with bolts jumping to the cards around it. Each new stage sends out a ring.
// The light is worked out in 2D on one small canvas: it falls off with distance, cards block it and cast shadows, edges facing it catch it,
// and every lit card throws a little of its own colour back onto the page (one bounce). Loaded the first time a card is picked up.
const HOT = "255,226,240", TINTS = [[138, 70, 255], [255, 44, 150], [255, 150, 38]], DEEP = "112,24,190", DARK = "14,6,26";
const WIDE = 800, PAD = 44, LIFT = .16; // light canvas width at most; room for arcs around the card; shadow length per px from the light
export const stage = p => p >= .7 ? 3 : p >= .33 ? 2 : p >= .02 ? 1 : 0;
const ramp = (p, a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));
const hue = p => { const u = ramp(p, .28, .4) + ramp(p, .64, .78), i = Math.min(1, Math.floor(u)); return TINTS[i].map((n, c) => Math.round(n + (TINTS[i + 1][c] - n) * (u - i))).join(); }; // changes colour quickly around each stage
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b), TAU = 2 * Math.PI;
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

// Outline of the shadow of box r, lit from (x, y): the box joined with itself pushed away from the light.
export function shade(r, x, y, k = LIFT) {
  const near = [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]], pts = near.concat(near.map(([a, b]) => [a + (a - x) * k, b + (b - y) * k])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = list => { const o = []; for (const p of list) { while (o.length > 1) { const [a, b] = o.slice(-2); if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; o.pop(); } o.push(p); } o.pop(); return o; };
  return half(pts).concat(half(pts.reverse()));
}

// Lightning from a to b: a line broken in the middle again and again.
const bolt = (a, b, rough) => { let p = [a, b]; for (let n = 4, j = Math.hypot(b[0] - a[0], b[1] - a[1]) * rough; n--; j *= .55) p = p.flatMap((q, i) => i ? [[(p[i - 1][0] + q[0]) / 2 + rnd(j, -j), (p[i - 1][1] + q[1]) / 2 + rnd(j, -j)], q] : [q]); return p; };
const trace = (g, p) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); };
const glow = (g, p, w, a, rgbs) => { trace(g, p); for (const [k, rgb, o] of [[6, rgbs, .16], [2.6, rgbs, .5], [1, HOT, .95]]) { g.lineWidth = w * k; g.strokeStyle = `rgba(${rgb},${o * a})`; g.stroke(); } };

// The cracks of light in the card, drawn once per stage (more of them each time) and size: hot edges burning inward and branching veins.
const cracks = [];
function veins(w, h, n) {
  if (cracks[n]?.width === Math.round(w)) return cracks[n];
  const c = cracks[n] = canvas(w, h), PINK = TINTS[n - 1].join(), many = 1 + 4 * n, g = c.getContext("2d"), m = Math.min(w, h);
  for (const [x0, y0, x1, y1] of [[0, 0, m * .3, 0], [w, 0, w - m * .3, 0], [0, 0, 0, m * .3], [0, h, 0, h - m * .3]]) { const f = g.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0, `rgba(${PINK},.85)`); f.addColorStop(.35, `rgba(${PINK},.32)`); f.addColorStop(1, `rgba(${DEEP},0)`); g.fillStyle = f; g.fillRect(0, 0, w, h); }
  const grow = (x, y, a, len, wide) => { const to = [x + Math.cos(a) * len, y + Math.sin(a) * len], p = bolt([x, y], to, .16); glow(g, p, wide, .8, PINK); if (len > 16) for (const turn of [rnd(.8, .25), -rnd(.8, .25)]) if (Math.random() < .8) grow(...to, a + turn, len * rnd(.8, .5), wide * .7); };
  g.lineCap = g.lineJoin = "round";
  for (let i = 0; i < many; i++) { const a = i / many * TAU + rnd(.4), x = w / 2 + Math.cos(a) * w / 2, y = h / 2 + Math.sin(a) * h / 2; grow(x, y, a + Math.PI + rnd(.5, -.5), m * .22, 1.5); }
  for (let i = 0; i < 180 * n; i++) { const e = rnd() ** 2 * m * .22, s = i % 4, u = rnd(); g.fillStyle = `rgba(${HOT},${rnd(.7, .1)})`; g.fillRect(...(s < 2 ? [u * w, s ? e : h - e] : [s < 3 ? e : w - e, u * h]), rnd(1.8, .5), rnd(1.8, .5)); }
  return c;
}

// A card's picture shrunk to a few pixels: drawn large again it is a soft patch of its colours.
const tints = new WeakMap();
const tint = img => { if (!img?.complete || !img.naturalWidth) return null; let c = tints.get(img); if (!c) { c = canvas(12, 16); c.getContext("2d").drawImage(img, 3, 4, 6, 8); tints.set(img, c); } return c; };

let on = null;
// Call every frame while card g is in the hand, with its power p (0 to 1); once more with 0 when it is let go. The rest runs and cleans up by itself.
export function charge(g, p, faces) {
  if (!on) { if (p < .02) return; start(g, faces); }
  if (on.g !== g) { if (p < .02) return; on.skin.remove(); on.g = g; dress(); }
  on.want = p;
}
function dress() {
  const g = on.g; on.w = g.offsetWidth; on.h = g.offsetHeight; on.gone = false; on.trail = []; on.rot = g._rot;
  const c = on.skin = canvas(on.w + 2 * PAD, on.h + 2 * PAD); c.style.cssText = `position:absolute;left:-${PAD}px;top:-${PAD}px;pointer-events:none;mix-blend-mode:screen`; g.insertBefore(c, g.querySelector(".tagv"));
}
function start(g, faces) {
  const k = Math.min(.5, WIDE / innerWidth), sheet = canvas(innerWidth * k, innerHeight * k);
  sheet.className = "charge"; sheet.setAttribute("aria-hidden", "true"); document.body.append(sheet);
  const look = () => { on.cards = faces().map(el => ({ r: el.getBoundingClientRect(), img: el.querySelector("img") })).filter(({ r }) => r.width && r.bottom > -80 && r.top < innerHeight + 80); };
  on = { g, k, sheet, look, want: 0, level: 0, bits: [], ring: null, next: 0, bolts: [], zap: 0, stage: 0, rang: 0 }; dress(); look();
  addEventListener("scroll", look, { passive: true, capture: true });
  let last = performance.now();
  requestAnimationFrame(function step(t) {
    const dt = Math.min(.05, Math.max(.001, (t - last) / 1000)); last = t;
    if (tick(dt, t)) return requestAnimationFrame(step);
    removeEventListener("scroll", look, { capture: true }); sheet.remove(); on.skin.remove(); on = null;
  });
}
function tick(dt, t) {
  const o = on, { g, bits } = o;
  if (!g.isConnected && !o.gone) { o.gone = true; o.want = 0; if (o.level > .25) { o.ring = { x: o.x, y: o.y, t: 0, a: o.level }; for (let i = 0; i < 36; i++) { const a = rnd(TAU), v = rnd(620, 160); bits.push({ x: o.x, y: o.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rnd(.55, .25) }); } } }
  o.level = o.want > o.level ? o.level + (o.want - o.level) * Math.min(1, dt * 9) : Math.max(o.want, o.level - dt * (o.gone ? 3.2 : 1.1));
  const p = o.level, now = stage(p); o.rgb = hue(p);
  if (now > o.stage && now > 1 && !o.gone && t - o.rang > 600) { o.rang = t; o.ring = { x: o.x, y: o.y, t: 0, a: .5 + .15 * now }; }
  o.stage = now;
  if (!o.gone) {
    const r = g.getBoundingClientRect(), rot = g._rot, s = g._s, spin = (rot - o.rot) / dt, cos = Math.cos(rot) * s, sin = Math.sin(rot) * s; o.rot = rot; o.x = r.left + r.width / 2; o.y = r.top + r.height / 2;
    const at = (u, v) => [o.x + u * o.w * cos - v * o.h * sin, o.y + u * o.w * sin + v * o.h * cos];
    o.trail.push([at(-.5, -.5), at(.5, .5), at(.5, -.5), at(-.5, .5)]); if (o.trail.length > 16) o.trail.shift();
    for (let n = (20 + 150 * p) * p * dt + rnd(); n >= 1 && bits.length < 110; n--) { // embers thrown off the edge by the turn
      const side = rnd(1, -1), [x, y] = Math.random() < .5 ? at(side / 2, Math.random() < .5 ? .5 : -.5) : at(Math.random() < .5 ? .5 : -.5, side / 2), f = Math.max(-14, Math.min(14, spin)) * .7;
      bits.push({ x, y, vx: -(y - o.y) * f + (x - o.x) * 1.2 + rnd(50, -50), vy: (x - o.x) * f + (y - o.y) * 1.2 + rnd(50, -50), t: 0, life: rnd(.75, .3) });
    }
    if (t > o.next) { o.next = t + 48; skin(p); }
  }
  if (p > 0 || bits.length || o.ring) { light(p * (1 + .05 * Math.sin(t * .021) * Math.sin(t * .013)), dt); return true; }
  return o.want > 0;
}
// The card itself: cracks, a white-hot edge and arcs jumping along it, redrawn about 20 times a second.
function skin(p) {
  const { w, h, skin: c, rgb: PINK } = on, g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height); if (p < .01) return; const n = stage(p) || 1; p **= .5; // even the first stage has to show
  g.lineCap = g.lineJoin = "round"; g.globalAlpha = Math.min(1, p * 1.15) * rnd(1, .86); g.drawImage(veins(w, h, n), PAD, PAD); g.globalAlpha = 1;
  const edge = u => { const d = (u % 1) * 2 * (w + h); return d < w ? [d, 0, 0, -1] : d < w + h ? [w, d - w, 1, 0] : d < 2 * w + h ? [2 * w + h - d, h, 0, 1] : [0, 2 * (w + h) - d, -1, 0]; };
  g.save(); g.translate(PAD, PAD);
  for (const [k, rgb, a] of [[9, PINK, .2], [4, PINK, .5], [1.5, HOT, .95]]) { g.lineWidth = k; g.strokeStyle = `rgba(${rgb},${a * p})`; g.strokeRect(0, 0, w, h); }
  for (let i = 0; i < [0, 2, 5, 10][n]; i++) { const u = rnd(), a = edge(u), b = edge(u + rnd(.16, .05)), out = rnd(36, 6) * p, mid = [(a[0] + b[0]) / 2 + (a[2] + b[2]) / 2 * out, (a[1] + b[1]) / 2 + (a[3] + b[3]) / 2 * out]; glow(g, bolt(a, mid, .2).concat(bolt(mid, b, .2)), n > 2 ? 1.5 : 1, .5 + .5 * p, PINK); }
  g.restore();
}
function light(p, dt) {
  const { sheet, k, x, y, cards, bits, trail, rgb: PINK } = on, big = ramp(p, .6, .9), g = sheet.getContext("2d"), R = 240 + 440 * p, raw = p; p **= .6; // the light builds a little ahead of the spin
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, sheet.width, sheet.height); g.setTransform(k, 0, 0, k, 0, 0); g.lineCap = "round";
  const fade = d => Math.max(0, 1 - d / R) ** 1.6;
  // The room dims so the card is what lights it.
  const f = g.createRadialGradient(x, y, 0, x, y, R); [[0, HOT, .5], [.14, PINK, .36], [.42, PINK, .2], [.7, DEEP, .26], [1, DARK, .52]].forEach(([at, rgb, a]) => f.addColorStop(at, `rgba(${rgb},${a * p})`)); g.fillStyle = f; g.fillRect(0, 0, innerWidth, innerHeight);
  const dark = g.createRadialGradient(x, y, 0, x, y, R); dark.addColorStop(0, `rgba(${DARK},${.62 * p})`); dark.addColorStop(1, `rgba(${DARK},0)`);
  const near = p > .02 ? cards.map(c => { const { r } = c; return { ...c, a: p * fade(Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y) * .8) * (on.bolts.some(b => b.r === r) ? 1.7 : 1) }; }).filter(c => c.a > .02) : [];
  g.fillStyle = dark;
  for (const { r } of near) if (!(x > r.left && x < r.right && y > r.top && y < r.bottom)) { trace(g, shade(r, x, y)); g.closePath(); g.rect(r.left, r.top, r.width, r.height); g.fill("evenodd"); }
  g.globalCompositeOperation = "lighter";
  for (const { r, img, a } of near) {
    const t = tint(img); if (t) { g.globalAlpha = a * .45; g.drawImage(t, r.left - r.width / 2, r.top - r.height / 2, r.width * 2, r.height * 2); g.globalAlpha = 1; }
    for (const [ax, ay, bx, by, nx, ny] of [[r.left, r.top, r.right, r.top, 0, -1], [r.right, r.top, r.right, r.bottom, 1, 0], [r.left, r.bottom, r.right, r.bottom, 0, 1], [r.left, r.top, r.left, r.bottom, -1, 0]]) {
      const dx = x - (ax + bx) / 2, dy = y - (ay + by) / 2, face = (dx * nx + dy * ny) / (Math.hypot(dx, dy) || 1); if (face <= 0) continue;
      g.strokeStyle = `rgba(${HOT},${Math.min(1, a * face * 1.5)})`; g.lineWidth = 3; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    }
  }
  const mid = (i, c) => { const a = trail[i][c], b = trail[i + 1][c]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }; g.lineCap = "butt"; // pieces that meet without overlapping
  if (!on.gone) for (let i = 1; i < trail.length - 1; i++) for (const c of raw > .7 ? [0, 1, 2, 3] : raw > .33 ? [0, 1] : [0]) { const q = i / trail.length; g.strokeStyle = `rgba(${PINK},${p * q * .6})`; g.lineWidth = 2 + 9 * q; g.beginPath(); g.moveTo(...mid(i - 1, c)); g.quadraticCurveTo(...trail[i][c], ...mid(i, c)); g.stroke(); }
  g.lineCap = "round";
  // Top stage: lightning jumps to the nearest cards, which light up when hit.
  if (big && !on.gone && (on.zap -= dt) < 0) { on.zap = rnd(.13, .07); const to = cards.filter(c => c.img && !(x > c.r.left && x < c.r.right && y > c.r.top && y < c.r.bottom)).map(({ r }) => { const q = [Math.max(r.left, Math.min(r.right, x + rnd(90, -90))), Math.max(r.top, Math.min(r.bottom, y + rnd(90, -90)))]; return { r, q, d: Math.hypot(q[0] - x, q[1] - y) }; }).filter(c => c.d < 430).sort((a, b) => a.d - b.d).slice(0, 4); const c = to[Math.floor(rnd(to.length))]; if (c) { const e = Math.min(1, on.h * .45 / c.d); on.bolts.push({ r: c.r, t: 0, p: bolt([x + (c.q[0] - x) * e, y + (c.q[1] - y) * e], c.q, .22) }); } }
  on.bolts = on.bolts.filter(b => (b.t += dt) < .2); for (const b of on.bolts) glow(g, b.p, 2.6, (1 - b.t / .2) * big, PINK);
  on.bits = bits.filter(b => (b.t += dt) < b.life);
  for (const b of on.bits) { b.vy += 420 * dt; b.x += b.vx * dt; b.y += b.vy * dt; const q = 1 - b.t / b.life; g.strokeStyle = `rgba(${q > .55 ? HOT : PINK},${q})`; g.lineWidth = 1.5 + 3 * q; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx * .028, b.y - b.vy * .028); g.stroke(); }
  if (on.ring) { const n = on.ring, q = 1 - (n.t += dt) / .32; if (q <= 0) on.ring = null; else { g.strokeStyle = `rgba(${PINK},${q * n.a * .8})`; g.lineWidth = 26 * q; g.beginPath(); g.arc(n.x, n.y, 20 + 190 * (1 - q * q), 0, TAU); g.stroke(); } }
  g.globalCompositeOperation = "source-over";
}
