// Pick up a card from the list and drag or flick it into the request box. Mouse: grab and throw. Touch: hold briefly, then flick (so normal scrolling still works).
// Cards have weight: they swing from the finger, and a slow or badly aimed flick falls to the bottom of the window, rocks, wiggles and hops back. A real throw that bounces into the box still counts.
// A card that missed can be grabbed again, in the air, on the ground or on its way back.
// Swinging the card in circles winds it up: it whirls on the finger and leaves up to 3 times as fast. The wind-up fades within a second or so of stopping.
// Starting on a price button throws that version; starting on the picture throws the first version that has a price.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HOLD = 200, SLOP = 8, MIN = 800; // ms before touch picks up; px of wobble allowed; px/s toward the box that counts as a flick
const GLIDE = 1500, FALL = 2600; // px/s²: a good throw glides, a bad one drops

// Winding up: `w` is how far the finger has turned lately (radians, + is clockwise). turned() is the turn from one stretch of the path to the next; a sharp reversal is a shake, not a circle.
export const turned = (ax, ay, bx, by) => { const a = Math.atan2(ax * by - ay * bx, ax * bx + ay * by); return Math.abs(a) > 2 ? 0 : a; };
export const power = w => clamp((Math.abs(w) - 4) / 8, 0, 1); // the curve of a normal flick is well under 4
export const heat = w => clamp((Math.abs(w) - 4) / 16, 0, 1); // how charged it looks (charge.js): keeps climbing after power is full, to about 3 turns a second

// Does a card thrown from (x, y) at (vx, vy) reach box r before it sinks to `floor`?
export function lands(x, y, vx, vy, r, floor, pad = 30) {
  const dx = clamp(x, r.left, r.right) - x, dy = clamp(y, r.top, r.bottom) - y, far = Math.hypot(dx, dy);
  if (!far) return true;
  if ((vx * dx + vy * dy) / far < MIN) return false; // too slow, or not thrown at the box
  for (let t = 0; t < 1.5; t += 1 / 120) {
    const px = x + vx * t, py = y + vy * t + GLIDE * t * t / 2;
    if (px > r.left - pad && px < r.right + pad && py > r.top - pad && py < r.bottom + pad) return true;
    if (py > floor) return false;
  }
  return false;
}

// Does a card that missed end up in box r after all, at (x, y)? Only if it was really thrown, not just dropped. onBar: it came down on the phone's bar, which is the box and the floor in one.
export const banked = (x, y, thrown, r, onBar) => thrown >= MIN && (onBar || (x > r.left && x < r.right && y > r.top && y < r.bottom));

// box(): the element to throw at. hold(on, over): a card was picked up / is over the box / was let go. add(id, ver): put it in the request. floor(): where dropped cards land. spot(): where good throws end up. charge(): loads the glow for a wound-up card (charge.js).
export function flick(grid, { box, hold, add, floor, spot, calm, charge }) {
  let d = null, glow = null;
  const faces = () => [...grid.querySelectorAll(".face:not(.lifted)"), box()];
  const visible = () => { const r = box().getBoundingClientRect(), y = v => clamp(v, 0, innerHeight); return { left: r.left, right: r.right, top: y(r.top), bottom: y(r.bottom) }; };
  const inside = r => d.px >= r.left && d.px <= r.right && d.py >= r.top && d.py <= r.bottom;
  const place = (g, x, y, rot, s) => { g._rot = rot; g._s = s; g.style.transform = `translate(${x}px,${y}px) rotate(${rot}rad) scale(${s})`; };
  // Calls tick(dt) for every 1/240 s that has passed, then draw(), until draw() returns true.
  const run = (tick, draw) => { let last = performance.now(); requestAnimationFrame(function step(now) { for (let t = clamp((now - last) / 1000, 0, .1); t > 0; t -= 1 / 240) tick(1 / 240); last = now; if (!draw()) requestAnimationFrame(step); }); };

  function lift() {
    clearTimeout(d.timer);
    if (!calm && !glow) { glow = () => {}; charge().then(f => glow = f, () => glow = null); } // without it the card just spins
    const r = d.face.getBoundingClientRect(), g = d.ghost = document.createElement("div");
    g.className = "card flick"; g.append(d.face.cloneNode(true)); g.insertAdjacentHTML("beforeend", `<span class="tagv">${d.btn.querySelector(".mv").innerHTML}</span>`);
    g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px`; g.style.transformOrigin = `${d.x0 - r.left}px ${d.y0 - r.top}px`; // turns around the finger
    document.body.append(g); d.face.classList.add("lifted"); d.rot = 0; g.addEventListener("dragstart", e => e.preventDefault());
    d.off = [r.left + r.width / 2 - d.x0, r.top + r.height / 2 - d.y0]; d.size = [r.width, r.height];
    carry();
  }
  // The card is in the hand: follows it and swings.
  function carry() {
    d.up = true; d.spin = d.wind = 0; d.bend = [d.px, d.py];
    try { grid.setPointerCapture(d.pid); } catch {} // already let go
    hold(true, false); move();
    const me = d; // the card swings on the finger and settles, like something with weight
    run(dt => {
      if (d !== me) return;
      d.wind *= 1 - dt; if (calm) return;
      const p = power(d.wind), full = Math.round(d.rot / (2 * Math.PI)) * 2 * Math.PI; // wound up it whirls with the finger, otherwise it hangs
      d.spin += (150 * Math.max(0, 1 - 3 * p) * (clamp(speed()[0] * .0004, -.45, .45) + full - d.rot) + 8 * p * d.wind - 8 * d.spin) * dt; d.rot += d.spin * dt;
    }, () => { if (d !== me) return true; hang(); glow?.(d.ghost, heat(d.wind), faces); });
  }
  // Grab a card that missed, `c`, where it is now, at whatever angle it lies.
  function regrab(e, g, c, card) {
    const x = e.clientX, y = e.clientY, [w, h] = c.size, cos = Math.cos(c.rot), sin = Math.sin(c.rot), dx = c.p[0] - x, dy = c.p[1] - y, off = [dx * cos + dy * sin, dy * cos - dx * sin]; // finger to middle, on the upright card
    d = { ...card, pid: e.pointerId, touch: e.pointerType === "touch", ghost: g, rot: c.rot, off, size: c.size, x0: x, y0: y, px: x, py: y, path: [[x, y, performance.now()]] };
    g.style.left = x + off[0] - w / 2 + "px"; g.style.top = y + off[1] - h / 2 + "px"; g.style.transformOrigin = `${w / 2 - off[0]}px ${h / 2 - off[1]}px`;
    carry();
  }
  function speed(ms = 80) { // over the last 80 ms, so a card held still before letting go isn't a flick
    const now = performance.now(), s = d.path.filter(p => now - p[2] < ms), a = s[0], b = s[s.length - 1];
    if (!a || b[2] - a[2] < 8) return [0, 0];
    const k = 1000 / (b[2] - a[2]); return [clamp((b[0] - a[0]) * k, -4000, 4000), clamp((b[1] - a[1]) * k, -4000, 4000)];
  }
  const hang = () => place(d.ghost, d.px - d.x0, d.py - d.y0, d.rot, size());
  const size = () => 1.04 + .1 * power(d.wind);
  function move() {
    const x = d.px - d.bend[0], y = d.py - d.bend[1];
    if (Math.hypot(x, y) > 12) { if (d.way) d.wind = clamp(d.wind + turned(...d.way, x, y), -24, 24); d.way = [x, y]; d.bend = [d.px, d.py]; }
    hang();
    const over = inside(visible()); if (over !== d.over) hold(true, d.over = over);
  }
  function release(cancelled) {
    const { ghost: g, face, id, ver, spin, px, py, off, size: wh } = d, rot = Math.atan2(Math.sin(d.rot), Math.cos(d.rot)), r = visible(), p1 = power(d.wind), top = clamp(heat(d.wind) * 2 - 1, 0, 1), s = size(), v = speed(p1 ? 45 : 80).map(n => n * (1 + 1.5 * p1 + .5 * top)), cos = Math.cos(rot), sin = Math.sin(rot);
    const p = [px + off[0] * cos - off[1] * sin, py + off[0] * sin + off[1] * cos], home = [d.x0 + off[0], d.y0 + off[1]]; // middle of the card, now and at rest
    let hit = !cancelled && (inside(r) || lands(...p, ...v, r, innerHeight));
    d = null; hold(false); glow?.(g, 0, faces);
    let done = false;
    const end = () => { if (done) return; done = true; face._back = null; face.classList.remove("lifted"); if (hit) { add(id, ver); g.animate({ opacity: [1, 0] }, { duration: 120 }).onfinish = () => g.remove(); } else g.remove(); };
    const c = { p, v, rot, spin: spin + v[0] * .0012, s, size: wh }; // position, speed, angle, turning speed, scale
    const draw = () => { if (!done) place(g, c.p[0] - home[0], c.p[1] - home[1], c.rot, c.s); return done; };
    if (calm) return end();
    g.style.transformOrigin = "50% 50%"; draw();
    setTimeout(end, hit ? 2500 : 6000); // always finishes, even if the browser pauses the animation
    if (hit) { face.classList.remove("lifted"); intoBox(c, r, spot(), draw, end); }
    else {
      face._back = end; g.classList.add("loose");
      const taken = () => { face._back = g.onpointerdown = null; g.classList.remove("loose"); };
      g.onpointerdown = e => { if (d || e.button || document.documentElement.classList.contains("fallen")) return; done = true; taken(); regrab(e, g, c, { face, id, ver }); };
      const back = () => goHome(c, face, home, draw, end);
      cancelled ? back() : drop(c, () => wiggle(c, draw, back), draw, () => { if (done) return; hit = true; taken(); face.classList.remove("lifted"); intoBox(c, null, spot(), draw, end); });
    }
  }
  // A spring pulling c.p to `to`, starting at the speed it already has.
  const spring = (c, to, k, dt) => { const damp = 1.64 * Math.sqrt(k); for (const i of [0, 1]) { c.v[i] += (k * (to[i] - c.p[i]) - damp * c.v[i]) * dt; c.p[i] += c.v[i] * dt; } };
  const gap = (c, to) => Math.hypot(to[0] - c.p[0], to[1] - c.p[1]);

  // Good throw: glides to the box, then shrinks into the list (`to` is the first line, where new cards appear). No r: it is there already.
  function intoBox(c, r, to, draw, end) {
    let from = 0, turn = 0;
    run(dt => {
      if (!from) {
        c.v[1] += GLIDE * dt; c.p[0] += c.v[0] * dt; c.p[1] += c.v[1] * dt; c.rot += c.spin * dt;
        if (!r || c.p[0] > r.left - 30 && c.p[0] < r.right + 30 && c.p[1] > r.top - 30 && c.p[1] < r.bottom + 30) { from = gap(c, to) || 1; turn = c.rot; c.v = c.v.map(n => clamp(n, -4000, 4000)); } // a wound-up card must not shoot past the box
      } else { spring(c, to, 190, dt); const f = clamp(gap(c, to) / from, 0, 1); c.s = .28 + .76 * f; c.rot = turn * f; }
    }, () => { if (from && gap(c, to) < 14) end(); return draw(); });
  }
  // Bad throw: a stiff card falling in the window. Its corners hit the floor and the sides, so it bounces, tips and rocks until it lies still, or bounces into the box (`caught`).
  function drop(c, then, draw, caught) {
    const [w, h] = c.size, inertia = (w * w + h * h) / 12; let still = 0, t = 0, got = false; const thrown = Math.hypot(...c.v);
    const bump = (rx, ry, nx, ny, deep) => { // corner (rx, ry) from the middle is `deep` px past a surface that pushes along (nx, ny)
      c.p[0] += nx * deep * .4; c.p[1] += ny * deep * .4;
      const vx = c.v[0] - c.spin * ry, vy = c.v[1] + c.spin * rx, into = vx * nx + vy * ny; if (into > 0) return;
      const push = (x, y, j) => { c.v[0] += x * j; c.v[1] += y * j; c.spin += (rx * y - ry * x) * j / inertia; }, ease = (x, y) => 1 + (rx * y - ry * x) ** 2 / inertia;
      const j = -(1 + (into < -120 ? .32 : 0)) * into / ease(nx, ny), along = -vx * ny + vy * nx; push(nx, ny, j); push(-ny, nx, clamp(-along / ease(-ny, nx), -.35 * j, .35 * j));
    };
    run(dt => {
      if (got || still > .15) return; t += dt;
      c.v[1] += FALL * dt; c.p[0] += c.v[0] * dt; c.p[1] += c.v[1] * dt; c.rot += c.spin * dt; c.s += (1 - c.s) * .02;
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot), ground = floor(), r = visible(); let onBar = false;
      for (const [a, b] of [[-w, -h], [w, -h], [w, h], [-w, h]]) {
        const rx = (a * cos - b * sin) / 2, ry = (a * sin + b * cos) / 2, x = c.p[0] + rx, y = c.p[1] + ry;
        if (y > ground) { bump(rx, ry, 0, -1, y - ground); onBar ||= ground < innerHeight; }
        if (y < -innerHeight) bump(rx, ry, 0, 1, -innerHeight - y); // a hard throw straight up comes back in time
        if (x < 0) bump(rx, ry, 1, 0, -x); else if (x > innerWidth) bump(rx, ry, -1, 0, x - innerWidth);
      }
      got = banked(...c.p, thrown, r, onBar);
      still = t > 3 ? 1 : Math.hypot(...c.v) < 25 && Math.abs(c.spin) < .25 && c.p[1] > ground - Math.hypot(w, h) / 2 - 5 ? still + dt : 0;
    }, () => { if (got) { draw(); caught(); return true; } if (still > .15) { draw(); then(); return true; } return draw(); });
  }
  // On the ground: lies still a moment, then a short shake, tipping from one bottom corner to the other.
  function wiggle(c, draw, then) {
    const y = c.p[1], rot = c.rot, side = Math.abs(Math.cos(rot)) > .7 ? c.size[0] : c.size[1]; let t = 0;
    run(dt => { t = Math.min(1.05, t + dt); const u = Math.max(0, t - .25) / .8, a = .17 * Math.sin(u * Math.PI) * Math.sin(u * 8 * Math.PI); c.rot = rot + a; c.p[1] = y - Math.abs(Math.sin(a)) * side / 2; }, () => { if (t >= 1.05) { c.v = [0, 0]; then(); return true; } return draw(); });
  }
  // Hop back to its place in the list, wherever that has scrolled to.
  function goHome(c, face, home, draw, end) {
    const turns = Math.round(c.rot / (2 * Math.PI)) * 2 * Math.PI, rot = c.rot - turns, to = [...home]; let from = 0;
    run(dt => { spring(c, to, 130, dt); const f = clamp(gap(c, to) / from, 0, 1); c.rot = turns + rot * f; c.s = 1 + (c.s - 1) * f; }, () => {
      const r = face.getBoundingClientRect(); if (!face.isConnected) { end(); return true; } // the list changed while it was away
      to[0] = r.left + r.width / 2; to[1] = r.top + r.height / 2; from ||= gap(c, to) || 1;
      if (gap(c, to) < .8 && Math.hypot(...c.v) < 25) end(); return draw(); });
  }

  grid.addEventListener("pointerdown", e => {
    if (d || e.button || document.documentElement.classList.contains("fallen")) return; // one card at a time; nothing to grab while the cards are down
    const grip = e.target.closest(".face,.vers button:not(:disabled)"), card = grip && grip.closest(".card"), btn = card && (grip.matches("button") ? grip : card.querySelector(".vers button:not(:disabled)"));
    if (!btn) return;
    const f = card.querySelector(".face"); if (f._back) f._back(); // its last throw is still on the ground: back in the hand
    d = { pid: e.pointerId, touch: e.pointerType === "touch", face: f, btn, id: +card.dataset.id, ver: btn.dataset.v, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, path: [[e.clientX, e.clientY, performance.now()]] };
    if (d.touch) d.timer = setTimeout(lift, HOLD);
  });
  addEventListener("pointermove", e => {
    if (!d || e.pointerId !== d.pid) return;
    d.px = e.clientX; d.py = e.clientY; d.path.push([d.px, d.py, performance.now()]); if (d.path.length > 30) d.path.shift();
    if (d.up) return move();
    if (Math.hypot(d.px - d.x0, d.py - d.y0) < SLOP) return;
    if (d.touch) { clearTimeout(d.timer); d = null; } else lift(); // a finger that moves straight away is scrolling
  });
  const stop = e => {
    if (!d || e.pointerId !== d.pid) return;
    clearTimeout(d.timer);
    if (!d.up) { d = null; return; }
    const eat = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener("click", eat, true); setTimeout(() => removeEventListener("click", eat, true)); // a throw that starts on a price isn't also a tap
    release(e.type === "pointercancel");
  };
  addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
  grid.addEventListener("touchmove", e => { if (d && d.up) e.preventDefault(); }, { passive: false }); // the page stays still while a card is held
  addEventListener("contextmenu", e => { if (d && d.touch) e.preventDefault(); });
  grid.addEventListener("dragstart", e => e.preventDefault());
}
