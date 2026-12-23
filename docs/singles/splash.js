// A card just added lands on its line with an ultimate, taking turns: Jinx's rocket and graffiti, Ziggs's bomb, Lux's beam.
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
const canvas = (w, h, x, y) => { const c = document.createElement("canvas"); c.width = w * 2; c.height = h * 2; c.style.cssText = `width:${w}px;height:${h}px;left:${-x}px;top:${-y}px;transform-origin:${x}px ${y}px`; return c; };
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

// Ziggs: the ground flashes, a fireball climbs out from behind the card and rolls into a skull-faced mushroom cloud.
const HOT = "255,240,160", GOLD = "255,184,46", FIRE = "255,104,8", RED = "214,52,6", SMOKE = "96,40,16";
// The mark painted on his bombs: a wide lopsided head, two huge uneven eyes, a tiny nose and a stub of a jaw
const ZIGGS = new Path2D("M-36-7C-35-19-27-27-17-28C-12-31-8-30-3-29C7-31 20-28 27-21C35-14 38-5 35 3C32 12 24 18 16 22C17 26 16 30 15 33C4 36-10 35-20 32C-23 28-23 24-21 20C-20 18-21 17-22 15C-27 14-32 13-34 9C-36 4-37-1-36-7Z"
  + "M-29-5C-27-14-20-20-12-22C-8-23-4-23-3-20C-2-12-3-4-6 3C-8 8-10 11-14 10C-19 8-24 10-27 6C-30 3-30-1-29-5Z"
  + "M9-20C16-23 25-18 29-10C33-3 30 5 25 10C20 15 14 19 11 18C8 13 5 9 6 2C7-6 6-14 9-20Z"
  + "M-3 12L2 23L-9 23Z");
function cloud(ground, g, t) { // one frame; (0, 0) is where the card landed, t is ms since then
  const puff = (x, y, r, a, hot) => { g.fillStyle = radial(g, x - r * .15, y - r * .25, r, hot ? [[0, HOT, a], [.35, GOLD, a * .85], [.7, FIRE, a * .5], [1, RED, 0]] : [[0, GOLD, a], [.4, FIRE, a * .8], [.75, SMOKE, a * .45], [1, SMOKE, 0]]); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const up = ease(t / 850), late = clamp((t - 850) / 500), R = 14 + 32 * up + 5 * late, top = -16 - 58 * up - 5 * late, wave = ease(t / 650), dying = 1 - clamp(t / 900);
  // Blast wave and glow on the ground, seen from above at an angle
  ground.save(); ground.scale(1, .42);
  ground.fillStyle = radial(ground, 0, 0, 60 + 80 * wave, [[0, GOLD, .55 * (1 - late)], [.45, FIRE, .32 * (1 - late * .8)], [1, FIRE, 0]]); ground.beginPath(); ground.arc(0, 0, 60 + 80 * wave, 0, 7); ground.fill();
  if (dying) { const q = 20 + 165 * wave; ground.fillStyle = radial(ground, 0, 0, q, [[0, FIRE, 0], [.62, FIRE, .12 * dying], [.86, GOLD, .65 * dying], [.93, HOT, .8 * dying], [1, FIRE, 0]]); ground.beginPath(); ground.arc(0, 0, q, 0, 7); ground.fill(); }
  ground.restore();
  // Stem
  for (let i = 0; i < 10; i++) { const f = i / 9; puff(Math.sin(i * 2.1 + t / 260) * 4, -22 + (top + 22 + R * .5) * f, 11 + 8 * Math.abs(f - .35) + 3 * up, .5, i % 2); }
  // Rolling cap: smoky puffs at the back, brighter ones in front
  for (let i = 0; i < 15; i++) { const a = i / 15 * 2 * Math.PI + t / 1700; puff(Math.cos(a) * R * .85, top + Math.sin(a) * R * .55, R * (.5 + .12 * Math.sin(i * 1.7 + t / 330)), .62, false); }
  for (let i = 0; i < 9; i++) { const a = i / 9 * 2 * Math.PI - t / 1300; puff(Math.cos(a) * R * .5, top + Math.sin(a) * R * .34, R * .55, .42, true); }
  // Skull in the cap
  const seen = ease((t - 260) / 420); if (seen) {
    g.save(); g.translate(0, top + R * .1); g.scale(R / 46 * (.7 + .3 * seen), R / 46 * (.7 + .3 * seen)); g.globalAlpha = seen * (1 - late * .5);
    // a smouldering red bomb behind, so the painted mark stands out from the fire
    g.fillStyle = radial(g, -4, -4, 47, [[0, "168,22,18", .94], [.6, "134,14,14", .9], [.85, "110,12,10", .55], [1, RED, 0]]); g.beginPath(); g.arc(0, 0, 47, 0, 7); g.fill();
    g.fillStyle = radial(g, -6, -12, 60, [[0, "255,255,246", .97], [.55, "255,244,212", .92], [1, "255,206,130", .75]]);
    g.shadowColor = `rgba(${GOLD},.45)`; g.shadowBlur = 6; g.fill(ZIGGS, "evenodd"); g.shadowBlur = 0;
    // Bomb fuse, still fizzing
    g.strokeStyle = `rgba(${SMOKE},.7)`; g.lineWidth = 2.6; g.beginPath(); g.moveTo(6, -35); g.quadraticCurveTo(10, -50, 22, -48); g.stroke();
    const z = 9 + 3 * Math.sin(t / 45); g.fillStyle = radial(g, 22, -48, z, [[0, "255,255,240", 1], [.35, GOLD, .8], [1, FIRE, 0]]); g.beginPath(); g.arc(22, -48, z, 0, 7); g.fill();
    g.restore();
  }
  // Sparks thrown out along the ground and up
  const fly = ease(t / 900), glow = 1 - clamp((t - 250) / 850); if (glow) for (let i = 0; i < 24; i++) {
    const a = i * 2.4, d = (55 + (i * 37) % 85) * fly, dx = Math.cos(a), dy = Math.sin(a) * .62 - .12, l = 6 + (i * 13) % 14, x = dx * d, y = dy * d, f = g.createLinearGradient(x, y, x + dx * l, y + dy * l);
    f.addColorStop(0, `rgba(${FIRE},0)`); f.addColorStop(1, `rgba(${i % 3 ? GOLD : HOT},${glow})`); g.strokeStyle = f; g.lineWidth = 2; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * l, y + dy * l); g.stroke();
  }
}
function ziggs(low, high) {
  const base = canvas(380, 180, 190, 90), c = canvas(380, 300, 190, 225), under = base.getContext("2d"), g = c.getContext("2d"); low.append(base);
  high.innerHTML = `<b class="flash fire"></b>`;
  play(high.firstChild, [{ transform: "scale(.1)", opacity: 1 }, { transform: "scale(1.1)", opacity: 1, offset: .4 }, { transform: "scale(1.5)", opacity: 0 }], 420);
  high.append(c);
  const clock = c.animate([], { duration: 2800, delay: HIT }); // drawn from the animation's own time, so it can be paused and stepped
  requestAnimationFrame(function step() {
    if (!c.isConnected || clock.playState === "finished") return;
    const t = clock.currentTime - HIT; for (const x of [under, g]) { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, x.canvas.width, x.canvas.height); }
    if (t > 0) { under.setTransform(2, 0, 0, 2, 380, 180); g.setTransform(2, 0, 0, 2, 380, 450); cloud(under, g, t); }
    requestAnimationFrame(step);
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

let n = 0;
export function splash(host) {
  host.querySelectorAll(".boom").forEach(x => x.remove());
  const low = document.createElement("i"), high = document.createElement("i"), k = n++;
  low.className = "boom low"; high.className = "boom high"; low.ariaHidden = high.ariaHidden = "true"; host.append(low, high);
  const [effect, end] = [[jinx, 800], [ziggs, 1000], [lux, 1300]][k % 3]; effect(low, high, k); // end: ms until it has played out
  // Gone half a second after it has played.
  for (const x of [low, high]) x.animate({ opacity: [1, 0] }, { duration: 300, delay: end + 200, easing: "ease-in-out", fill: "forwards" }).onfinish = () => x.remove();
}
