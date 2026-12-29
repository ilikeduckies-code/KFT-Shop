// A card just added lands on its line with an ultimate, taking turns: Jinx's graffiti, Ziggs's bomb, Lux's beam, Cho'Gath's bite, Miss Fortune's bullets.
// They nod to League of Legends; every shape here is drawn by this file, no Riot art.
const W = 380, H = 230, X = 130, Y = 110; // splash size, and where in it the card hits
const PINK = "255,46,147", CYAN = "25,214,255", VIOLET = "122,43,255", YELLOW = "255,232,92";

// Spray paint, drawn once per look: gradient splat, mist, speckle, drips and stray drops, all see-through.
function paint(seed) {
  const c = document.createElement("canvas"); c.width = W * 2; c.height = H * 2;
  const g = c.getContext("2d"); g.scale(2, 2);
  const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, soft = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const glow = (x, y, r, stops) => { const f = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, rgb, a]) => f.addColorStop(at, `rgba(${rgb},${a})`)); return f; };
  const dot = (x, y, r, rgb, a) => { g.fillStyle = `rgba(${rgb},${a})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const blob = (x, y, size, stretch, fill) => { // uneven round shape with a few long fingers, pulled to the right like a blast
    const n = 26, pts = Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, r = size * (i % 2 ? .62 + rnd() * .2 : .8 + rnd() ** 2 * .75); return [x + Math.cos(a) * r * (1 + stretch * Math.max(0, Math.cos(a))), y + Math.sin(a) * r * .8]; });
    const mid = i => { const p = pts[i % n], q = pts[(i + 1) % n]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
    g.beginPath(); g.moveTo(...mid(0)); for (let i = 1; i <= n; i++) g.quadraticCurveTo(...pts[i % n], ...mid(i)); g.fillStyle = fill; g.fill();
  };
  // Soft mist first, then the splats on top of each other so the colours mix.
  g.fillStyle = glow(X + 30, Y, 105, [[0, VIOLET, .3], [.55, PINK, .14], [1, PINK, 0]]); g.fillRect(0, 0, W, H);
  blob(X + 26, Y + 6, 64, 1.2, glow(X, Y, 200, [[0, CYAN, .6], [.4, CYAN, .34], [1, VIOLET, .02]]));
  blob(X, Y, 58, 1.7, glow(X - 6, Y - 6, 195, [[0, YELLOW, .75], [.16, PINK, .72], [.5, PINK, .42], [.8, VIOLET, .22], [1, VIOLET, 0]]));
  for (let i = 0; i < 4; i++) { // drips
    const x = X - 34 + rnd() * 110, y = Y + 18 + rnd() * 12, len = 26 + rnd() * 40, rgb = i % 2 ? CYAN : PINK, f = g.createLinearGradient(0, y, 0, y + len);
    f.addColorStop(0, `rgba(${rgb},0)`); f.addColorStop(.4, `rgba(${rgb},.45)`); f.addColorStop(1, `rgba(${rgb},.2)`);
    g.strokeStyle = f; g.lineWidth = 2 + rnd() * 2; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + len); g.stroke();
  }
  for (let i = 0; i < 16; i++) { // stray drops flung outwards
    const a = rnd() * 6.3, d = 62 + rnd() * 48, x = X + Math.cos(a) * d * (Math.cos(a) > 0 ? 1.7 : 1), y = Y + Math.sin(a) * d * .85, r = 1.5 + rnd() * 5, rgb = [PINK, CYAN, VIOLET][i % 3];
    g.fillStyle = glow(x - r / 3, y - r / 3, r * 1.3, [[0, rgb, .75], [1, rgb, .2]]); g.beginPath(); g.ellipse(x, y, r * (1 + rnd()), r, a, 0, 7); g.fill();
  }
  g.globalCompositeOperation = "destination-out"; // paint misses bits of the wall
  for (let i = 0; i < 520; i++) dot(X + 25 + soft() * 150, Y + soft() * 80, .3 + rnd() * 1.1, "0,0,0", .35 + rnd() * .5);
  g.globalCompositeOperation = "source-over";
  for (let i = 0; i < 700; i++) dot(X + 25 + soft() * 200, Y + soft() * 112, .25 + rnd() * .9, [PINK, PINK, CYAN, VIOLET, YELLOW][i % 5], .2 + rnd() * .5);
  return c;
}
const JINX = [7, 1234, 90210].map(seed => { let c; return () => c ||= paint(seed); });

// Marker scribbles around the hit, drawn on stroke by stroke.
const SCRIBBLES = ["M58 40l20 20M79 38L57 62", "M196 32l11 17 9-19 11 19 10-17 9 18", "M292 134c-9-7-20 2-15 11s21 6 20-7-20-20-32-9-9 32 9 36", "M54 158l15-8-5 15 17-6", "M130 38V20M104 45L93 29M157 45l11-15", "M176 186c22-9 48-10 78-5M186 194c18-5 34-6 52-3"];
const HIT = 130, out = "cubic-bezier(.16,1,.3,1)"; // ms until the card lands
const play = (el, frames, duration, delay = HIT, easing = out) => el.animate(frames, { duration, delay, easing, fill: "both" });
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = v => 1 - (1 - clamp(v)) ** 3;
const canvas = (w, h, x, y) => { const c = document.createElement("canvas"); c.width = w * 2; c.height = h * 2; c.style.cssText = `width:${w}px;height:${h}px;left:${-x}px;top:${-y}px;transform-origin:${x}px ${y}px`; c.at = [x, y]; return c; };
const radial = (g, x, y, r, stops) => { const f = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, rgb, a]) => f.addColorStop(at, `rgba(${rgb},${a})`)); return f; };

let looks = 0;
function jinx(low, high, k) {
  const id = "ink" + k, pic = JINX[looks++ % JINX.length](), c = canvas(W, H, X, Y); c.getContext("2d").drawImage(pic, 0, 0);
  low.append(c);
  low.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="40" y1="20" x2="310" y2="190"><stop stop-color="rgb(${CYAN})"/><stop offset=".45" stop-color="rgb(${PINK})"/><stop offset="1" stop-color="rgb(${VIOLET})"/></linearGradient></defs>${SCRIBBLES.map(p => `<path d="${p}" pathLength="1" stroke="url(#${id})"/>`).join("")}</svg>`);
  high.innerHTML = `<b class="ring"></b><b class="flash"></b>${"<b class='bit'></b>".repeat(9)}`;
  play(c, [{ transform: "scale(.12)", opacity: 0 }, { opacity: 1, offset: .15 }, { transform: "scale(1)", opacity: 1 }], 420);
  low.querySelectorAll("path").forEach((p, i) => play(p, { strokeDashoffset: [1, 0], opacity: [1, 1] }, 260, HIT + 130 + i * 55, "ease-out"));
  const [ring, flash, ...bits] = high.children;
  play(flash, [{ transform: "scale(.1)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: .45 }, { transform: "scale(1.3)", opacity: 0 }], 400);
  play(ring, [{ transform: "scale(.15)", opacity: .9 }, { transform: "scale(1)", opacity: 0 }], 520);
  bits.forEach((b, i) => { const a = (i * 40 + k * 17) * Math.PI / 180, d = 58 + (i * 29) % 50, x = Math.cos(a) * d * 1.2, y = Math.sin(a) * d * .8; b.style.setProperty("--ink", [PINK, CYAN, YELLOW][i % 3]);
    play(b, [{ transform: "scale(1.2)", opacity: 1 }, { transform: `translate(${x}px,${y}px) scale(.9)`, opacity: .9, offset: .6 }, { transform: `translate(${x * 1.1}px,${y + 26}px) scale(.2)`, opacity: 0 }], 620); });
}

// One canvas effect: calls draw(t) every frame, t in ms since the card landed. Timed by an animation, so it can be paused and stepped.
function run(layers, ms, draw) {
  const clock = layers[0].animate([], { duration: ms, delay: HIT }), pens = layers.map(c => c.getContext("2d"));
  requestAnimationFrame(function step() {
    if (!layers[0].isConnected || clock.playState === "finished") return;
    pens.forEach((g, i) => { const c = layers[i], [x, y] = c.at; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(2, 0, 0, 2, x * 2, y * 2); });
    const t = clock.currentTime - HIT; if (t > 0) draw(t);
    requestAnimationFrame(step);
  });
}
const once = make => { let v; return () => v ||= make(); };
const pic = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), c); return c; };
const poly = (g, pts) => { g.beginPath(); pts.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.closePath(); };
const linear = (g, x, y, x2, y2, stops) => { const f = g.createLinearGradient(x, y, x2, y2); stops.forEach(([at, c]) => f.addColorStop(at, c)); return f; };
// Cloudy noise, 0 to 1: what makes the fire, smoke and skin look rough instead of flat.
function clouds(seed) {
  const v = Float32Array.from({ length: 4096 }, () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const at = (x, y) => { const i = Math.floor(x), j = Math.floor(y), s = f => f * f * (3 - 2 * f), a = s(x - i), b = s(y - j), p = (m, n) => v[(m & 63) + (n & 63) * 64]; return (p(i, j) * (1 - a) + p(i + 1, j) * a) * (1 - b) + (p(i, j + 1) * (1 - a) + p(i + 1, j + 1) * a) * b; };
  return (x, y) => at(x, y) * .5 + at(x * 2.1 + 9, y * 2.1) * .27 + at(x * 4.3, y * 4.3 + 5) * .15 + at(x * 8.6, y * 8.6) * .08;
}
const pixels = (w, h, colour) => pic(w, h, g => { const d = g.createImageData(w, h); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) d.data.set(colour(x / w * 2 - 1, y / h * 2 - 1), i); g.putImageData(d, 0, 0); });
const ramp = stops => h => { let i = 1; while (i < stops.length - 1 && h > stops[i][0]) i++; const [a, ...p] = stops[i - 1], [b, ...q] = stops[i], f = clamp((h - a) / (b - a)); return p.map((c, k) => c + (q[k] - c) * f); };
const fireRamp = ramp([[0, 70, 10, 4, 0], [.18, 110, 16, 6, 120], [.36, 205, 44, 8, 225], [.58, 255, 122, 20, 250], [.8, 255, 206, 84, 255], [1, 255, 250, 222, 255]]);
const smokeRamp = ramp([[0, 30, 22, 28, 0], [.25, 38, 28, 34, 90], [.55, 60, 44, 48, 200], [1, 122, 82, 70, 235]]);
const FLAMES = once(() => [3, 11, 29].map(s => { const n = clouds(s); return pixels(128, 128, (x, y) => { const f = n(x * 3 + 20, y * 3 + 20); return fireRamp(clamp((1 - Math.hypot(x, y)) * 1.15 + (f - .5) * 1.7) * clamp((1 - Math.hypot(x, y)) * 5)); }); }));
const SMOKES = once(() => [5, 17, 41].map(s => { const n = clouds(s); return pixels(128, 128, (x, y) => { const f = n(x * 3 + 20, y * 3 + 20), lit = (f - n(x * 3 + 19.7, y * 3 + 19.6)) * 2.4, [r, g, b, a] = smokeRamp(clamp((1 - Math.hypot(x, y)) * 1.3 + (f - .5) * 1.5) * clamp((1 - Math.hypot(x, y)) * 4)), k = 1 + lit; return [r * k, g * k, b * k, a]; }); }));
const stamp = (g, img, x, y, w, h, turn, a) => { if (a <= 0) return; g.save(); g.globalAlpha = Math.min(1, a); g.translate(x, y); g.rotate(turn); g.drawImage(img, -w / 2, -h / 2, w, h); g.restore(); };
const streak = (g, x, y, x2, y2, w, from, to) => { g.strokeStyle = linear(g, x, y, x2, y2, [[0, from], [1, to]]); g.lineWidth = w; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); };

// Ziggs: a red iron bomb with a steel skull bolted on drops onto the card, splits open with light, then blows up.
const HOT = "255,240,160", GOLD = "255,184,46", FIRE = "255,104,8", RED = "214,52,6";
const BOMB = once(() => pic(420, 480, g => { // 100 units to the edge of the ball
  g.translate(200, 285); g.scale(1.75, 1.75); g.save(); g.rotate(.34);
  // Fuse: twisted cord
  const cord = new Path2D("M4-112C10-132-8-140-4-154C-1-163 9-163 17-160"); g.lineCap = "round";
  for (const [w, c] of [[14, "#2a120c"], [10.5, "#7c3f22"], [4, "#c07a48"]]) { g.lineWidth = w; g.strokeStyle = c; g.stroke(cord); }
  g.setLineDash([2, 6]); g.lineWidth = 11; g.strokeStyle = "rgba(35,12,8,.6)"; g.stroke(cord); g.setLineDash([]);
  // Iron collar: two lugs and a ring
  const iron = (x, x2) => linear(g, x, 0, x2, 0, [[0, "#8d7cb4"], [.16, "#54467a"], [.55, "#372d55"], [.85, "#1d1733"], [1, "#4a3d72"]]);
  for (const s of [-1, 1]) { g.fillStyle = iron(-50, 50); poly(g, [[s * 26, -104], [s * 52, -98], [s * 58, -78], [s * 28, -84]]); g.fill(); g.strokeStyle = "rgba(190,175,235,.5)"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(s * 26, -104); g.lineTo(s * 52, -98); g.stroke(); }
  g.fillStyle = iron(-34, 34); g.beginPath(); g.ellipse(0, -112, 33, 8, 0, Math.PI, 0); g.lineTo(35, -88); g.lineTo(-35, -88); g.fill();
  g.fillStyle = "#6d5e98"; g.beginPath(); g.ellipse(0, -112, 33, 7.5, 0, 0, 7); g.fill(); g.fillStyle = "#2b2245"; g.beginPath(); g.ellipse(1, -111, 25, 5, 0, 0, 7); g.fill();
  g.restore();
  // Ball: lit from the top left, violet light bouncing up from below
  g.save(); g.beginPath(); g.arc(0, 0, 100, 0, 7); g.clip();
  const ball = g.createRadialGradient(-36, -52, 4, -6, -8, 116); [[0, "#ff8a58"], [.2, "#f04a2c"], [.5, "#c91a28"], [.78, "#710a1c"], [1, "#260512"]].forEach(s => ball.addColorStop(...s)); g.fillStyle = ball; g.fillRect(-100, -100, 200, 200);
  g.fillStyle = radial(g, -62, 74, 74, [[0, "140,60,190", .55], [1, "120,40,160", 0]]); g.fillRect(-100, -100, 200, 200);
  const n = clouds(77); g.globalAlpha = .2; g.globalCompositeOperation = "overlay"; g.drawImage(pixels(200, 200, (x, y) => { const f = 128 + (n(x * 6 + 20, y * 22 + x * 8 + 60) - .5) * 260; return [f, f, f, 255]; }), -100, -100, 200, 200); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  g.strokeStyle = "rgba(255,170,130,.5)"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 97, 3.5, 4.9); g.stroke();
  // Steel skull, lopsided and cut from plate: set into the ball, then its edges catch the light
  const skull = [[-14, -84], [0, -66], [40, -68], [60, -24], [50, -6], [20, 16], [-8, 22], [-11, 44], [-28, 42], [-24, 20], [-34, 18], [-41, 42], [-57, 36], [-50, 12], [-58, 9], [-67, 26], [-72, 10], [-65, -3], [-77, -32], [-66, -66]];
  const holes = [[[-64, -34], [-55, -58], [-25, -70], [-21, -56], [-45, -31]], [[-1, -46], [34, -55], [45, -28], [28, -10], [4, 0], [-10, -15]], [[-49, -9], [-26, -23], [-19, 4]]];
  g.lineJoin = "round"; g.shadowColor = "rgba(20,0,6,.9)"; g.shadowBlur = 9; poly(g, skull); g.lineWidth = 8; g.strokeStyle = "#3a0710"; g.stroke(); g.shadowBlur = 0;
  g.fillStyle = linear(g, -70, -80, 50, 40, [[0, "#c9bfba"], [.35, "#94898a"], [.7, "#6d6066"], [1, "#a77c78"]]); g.fill();
  g.save(); g.clip(); g.globalAlpha = .5; g.globalCompositeOperation = "overlay"; g.drawImage(pixels(150, 150, (x, y) => { const f = 255 * clamp((n(x * 3 + 9, y * 12 + 40) - .5) * 2.2 + .5); return [f, f, f, 150]; }), -80, -90, 145, 140); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  g.translate(1.6, 1.8); poly(g, skull); g.lineWidth = 3; g.strokeStyle = "rgba(255,240,232,.75)"; g.stroke(); g.restore();
  for (const h of holes) { poly(g, h); g.fillStyle = linear(g, h[0][0], -60, h[0][0] + 40, 0, [[0, "#6d0d16"], [.6, "#c4202c"], [1, "#ee3a48"]]); g.fill(); g.save(); g.clip(); g.translate(2, 3); poly(g, h); g.lineWidth = 7; g.strokeStyle = "rgba(38,2,10,.75)"; g.stroke(); g.restore(); poly(g, h); g.lineWidth = 1.6; g.strokeStyle = "rgba(30,8,14,.9)"; g.stroke(); g.save(); g.translate(-1, -1.4); g.strokeStyle = "rgba(255,235,225,.35)"; g.lineWidth = 1; g.stroke(); g.restore(); }
  g.fillStyle = radial(g, -44, -76, 34, [[0, "255,244,232", .95], [.35, "255,200,170", .4], [1, "255,150,120", 0]]); g.fillRect(-100, -100, 200, 200); // shine
  g.restore();
}));
const CRACKS = [[[58, -20], [68, -26], [76, -20], [88, -26]], [[58, -20], [66, -10], [64, 2], [76, 10]], [[66, -10], [82, -8], [94, -2]], [[20, 16], [26, 32], [20, 44], [30, 60]], [[-70, 12], [-80, 8], [-86, 16], [-96, 12]], [[-70, 12], [-76, 26], [-70, 40]]];
const LIGHT = [[62, -14, .02, 150, 13], [66, -20, -.13, 120, 8], [64, -4, .3, 125, 9], [-78, 14, 2.92, 130, 13], [-74, 24, 2.62, 95, 8], [22, 34, 1.25, 80, 7]]; // where it leaks: x, y, direction, reach, width
const BOOM = 430; // ms from landing to the blast
function blast(under, g, t) {
  if (t < BOOM) { // the bomb itself
    const down = clamp(t / 110), hop = Math.sin(clamp((t - 110) / 130) * Math.PI) * 5, hot = clamp((t - 170) / (BOOM - 170)) ** 1.6, swell = 1 + .09 * hot, shake = hot * 1.7;
    under.fillStyle = radial(under, 0, 0, 1, [[0, "20,4,10", .5 * down], [1, "20,4,10", 0]]); under.save(); under.translate(0, 30); under.scale(44, 13); under.beginPath(); under.arc(0, 0, 1, 0, 7); under.fill(); under.restore();
    g.save(); g.translate(Math.sin(t * 1.9) * shake, -70 * (1 - down ** 2) - hop - 4 + Math.cos(t * 2.3) * shake); g.rotate(-.5 * (1 - down)); g.scale(.36 * swell, .36 * swell);
    if (hot) { g.fillStyle = radial(g, 0, 0, 175, [[0, "255,40,30", .55 * hot], [1, "255,30,40", 0]]); g.beginPath(); g.arc(0, 0, 175, 0, 7); g.fill(); }
    g.drawImage(BOMB(), -200 / 1.75, -285 / 1.75, 240, 480 / 1.75);
    if (hot) {
      g.save(); g.beginPath(); g.arc(0, 0, 100, 0, 7); g.clip(); g.fillStyle = radial(g, 62, -12, 80, [[0, "255,220,190", hot], [.3, "255,70,70", .75 * hot], [1, "255,30,60", 0]]); g.fillRect(-100, -100, 200, 200); g.fillStyle = radial(g, -80, 14, 55, [[0, "255,220,190", hot], [.35, "255,70,60", .7 * hot], [1, "255,30,60", 0]]); g.fillRect(-100, -100, 200, 200); g.restore();
      g.lineJoin = "round"; for (const [w, c] of [[7, `rgba(255,50,40,${.6 * hot})`], [3, `rgba(255,235,205,${hot})`]]) { g.strokeStyle = c; g.lineWidth = w; for (const c2 of CRACKS) { g.beginPath(); c2.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.stroke(); } }
      LIGHT.forEach(([x, y, a, l, w], i) => { const s = clamp(hot * 1.5 - i * .07); if (!s) return; g.save(); g.translate(x, y); g.rotate(a); for (const [k, c] of [[1, "255,46,44"], [.42, "255,226,190"]]) { g.fillStyle = linear(g, 0, 0, l * s, 0, [[0, `rgba(${c},.95)`], [.45, `rgba(${c},.55)`], [1, `rgba(${c},0)`]]); poly(g, [[0, -w * .5 * k], [l * s, -w * 1.7 * k], [l * s, w * 1.7 * k], [0, w * .5 * k]]); g.fill(); } g.restore(); });
    }
    // Fuse spark
    g.translate(68, -146); g.fillStyle = radial(g, 0, 0, 34, [[0, "255,240,200", .95], [.3, "255,80,50", .7], [1, "255,40,40", 0]]); g.beginPath(); g.arc(0, 0, 34, 0, 7); g.fill();
    for (let i = 0; i < 6; i++) { const a = -1.9 + i * .55 + Math.sin(t / 23 + i) * .2, l = 24 + 14 * Math.sin(t / 17 + i * 2); streak(g, 0, 0, Math.cos(a) * l, Math.sin(a) * l, 5, "rgba(255,245,210,1)", "rgba(255,60,40,.15)"); }
    g.restore(); return;
  }
  const b = t - BOOM, fly = ease(b / 620), gone = clamp((b - 380) / 420);
  // Pressure ring and firelight on the ground
  under.save(); under.scale(1, .4); under.fillStyle = radial(under, 0, 0, 150, [[0, GOLD, .7 * (1 - gone)], [.5, FIRE, .3 * (1 - gone)], [1, FIRE, 0]]); under.beginPath(); under.arc(0, 0, 150, 0, 7); under.fill();
  const q = 30 + 120 * ease(b / 520), left = 1 - clamp(b / 520); if (left) { under.fillStyle = radial(under, 0, 0, q, [[0, RED, 0], [.7, RED, .08 * left], [.9, FIRE, .5 * left], [.96, HOT, .85 * left], [1, FIRE, 0]]); under.beginPath(); under.arc(0, 0, q, 0, 7); under.fill(); }
  under.restore();
  // Each puff bursts out as flame, cools and turns to smoke on its way up
  const F = FLAMES(), S = SMOKES(), puffs = Array.from({ length: 26 }, (_, i) => { const a = i * 2.4, far = Math.sqrt((i + .5) / 26), born = (i * 37 % 100) * .5, life = clamp((b - born) / 760), out = ease(life * 1.5); return { i, x: Math.cos(a) * far * 54 * out, y: Math.sin(a) * far * 34 * out - 8 - 26 * life ** 1.4, r: (20 + (i * 17) % 17) * (.45 + .75 * out), life, turn: i + life * (i % 2 ? .9 : -.9), far }; });
  for (const p of puffs) stamp(g, S[p.i % 3], p.x * 1.12, p.y * 1.1 - 6, p.r * 2.5, p.r * 2.5, -p.turn, p.life && .55 * clamp(p.life * 5) * (1 - clamp((p.life - .35) / .5)));
  for (const p of puffs) stamp(g, F[p.i % 3], p.x, p.y, p.r * 2.2, p.r * 2.2, p.turn, p.life && 1 - clamp((p.life - .22 - .22 * (1 - p.far)) / .34));
  const flash = 1 - clamp(b / 170); if (flash) { g.fillStyle = radial(g, 0, -4, 50 + 70 * (1 - flash), [[0, "255,255,246", flash], [.4, HOT, .85 * flash], [1, FIRE, 0]]); g.beginPath(); g.arc(0, -4, 120, 0, 7); g.fill(); }
  // Broken shell: red iron and steel, tumbling, with a hot trail
  for (let i = 0; i < 15; i++) { const a = i * 2.4 + .5, d = (70 + (i * 41) % 75) * fly, x = Math.cos(a) * d, y = Math.sin(a) * d * .68 - 26 * fly + 60 * (b / 800) ** 2, s = 3 + (i * 7) % 5, alpha = 1 - clamp((b - 420) / 260); if (!alpha) continue;
    streak(g, x * .72, y * .72, x, y, s * .7, `rgba(${FIRE},0)`, `rgba(${GOLD},${.7 * alpha * (1 - fly * .8)})`);
    g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(i + b / 90 * (i % 2 ? 1 : -1)); const k = [.4, 1.5, .7, 1.2][i % 4]; poly(g, i % 2 ? [[-s * k, -s * .3], [s * .1, -s], [s * 1.2, s * .2], [-s * .2, s * .5 * k]] : [[-s * 1.3, 0], [-s * .3, -s * .6 * k], [s, -s * .7], [s * .5, s * .1], [s * .9 * k, s * .6], [-s * .4, s * .5]]); g.fillStyle = i % 3 ? linear(g, -s, -s, s, s, [[0, "#d83a2c"], [.5, "#7a0f18"], [1, "#25050c"]]) : linear(g, -s, -s, s, s, [[0, "#ddd3cd"], [.5, "#7d7175"], [1, "#352c33"]]); g.fill(); g.strokeStyle = `rgba(255,150,70,${.9 * (1 - fly * .7)})`; g.lineWidth = .9; g.stroke(); g.restore(); }
  for (let i = 0; i < 26; i++) { const a = i * 2.4, d = (60 + (i * 53) % 105) * fly, l = (5 + i % 9) * (1.2 - fly), x = Math.cos(a), y = Math.sin(a) * .7, glow = 1 - clamp((b - 200) / 400); if (glow) streak(g, x * d, y * d - 8, x * (d + l), y * (d + l) - 8, 1.6, `rgba(${FIRE},0)`, `rgba(${i % 3 ? GOLD : HOT},${glow})`); }
}
function ziggs(low, high) {
  const base = canvas(380, 180, 190, 90), c = canvas(380, 300, 190, 170); low.append(base); high.append(c);
  run([c, base], 1700, t => blast(base.getContext("2d"), c.getContext("2d"), t));
}

// Cho'Gath: a purple maw opens around the card and bites it.
const JAW = [0, 1].map(lower => once(() => pic(480, 270, g => { // 160 x 90, the bite line along the bottom
  g.scale(3, 3); g.translate(80, 70); const n = clouds(lower ? 88 : 21), gum = x => -18 * Math.sqrt(Math.max(0, 1 - (x / 72) ** 2)) - 3;
  const fang = (x, len, w, dark) => { const y = gum(x) - 4, lean = -x * .2 + 2, tip = y + len;
    const body = () => { g.beginPath(); g.moveTo(x - w, y); g.bezierCurveTo(x - w * 1.15, y + len * .4, x + lean - w * .9, y + len * .72, x + lean, tip); g.bezierCurveTo(x + lean - w * .1, y + len * .72, x + w * .95, y + len * .42, x + w, y); g.closePath(); };
    body(); g.fillStyle = linear(g, 0, y, 0, tip, dark ? [[0, "#120a2c"], [.6, "#2c2466"], [1, "#6a68b8"]] : [[0, "#1d1250"], [.28, "#4a45ac"], [.68, "#97a0ea"], [1, "#f4f6ff"]]); g.fill();
    if (dark) return; g.save(); g.clip();
    g.fillStyle = linear(g, x - w, 0, x + w, 0, [[0, "rgba(255,255,255,0)"], [.3, "rgba(236,242,255,.6)"], [.46, "rgba(200,205,255,.1)"], [1, "rgba(18,8,60,.72)"]]); g.fillRect(x - w * 2, y, w * 4, len);
    g.strokeStyle = "rgba(24,12,70,.16)"; g.lineWidth = .5; for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(x - w, y + len * .1 * i); g.quadraticCurveTo(x, y + len * .1 * i + 2.4, x + w, y + len * .1 * i); g.stroke(); } g.restore();
    body(); g.strokeStyle = "rgba(14,6,40,.85)"; g.lineWidth = .9; g.stroke(); };
  for (let i = 0; i < 8; i++) { const x = -56 + i * 16 + (lower ? 0 : 6); fang(x, 20 - Math.abs(x) * .1, 4.4, true); } // back row
  // Hide: heavy lip with ridges, rough skin and a wet edge
  const lip = () => { g.beginPath(); g.moveTo(-78, 8); for (const [i, [x, y]] of [[-78, -14], [-66, -30], [-63, -45], [-46, -44], [-34, -62], [-20, -51], [2, -68], [13, -52], [33, -60], [42, -43], [62, -43], [64, -28], [78, -12], [78, 8]].entries()) i % 2 ? g.lineTo(x, y) : g.quadraticCurveTo(x * .94, y * .8, x, y); g.quadraticCurveTo(73, 1, 69, -3); for (let x = 68; x >= -68; x -= 4) g.lineTo(x, gum(x) + Math.sin(x * .8) * 1.3); g.quadraticCurveTo(-73, 1, -76, 6); g.closePath(); };
  lip(); g.fillStyle = linear(g, 0, -66, 0, 0, [[0, "#9a56c4"], [.35, "#64298f"], [.68, "#341055"], [1, "#a01a62"]]); g.fill(); g.save(); g.clip();
  g.globalCompositeOperation = "overlay"; g.drawImage(pixels(320, 160, (x, y) => { const f = n(x * 7 + 30, y * 4 + 30), e = 128 + 420 * (f - n(x * 7 + 29.75, y * 4 + 29.7)); return [e, e, e, 255]; }), -80, -68, 160, 78); g.globalCompositeOperation = "source-over";
  for (let i = 0; i < 9; i++) { const x = -64 + i * 16; g.strokeStyle = "rgba(14,3,30,.6)"; g.lineWidth = 2; g.beginPath(); g.moveTo(x * .7, gum(x * .7) - 3); g.quadraticCurveTo(x * .95, -44, x * 1.15, -70); g.stroke(); g.strokeStyle = "rgba(214,140,255,.42)"; g.lineWidth = .9; g.beginPath(); g.moveTo(x * .7 + 1.8, gum(x * .7) - 4); g.quadraticCurveTo(x * .95 + 1.8, -44, x * 1.15 + 1.8, -70); g.stroke(); }
  g.beginPath(); for (let x = -70; x <= 70; x += 3) g[x > -70 ? "lineTo" : "moveTo"](x, gum(x) - 2); g.strokeStyle = "rgba(255,70,150,.75)"; g.lineWidth = 5; g.stroke(); g.strokeStyle = "rgba(255,205,232,.8)"; g.lineWidth = 1; g.stroke(); g.restore();
  lip(); g.strokeStyle = "rgba(16,3,34,.9)"; g.lineWidth = 1.4; g.stroke();
  for (let i = 0; i < 5; i++) { const x = (lower ? -46 : -57) + i * 23 + (i * 13) % 5; fang(x, (i % 2 ? 32 : 41) - Math.abs(x) * .27, 8 - Math.abs(x) * .035, false);
    const y = gum(x); g.strokeStyle = "#8a1656"; g.lineWidth = 5; g.beginPath(); g.moveTo(x - 10, y - 4); g.quadraticCurveTo(x, y + 1.5, x + 10, y - 4); g.stroke(); g.strokeStyle = "rgba(255,170,212,.75)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 7, y - 3); g.quadraticCurveTo(x, y + .5, x + 7, y - 3); g.stroke(); } // gum over each root
})));
const SNAP = 330; // ms from landing to the bite
function maw(under, g, t) {
  const open = ease(t / 200), shut = clamp((t - 250) / (SNAP - 250)) ** 2, b = t - SNAP, away = ease((b - 260) / 300), gap = 38 * open * (1 - shut) - 9 * shut + 34 * away - (b > 0 ? 3 * Math.exp(-b / 60) : 0), seen = Math.min(open * 1.4, 1) * (1 - clamp((b - 260) / 260));
  const jolt = b > 0 ? Math.exp(-b / 70) * 4 : 0, size = .62 + .18 * open;
  // Throat, behind the card
  under.save(); under.globalAlpha = seen; under.scale(64 * size, (22 + gap) * size); under.fillStyle = radial(under, 0, 0, 1, [[0, "255,120,170", 1], [.4, "214,28,96", .97], [.8, "84,6,66", .95], [1, "30,2,40", .9]]); under.beginPath(); under.arc(0, 0, 1, 0, 7); under.fill(); under.restore();
  if (b > 0) { // torn light: crimson and violet spikes, and the bubble that bursts around the bite
    const go = ease(b / 420), left = 1 - clamp((b - 120) / 380);
    if (left) { for (let i = 0; i < 44; i++) { const a = i * 2.4, l = (75 + (i * 47) % 65) * go, w = 2.6 + i % 4 * 1.3, x = Math.cos(a), y = Math.sin(a) * .8; under.fillStyle = linear(under, x * l * .3, y * l * .3, x * l, y * l, [[0, `rgba(${i % 3 ? "226,24,72" : "190,70,255"},${.85 * left})`], [1, `rgba(${i % 3 ? "150,4,40" : "120,40,230"},0)`]]); poly(under, [[-y * w + x * 14, x * w + y * 14], [x * l, y * l], [y * w + x * 14, -x * w + y * 14]]); under.fill(); }
      const r = 34 + 46 * go; g.fillStyle = radial(g, 0, 0, r, [[0, "255,120,255", 0], [.72, "214,90,255", .1 * left], [.93, "255,150,240", .55 * left], [1, "255,220,255", 0]]); g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }
  }
  for (const s of [1, -1]) { g.save(); g.globalAlpha = seen; g.translate(Math.sin(t * .9) * jolt, -s * gap * size); g.scale(size, size * s); g.rotate(-.05 * (1 - shut)); g.drawImage(JAW[s > 0 ? 0 : 1](), -80, -70, 160, 90); g.restore(); }
  if (b > 0) {
    const flash = 1 - clamp(b / 150); if (flash) { g.save(); g.scale(1, .5); g.fillStyle = radial(g, 0, 0, 80, [[0, "255,255,255", flash], [.35, "255,130,245", .8 * flash], [1, "170,40,255", 0]]); g.beginPath(); g.arc(0, 0, 80, 0, 7); g.fill(); g.restore(); }
    for (let i = 0; i < 20; i++) { const a = i * 2.4, v = 45 + (i * 31) % 70, f = b / 620, left = 1 - clamp(f); if (!left) break; const x = Math.cos(a) * (24 + v * ease(f)), y = Math.sin(a) * (24 + v * ease(f)) * .6 + 46 * f * f, r = (1.2 + i % 4 * .8) * (.5 + .5 * left); g.fillStyle = radial(g, x - r * .3, y - r * .3, r * 1.4, [[0, "255,225,240", left], [.4, i % 3 ? "240,40,110" : "170,80,255", left], [1, "90,4,50", .8 * left]]); g.beginPath(); g.ellipse(x, y, r * (1.2 + 1.8 * left), r * .8, Math.atan2(y, x), 0, 7); g.fill(); }
  }
}
function chogath(low, high) {
  const back = canvas(300, 240, 150, 120), c = canvas(300, 240, 150, 120), card = low.parentElement.querySelector(":scope>img,:scope>.ph"); low.append(back); high.append(c); if (card) back.style.scale = c.style.scale = .66; // the request box clips at its edge, so the jaws stay inside it
  if (card) card.animate({ transform: ["none", "scale(.94,.72)", "scale(1.05,1.08)", "none"], offset: [0, .2, .6, 1] }, { duration: 300, delay: HIT * 2 + SNAP - 30, easing: "ease-out" });
  run([c, back], 1300, t => maw(back.getContext("2d"), c.getContext("2d"), t));
}

// Miss Fortune: five waves of burning bullets fan out from the card to the end of its line, behind the text.
const BULLETS = once(() => [13, 31, 57].map(s => { const n = clouds(s); return pic(192, 80, g => {
  g.drawImage(pixels(192, 80, (x, y) => { const u = (x + 1) / 2, head = clamp((1 - u) / .1), w = (.12 + .72 * u ** 1.5) * Math.sqrt(head), f = n(u * 5 + 10, y * 3.4 + 20); return fireRamp(clamp((1 - (y / (w + .01)) ** 2) * (.25 + u * .95) + (f - .52) * 2.3 * (1.15 - u * .6)) * clamp(u * 5)); }), 0, 0);
  g.fillStyle = linear(g, 0, 28, 0, 52, [[0, "#7a6a62"], [.35, "#3a2a2a"], [1, "#120808"]]); g.beginPath(); g.moveTo(142, 31); g.lineTo(160, 31); g.quadraticCurveTo(178, 33, 182, 40); g.quadraticCurveTo(178, 47, 160, 49); g.lineTo(142, 49); g.closePath(); g.fill();
  g.fillStyle = "rgba(255,225,170,.8)"; g.fillRect(146, 33, 20, 2.5); }); }));
const WAVES = 5, EVERY = 190, TRAVEL = 640; // ms between waves, and for one to cross the line
function fortune(low, high) {
  const host = low.parentElement, wide = host.clientWidth - low.offsetLeft, half = Math.min(host.clientHeight * .62, 48), c = canvas(wide, half * 2, 0, half), guns = canvas(120, 100, 40, 50);
  low.innerHTML = '<b class="beam"></b>'; low.firstChild.append(c); high.append(guns);
  const g = c.getContext("2d"), h = guns.getContext("2d"), edge = half * .8;
  run([c, guns], 1900, t => {
    const aim = ease(t / 160) * (1 - clamp((t - EVERY * (WAVES - 1) - 350) / 250)); // the cone she aims down
    if (aim) { g.fillStyle = linear(g, 0, 0, wide, 0, [[0, `rgba(40,170,205,${.2 * aim})`], [1, `rgba(40,170,205,${.05 * aim})`]]); poly(g, [[0, -3], [wide, -edge - 4], [wide, edge + 4], [0, 3]]); g.fill(); for (const s of [-1, 1]) streak(g, 0, 3 * s, wide * ease(t / 160), (edge + 4) * s * ease(t / 160), 2, `rgba(60,190,220,${.65 * aim})`, `rgba(60,190,220,${.25 * aim})`); }
    for (let w = 0; w < WAVES; w++) {
      const age = t - 60 - w * EVERY, p = age / TRAVEL; if (age < 0) break;
      const n = w % 2 ? 6 : 7;
      if (p < 1.15) for (let i = 0; i < n; i++) {
        const k = (i / (n - 1) * 2 - 1) * (w % 2 ? .84 : 1), x = 8 + p * (wide + 20) - 14 * k * k * p, y = k * edge * x / wide, turn = Math.atan2(k * edge, wide), s = .62 + .38 * clamp(p * 1.4);
        for (let j = 0; j < 3; j++) { const back = 34 + j * 17 + (i * 11 + w * 7) % 15, sx = x - back, sy = y - k * edge * back / wide + Math.sin(i * 5 + j * 3 + t / 70) * 3; if (sx > 10) { g.fillStyle = `rgba(${j % 2 ? GOLD : FIRE},${.75 - j * .2})`; g.beginPath(); g.arc(sx, sy, 1.3 - j * .25, 0, 7); g.fill(); } }
        g.save(); g.translate(x, y); g.rotate(turn); g.scale(s, s); g.drawImage(BULLETS()[(i + w + Math.floor(t / 55)) % 3], -46, -10, 48, 20); g.restore();
      }
      // Muzzle flash and a curl of gun smoke
      const f = 1 - clamp(age / 110); if (f) { h.fillStyle = radial(h, 6, 0, 26, [[0, "255,252,230", f], [.35, GOLD, .8 * f], [1, FIRE, 0]]); h.beginPath(); h.arc(6, 0, 26, 0, 7); h.fill(); for (let i = -2; i < 3; i++) streak(h, 6, 0, 6 + Math.cos(i * .32) * (44 - Math.abs(i) * 8), Math.sin(i * .32 + w) * 24 * (i ? 1 : .2), 4, `rgba(255,248,215,${f})`, `rgba(${FIRE},0)`); }
      const m = clamp(age / 480); if (m < 1) stamp(h, SMOKES()[w % 3], 14 + 20 * m, -6 - 22 * m, 18 + 26 * m, 18 + 26 * m, w + m, .3 * (1 - m));
    }
  });
}

// Lux: the card gathers light, a thin red line takes aim, then the beam fires out of it to the end of its line, behind the text.
let star = null; // a burst of light split into colours, drawn once
function burst() {
  if (star) return star; star = canvas(300, 300, 150, 150); const g = star.getContext("2d"); g.scale(2, 2); g.translate(150, 150);
  g.fillStyle = radial(g, 0, 0, 105, [[0, "255,244,190", .8], [.25, "255,214,110", .4], [.5, "120,225,255", .28], [.75, "176,120,255", .16], [1, "255,110,170", 0]]); g.beginPath(); g.arc(0, 0, 105, 0, 7); g.fill();
  for (let i = 0; i < 38; i++) { const l = 55 + (i * 47) % 90, w = .035 + (i * 7 % 5) * .012, hue = i * 137 % 360, f = g.createRadialGradient(0, 0, 0, 0, 0, l); f.addColorStop(0, `hsla(${hue},100%,85%,.7)`); f.addColorStop(.45, `hsla(${hue},95%,64%,.42)`); f.addColorStop(1, `hsla(${hue},95%,60%,0)`);
    g.save(); g.rotate(i * 2.4); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.lineTo(l, -l * w); g.lineTo(l, l * w); g.fill(); g.restore(); }
  g.fillStyle = radial(g, 0, 0, 40, [[0, "255,255,255", 1], [.45, "255,255,248", .9], [1, "255,240,180", 0]]); g.beginPath(); g.arc(0, 0, 40, 0, 7); g.fill();
  return star;
}
function lux(low, high) {
  const copy = () => { const c = canvas(300, 300, 150, 150); c.getContext("2d").drawImage(burst(), 0, 0); return c; }, back = copy(), front = copy();
  low.innerHTML = `<b class="beam" style="width:${low.parentElement.clientWidth - low.offsetLeft}px"><b class="aim"></b><b class="ray"></b></b>`; low.prepend(back);
  high.innerHTML = "<b class='bit'></b>".repeat(10); const bits = [...high.children]; high.append(front);
  const [aim, ray] = low.lastChild.children, FIRED = 520;
  bits.forEach((b, i) => { const a = i * 2.4, d = 34 + (i * 31) % 26; b.style.setProperty("--ink", ["255,214,110", "120,225,255", "255,120,180", "176,120,255"][i % 4]);
    play(b, [{ transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(.3)`, opacity: 0 }, { opacity: 1, offset: .4 }, { transform: "scale(.6)", opacity: 0 }], 300, HIT + i * 12, "cubic-bezier(.5,0,.9,.6)"); });
  play(aim, [{ transform: "scaleX(0)", opacity: .9 }, { transform: "none", opacity: .9, offset: .35 }, { transform: "none", opacity: .9, offset: .9 }, { transform: "none", opacity: 0 }], FIRED - HIT + 40, HIT, "linear");
  play(ray, [{ transform: "scale(0,.25)", opacity: 1 }, { transform: "scale(1,1)", opacity: 1, offset: .18 }, { transform: "scale(1,1.12)", opacity: 1, offset: .6 }, { transform: "scale(1,.02)", opacity: 0 }], 780, FIRED, "ease-out");
  play(front, [{ transform: "scale(.1) rotate(-20deg)", opacity: 0 }, { transform: "scale(.25)", opacity: .8, offset: .3 }, { transform: "scale(.5) rotate(8deg)", opacity: 1, offset: .45 }, { transform: "scale(.55) rotate(16deg)", opacity: .9, offset: .75 }, { transform: "scale(.35) rotate(24deg)", opacity: 0 }], 1250, HIT, "ease-out");
  play(back, [{ transform: "scale(.2,.15)", opacity: 0 }, { transform: "scale(.75,.4)", opacity: .75 }], 500, FIRED); // what's left behind the text
}

// Paint the artwork while the page is idle, so the first of each effect does not stutter.
if (!matchMedia("(prefers-reduced-motion:reduce)").matches) [BOMB, FLAMES, SMOKES, ...JAW, BULLETS].forEach(f => (window.requestIdleCallback || setTimeout)(f));
let n = 0;
export function splash(host) {
  host.querySelectorAll(".boom").forEach(x => x.remove());
  const low = document.createElement("i"), high = document.createElement("i"), k = n++;
  low.className = "boom low"; high.className = "boom high"; low.ariaHidden = high.ariaHidden = "true"; host.append(low, high);
  const [effect, end] = [[jinx, 800], [ziggs, 1150], [lux, 1300], [chogath, 900], [fortune, 1500]][k % 5]; effect(low, high, k); // end: ms until it has played out
  // Gone half a second after it has played.
  for (const x of [low, high]) x.animate({ opacity: [1, 0] }, { duration: 300, delay: end + 200, easing: "ease-in-out", fill: "forwards" }).onfinish = () => x.remove();
  host.getAnimations({ subtree: true }).forEach(a => a.playbackRate = 2); // everything above is timed at half speed; the card slamming in speeds up too, so it still lands on the hit
  return end / 2;
}
