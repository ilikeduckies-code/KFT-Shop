// Easter egg for the hero toss (index.html): time stops mid-throw, fists hit the frozen cards, time resumes,
// they bounce round the window and blast off its edges one by one. Loaded only when it's about to play.
// One clock drives everything, so a given seed always plays the same way.
// Flashes: the inverted sphere opens once and the blasts are spaced out, to stay under 3 big flashes a second.
const INV = 1.15, HITS = 9, HIT0 = 1.4, GAP = .09, GO = 2.35, KO = 3.75, KOGAP = .42, DT = 1 / 120; // seconds
const COL = ["#E23A1A", "#E9C25A", "#437749"], INK = "#1B4526", CREAM = "#F5F2EA";
const TEXT = ".top,.ticker,.mbar,main :is(.copy,.tag,.ctrl,.credit),section>.wrap"; // what the cards fly under
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), out = p => 1 - (1 - p) ** 3, io = p => p < .5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;

export function smash(layer, bodies, { hero, rng, T, seed }) {
  const H = hero.getBoundingClientRect(), R = rng(seed * 97 + 5), root = document.documentElement, W = () => innerWidth, V = () => innerHeight;
  // Lift the cards out of the hero to a layer over the whole window, without them moving. It sits above the page's
  // backgrounds and hero fans but under its text (html.smashing in index.html); fists and flashes go in a second layer on top.
  layer.classList.add("smash"); layer.setAttribute("aria-hidden", "true");
  layer.style.perspectiveOrigin = `${H.left + H.width / 2}px ${H.top + H.height / 2}px`;
  const over = document.createElement("div"); over.className = "toss smash over"; over.setAttribute("aria-hidden", "true");
  document.body.append(layer, over); root.classList.add("smashing");
  const all = s => [...document.querySelectorAll(s)], text = all(TEXT), shaky = all("main :is(.copy,.tag,.ctrl,.fan),section>.wrap");
  const cs = bodies.map((b, k) => { const w = b.el.offsetWidth, h = b.el.offsetHeight, l = parseFloat(b.el.style.left) + H.left, t = parseFloat(b.el.style.top) + H.top;
    b.el.style.left = l + "px"; b.el.style.top = t + "px"; b.el.style.opacity = 1;
    return { el: b.el, w, h, ox: l + w / 2, oy: t + h / 2, x: l + w / 2 + b.x, y: t + h / 2 + b.y - b.z, rx: b.rx, rx0: b.rx, rz: b.rz, s: b.s, s0: b.s, s1: Math.max(b.s, .62), jx: 0, jy: 0, vx: 0, vy: 0, wz: 0, trail: [], state: "air", col: COL[k % 3] }; });
  const add = (to, tag, cls) => { const e = document.createElement(tag); e.className = cls; to.append(e); return e; };
  const grey = add(layer, "div", "tz grey"), back = add(layer, "canvas", "tz back"), front = add(over, "canvas", "tz front"), inv = add(over, "div", "tz inv");
  const q = Math.min(devicePixelRatio || 1, 1.5), ctx = [back, front].map(c => { c.width = W() * q; c.height = V() * q; const g = c.getContext("2d"); g.scale(q, q); return g; });
  const cx = cs.reduce((n, c) => n + c.x, 0) / 3, cy = cs.reduce((n, c) => n + c.y, 0) / 3, far = Math.hypot(W(), V());

  /* Effects: each draws itself from its own age p (0..1). */
  const fx = []; let shake = 0, t = 0;
  const jag = (n, a, b) => Array.from({ length: n * 2 }, (_, i) => (i % 2 ? a : b) * (.75 + R() * .5));
  const star = (x, y, r, col) => { const pts = jag(9, .42, 1), a0 = R() * 6; fx.push({ g: 1, t0: t, d: .22, draw: (g, p) => { const k = r * (.5 + .5 * out(p));
    g.translate(x, y); g.rotate(a0); g.globalAlpha = 1 - p ** 3;
    [[1, col], [.68, "#fff"]].forEach(([m, c]) => { g.beginPath(); pts.forEach((v, i) => { const a = i / pts.length * Math.PI * 2; g.lineTo(Math.cos(a) * v * k * m, Math.sin(a) * v * k * m); }); g.closePath(); g.fillStyle = c; g.fill(); }); } }); };
  const sparks = (x, y, n, len, col) => { const ls = Array.from({ length: n }, () => [R() * Math.PI * 2, .5 + R() * .7]); fx.push({ g: 1, t0: t, d: .38, draw: (g, p) => { g.translate(x, y); g.strokeStyle = col; g.lineCap = "round"; g.lineWidth = 5 * (1 - p);
    ls.forEach(([a, m]) => { const r1 = len * m * out(p), r0 = r1 * (.35 + .6 * p); g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); g.stroke(); }); } }); };
  // A front-on fist: four knuckles over a thumb, coming in from the side with speed lines.
  const fist = (x, y, z, a) => fx.push({ g: 1, t0: t - .05, d: .2, draw: (g, p) => { const n = out(Math.min(1, p * 3)), k = z * (1.5 - .5 * n), d = (1 - n) * 190 + p * 12;
    g.translate(x + Math.cos(a) * d, y + Math.sin(a) * d); g.globalAlpha = p > .6 ? (1 - p) / .4 : 1;
    g.save(); g.rotate(a); g.strokeStyle = CREAM; g.lineWidth = k * .07; [-.4, 0, .4].forEach((o, i) => { g.beginPath(); g.moveTo(k * .75, o * k); g.lineTo(k * (1.5 + i % 2 * .5), o * k); g.stroke(); }); g.restore();
    g.rotate(Math.cos(a) * .3); g.lineWidth = k * .07; g.strokeStyle = INK; g.fillStyle = CREAM;
    const box = (bx, by, bw, bh, r) => { g.beginPath(); g.roundRect(bx * k, by * k, bw * k, bh * k, r * k); g.fill(); g.stroke(); };
    box(-.6, -.2, 1.2, .72, .2); [0, 1, 2, 3].forEach(i => box(-.62 + i * .31, -.5 + (i === 0 || i === 3 ? .05 : 0), .31, .62, .13)); box(-.5, .12, .82, .28, .14); } });
  // Blast from the window edge back toward the middle, in three jagged layers.
  const blast = (x, y, col) => { const a = Math.atan2(V() / 2 - y, W() / 2 - x), len = .62 * Math.max(Math.min(W(), V()), 420), w = len * .3, tips = Array.from({ length: 9 }, () => .72 + R() * .5);
    fx.push({ g: 0, t0: t, d: .75, draw: (g, p) => { const k = out(Math.min(1, p * 2.6)), thin = 1 - p ** 2; g.translate(x, y); g.rotate(a); g.globalAlpha = Math.min(1, (1 - p) * 2.2);
      [[1, col], [.72, "#FFF4C2"], [.42, "#fff"]].forEach(([m, c]) => { const l = len * k * (.6 + .4 * m), h = w * m * thin; g.beginPath(); g.moveTo(-60, -h * .45); tips.forEach((v, i) => { const f = i / 8 * 2 - 1; g.lineTo(l * v * (1 - .35 * f * f), f * h); if (i < 8) g.lineTo(l * .62, (f + .125) * h); }); g.lineTo(-60, h * .45); g.closePath(); g.fillStyle = c; g.fill(); }); } });
    sparks(x, y, 16, len * .8, col); shake = 13; };

  /* The script, by time. */
  const cues = [];
  const cue = (at, f) => cues.push([at, f]);
  for (let i = 0; i < HITS; i++) cue(HIT0 + i * GAP, () => { const c = cs[i % 3], hx = c.x + (R() - .5) * c.w * c.s * .6, hy = c.y + (R() - .5) * c.h * c.s * .5, a = R() < .5 ? R() * 1.2 - .6 : Math.PI + R() * 1.2 - .6;
    fist(hx, hy, clamp(c.w * .5, 58, 96), a); star(hx, hy, clamp(c.w * .5, 52, 92), COL[1]);
    c.jx -= Math.cos(a) * 11; c.jy -= Math.sin(a) * 11; c.rz += (R() - .5) * 16; shake = Math.max(shake, 4); }); // frozen: each hit only nudges the card
  cue(GO, () => { const v = Math.max(1500, 1.55 * Math.max(W(), V()));
    cs.forEach((c, k) => { const a = [-2.45, -.95, .75][k] + (R() - .5) * .5; Object.assign(c, { state: "loose", vx: Math.cos(a) * v, vy: Math.sin(a) * v, wz: (k % 2 ? -1 : 1) * (620 + R() * 500) }); star(c.x, c.y, clamp(c.w * .85, 90, 170), COL[0]); sparks(c.x, c.y, 12, 190, COL[1]); }); shake = 15; });
  cs.forEach((c, k) => cue(KO + k * KOGAP, () => { const v = Math.hypot(c.vx, c.vy), m = 1.9 * v; c.vx *= m / v; c.vy *= m / v; c.wz *= 2; c.state = "leaving"; sparks(c.x, c.y, 10, 150, "#fff"); }));

  const step = () => { t += DT; shake *= .93;
    while (cues.length && cues[0][0] <= t) cues.shift()[1]();
    for (const c of cs) { c.jx *= .97; c.jy *= .97;
      if (c.state === "air") { const p = io(clamp((t - .25) / .5, 0, 1)); c.rx = c.rx0 + (16 - c.rx0) * p; c.s = c.s0 + (c.s1 - c.s0) * p; continue; } // turned to face us while the sphere hides it
      if (c.state === "gone") continue;
      c.rx *= .96; c.x += c.vx * DT; c.y += c.vy * DT; c.rz += c.wz * DT;
      const hw = c.w * c.s / 2, hh = c.h * c.s / 2;
      if (c.state === "loose") { let hit = 0; // bounce off the window edges
        if (c.x < hw && c.vx < 0 || c.x > W() - hw && c.vx > 0) { c.vx *= -1; hit = 1; } if (c.y < hh && c.vy < 0 || c.y > V() - hh && c.vy > 0) { c.vy *= -1; hit = 2; }
        if (hit) { c.wz *= -1; const x = hit === 1 ? (c.x < W() / 2 ? 0 : W()) : c.x, y = hit === 2 ? (c.y < V() / 2 ? 0 : V()) : c.y; star(x, y, 60, c.col); sparks(x, y, 7, 110, c.col); shake = Math.max(shake, 5); c.x = clamp(c.x, hw, W() - hw); c.y = clamp(c.y, hh, V() - hh); } }
      else if (c.x < -hh || c.x > W() + hh || c.y < -hh || c.y > V() + hh) { c.state = "gone"; c.el.style.display = "none"; blast(clamp(c.x, 0, W()), clamp(c.y, 0, V()), c.col); } } };
  const draw = () => {
    // Sphere of inverted colour: bursts open from the cards, hues sliding, then snaps shut on them.
    const r = t < .6 ? out(t / .6) : 1 - io(clamp((t - .72) / (INV - .72), 0, 1)), on = t < INV;
    inv.style.display = on ? "" : "none";
    if (on) { inv.style.clipPath = `circle(${far * r}px at ${cx}px ${cy}px)`; inv.style.backdropFilter = inv.style.webkitBackdropFilter = `invert(1) hue-rotate(${Math.round(-60 + t * 300)}deg) saturate(1.7)`; }
    const g = clamp((t - .3) / .3, 0, 1) * (1 - clamp((t - GO) / .25, 0, 1)); grey.style.opacity = g;
    text.forEach(e => e.style.filter = g ? `grayscale(${g}) contrast(${1 + .1 * g}) brightness(${1 - .4 * g})` : ""); // the text is above the grey layer, so it's greyed to match
    ctx.forEach(g => g.clearRect(0, 0, W(), V()));
    if (on) { const g = ctx[1]; g.lineWidth = 14; g.strokeStyle = "rgba(255,255,255,.8)"; [1, .8, .62].forEach((m, i) => { g.globalAlpha = 1 - i * .3; g.beginPath(); g.arc(cx, cy, far * r * m, 0, Math.PI * 2); g.stroke(); }); g.globalAlpha = 1; }
    cs.forEach(c => { if (c.state === "loose" || c.state === "leaving") { c.trail.push([c.x, c.y, c.rz]); } if (c.trail.length > 9 || c.state === "gone") c.trail.shift();
      c.trail.forEach(([x, y, a], i) => { const g = ctx[0]; g.save(); g.globalAlpha = .05 + i * .045; g.translate(x, y); g.rotate(a * Math.PI / 180); g.fillStyle = c.col; g.fillRect(-c.w * c.s / 2, -c.h * c.s / 2, c.w * c.s, c.h * c.s); g.restore(); });
      c.el.style.transform = T(c.x - c.ox + c.jx, c.y - c.oy + c.jy, c.rx, c.rz, c.s); });
    for (let i = fx.length; i--;) { const f = fx[i], p = (t - f.t0) / f.d; if (p >= 1) { fx.splice(i, 1); continue; } const g = ctx[f.g]; g.save(); f.draw(g, Math.max(0, p)); g.restore(); }
    const y = shake > .4 ? `0 ${Math.sin(t * 95) * shake}px` : ""; shaky.forEach(e => e.style.translate = y); // up and down only, so no sideways scrollbar
  };
  return new Promise(done => { let last = null, acc = 0;
    const tick = now => { if (last == null) last = now; acc = Math.min(acc + (now - last) / 1000, .1); last = now;
      try { while (acc >= DT) { step(); acc -= DT; } draw();
        if (t < 8 && (cs.some(c => c.state !== "gone") || fx.length)) return requestAnimationFrame(tick);
      } catch (e) { console.error(e); } // never leave the page grey: fall through to the cleanup
      text.forEach(e => e.style.filter = ""); shaky.forEach(e => e.style.translate = ""); root.classList.remove("smashing"); layer.remove(); over.remove(); done(); };
    requestAnimationFrame(tick); });
}
