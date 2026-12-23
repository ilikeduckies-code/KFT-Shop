// Easter egg: the "Load-bearing checkbox" in the footer (index.html). Untick it and every card on the page pours down like a
// waterfall, limp as a rag doll, and piles up at the bottom; tick it and they fall back up. Loaded on the first untick only.
// Matter.js (MIT) does the falling and stacking; each card is drawn here in slices along a curve, so it can bend.
const MAX = 150, SLICES = 10; // shortcut: at most 150 cards fall (all of them still vanish), raise it if phones cope
const STEP = 1000 / 60, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let run = null;

const loadMatter = () => window.Matter ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js"; s.integrity = "sha384-ZRKYEXtLBVeqs9z1WxyeKutCqnkqolS/r1EUWuoUpG4ZKbnRAIXnHhHdnNuiB6CL"; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = () => { s.remove(); no(Error("physics did not load")); }; document.head.append(s); });

function clear() { if (!run) return; cancelAnimationFrame(run.raf); run.cv.remove(); run = null; document.documentElement.classList.remove("fallen"); }

export async function drop(box) {
  await loadMatter();
  if (box.checked) return; // ticked again while it loaded
  clear();
  const M = window.Matter, calm = matchMedia("(prefers-reduced-motion: reduce)").matches, footer = box.closest("footer"), bar = document.querySelector(".mbar");
  const W = footer.clientWidth, H = innerHeight, ground = H - (bar ? bar.offsetHeight : 0); // land on top of the phones' request bar
  const imgs = [...document.querySelectorAll(".fan:not(.off) .card img, .grid .face img")].slice(0, MAX);
  const w = clamp(Math.sqrt(W * H * .5 / Math.max(imgs.length, 1)), 34, 150), h = w * 1.397;
  const cv = document.createElement("canvas"); cv.className = "fall"; cv.setAttribute("aria-hidden", "true");
  const q = Math.min(devicePixelRatio || 1, 2); cv.width = W * q; cv.height = H * q; cv.style.height = H + "px"; const g = cv.getContext("2d");
  const fixed = { isStatic: true, friction: .6 }, engine = M.Engine.create({ enableSleeping: true }), floor = M.Bodies.rectangle(W / 2, ground + 100 - h * .1, W * 3, 200, fixed);
  M.Composite.add(engine.world, [floor, M.Bodies.rectangle(-100, 0, 200, H * 10, fixed), M.Bodies.rectangle(W + 100, 0, 200, H * 10, fixed)]);
  const cards = imgs.map(el => {
    // Each picture is shrunk to its drawn size once, corners rounded, so every frame after that is cheap. Green until it loads.
    const face = document.createElement("canvas"), fw = face.width = Math.ceil(w * q), fh = face.height = Math.ceil(h * q), f = face.getContext("2d"), img = new Image();
    f.beginPath(); f.roundRect(0, 0, fw, fh, fw * .05); f.clip(); f.fillStyle = "#1B4526"; f.fillRect(0, 0, fw, fh);
    img.onload = () => { if (img.naturalWidth > img.naturalHeight) { f.translate(fw, 0); f.rotate(Math.PI / 2); f.drawImage(img, 0, 0, fh, fw); } else f.drawImage(img, 0, 0, fw, fh); if (calm) draw(); }; // battlefields are printed sideways
    img.src = el.currentSrc || el.src;
    // The solid part is smaller than the card, so cards overlap in the pile the way real ones do.
    const b = M.Bodies.rectangle(W * (.2 + Math.random() * .6), -h, w * .66, h * .66, { restitution: .28, friction: .35, frictionAir: .012, density: .002, angle: (Math.random() - .5) * 2 });
    M.Body.setVelocity(b, { x: (Math.random() - .5) * 9, y: 6 }); M.Body.setAngularVelocity(b, (Math.random() - .5) * .3);
    return { b, face, bend: 0, v: 0 };
  });
  let n = 0, last = 0, owed = 0, up = 0;
  const step = () => {
    if (n % 4 === 0 && cards[n / 4]) M.Composite.add(engine.world, cards[n / 4].b); // one card every 4 steps makes the waterfall
    n++; M.Engine.update(engine, STEP);
    for (const c of cards) { // limp: the ends lag behind the middle on a loose spring (radians, end to end)
      const { angularVelocity: a, velocity: v, angle } = c.b, side = v.x * Math.cos(angle) + v.y * Math.sin(angle);
      c.v = (c.v + (clamp(a * 7 + side * .11, -1.5, 1.5) - c.bend) * .1) * .86; c.bend += c.v;
    }
  };
  const draw = () => {
    g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, W, H);
    for (const { b, face, bend } of cards) {
      if (b.position.y < -h * 1.2) continue;
      const fw = face.width, fh = face.height / SLICES, sh = h / SLICES, cos = Math.cos(b.angle), sin = Math.sin(b.angle);
      const lean = v => bend * v * v / h * .7; // how far the card's spine has bent sideways at height v (0 = middle)
      for (let i = 0; i < SLICES; i++) { // each slice is slanted to meet the next, so the edges stay one smooth curve
        const v = i * sh - h / 2, s = (lean(v + sh) - lean(v)) / sh, u = lean(v) - s * v;
        g.setTransform(q * cos, q * sin, q * (cos * s - sin), q * (sin * s + cos), q * (b.position.x + cos * u), q * (b.position.y + sin * u));
        const over = i < SLICES - 1 ? 1 : 0; // overlap by a pixel so no seams show
        g.drawImage(face, 0, i * fh, fw, fh + over * q, -w / 2, v, w, sh + over);
      }
    }
  };
  const tick = now => {
    if (!run || run.cv !== cv) return;
    owed = Math.min(owed + (last ? now - last : 0), 60); last = now;
    while (owed >= STEP) { step(); owed -= STEP; if (up && ++up > 90) return clear(); }
    draw();
    const poured = n > cards.length * 4;
    if (up || !poured || n < cards.length * 4 + 900 && !cards.every(c => c.b.isSleeping)) run.raf = requestAnimationFrame(tick);
  };
  footer.append(cv); document.documentElement.classList.add("fallen");
  run = { cv, raf: 0, lift() {
    if (calm) return clear();
    up = 1; document.documentElement.classList.remove("fallen"); engine.enableSleeping = false; engine.gravity.y = -2.2; M.Composite.remove(engine.world, floor); cards.forEach(c => M.Sleeping.set(c.b, false));
    cancelAnimationFrame(run.raf); last = 0; run.raf = requestAnimationFrame(tick);
  } };
  footer.scrollIntoView({ block: "end", behavior: calm ? "auto" : "smooth" });
  if (calm) { while (n < cards.length * 4 + 500) step(); draw(); return; } // reduced motion: straight to the finished pile
  run.raf = requestAnimationFrame(tick);
}
export const lift = () => run && run.lift();
let wide = innerWidth;
addEventListener("resize", () => { if (innerWidth === wide) return; wide = innerWidth; if (run) { clear(); const box = document.getElementById("bearing"); if (box) box.checked = true; } }); // the pile is built for one width
