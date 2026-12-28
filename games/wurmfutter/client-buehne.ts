// @ts-nocheck – Zeichen-Code aus dem Prototyp (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { SIM } from "./logic";

/* Orte (Schwimmbad, Baustelle, Rennstrecke), Farbspritzer und Teilchen */
export const BUEHNE = (() => {
  const { circ, oval, clamp } = FIGUR; let TOP = -430, leicht = false;      // leicht = Schwerelosigkeit: Farbe schwebt
  let W = 1700, DS = 1.6;
  let MAP = SIM.MAPS.bad, TK = 0;
  const overPit = (x) => MAP.pits.some(([a, b]) => x > a && x < b);
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- Farbe, die bleibt ---------- */
  const layer = () => {
    const c = document.createElement("canvas"); return { c, g: c.getContext("2d") };
  };
  const wall = layer(), floor = layer(), oldWall = layer(), oldFloor = layer();   // frisch / getrocknet
  function sizeLayers() {
    W = MAP.w; DS = W > 3000 ? 1 : W > 2000 ? 1.25 : 1.6;
    for (const l of [wall, floor, oldWall, oldFloor]) { l.c.width = Math.round(W * DS); l.c.height = Math.round((60 - TOP) * DS); l.g.setTransform(DS, 0, 0, DS, 0, -TOP * DS); }
  }
  const wipe = (list) => { for (const l of list) { l.g.save(); l.g.setTransform(1, 0, 0, 1, 0, 0); l.g.clearRect(0, 0, l.c.width, l.c.height); l.g.restore(); } };

  /* Raumstation: Rückwand gibt es nur hinter den Modulen */
  const module = () => { const k = [0, ...MAP.pits.flat(), W], L = []; for (let i = 0; i < k.length; i += 2) L.push([k[i] + (i ? 14 : -40), k[i + 1] - (k[i + 1] < W ? 14 : -40)]); return L; };
  const HULL = -178, inHull = (x, y) => MAP.id !== "all" || y > HULL + 14 && module().some(([a, b]) => x > a + 8 && x < b - 8);
  function wallSplat(x, y, r, col, dir = 0) {
    const g = wall.g; if (!inHull(x, y)) return;
    const shape = (ox, oy, k, c) => {
      g.fillStyle = c; g.beginPath(); const n = seedR.length, pts = [];
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, q = r * k * seedR[i]; pts.push([x + ox + Math.cos(a) * q * (1 + Math.abs(dir) * 0.35), y + oy + Math.sin(a) * q]); }
      for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; i ? 0 : g.moveTo((pts[n - 1][0] + a[0]) / 2, (pts[n - 1][1] + a[1]) / 2); g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
      g.fill();
    };
    const seedR = Array.from({ length: 26 }, (_, i) => (i % 2 ? rand(0.5, 0.74) : Math.random() < 0.35 ? rand(1.25, 1.75) : rand(0.8, 1.1)));
    g.fillStyle = col.splat; g.strokeStyle = col.splat; g.lineCap = "round";
    for (let i = 0; i < 3 + r / 7; i++) {        // Nasen, die herunterlaufen
      const dx = rand(-r, r) * 0.7; g.lineWidth = rand(2, 5); const l = rand(r * 0.5, r * 1.9);
      g.beginPath(); g.moveTo(x + dx, y); g.lineTo(x + dx, Math.min(-3, y + l)); g.stroke();
      circ(g, x + dx, Math.min(-3, y + l), g.lineWidth * 0.75, col.splat);
    }
    shape(1, 2, 1, col.deep); shape(0, 0, 0.96, col.splat);
    for (let i = 0; i < r / 2.4; i++) { const a = rand(0, 6.3), q = r * rand(1.1, 2.4); circ(g, x + Math.cos(a) * q + dir * r * rand(0, 1.6), y + Math.sin(a) * q * 0.8, rand(0.8, r * 0.13 + 1), col.splat); }
    oval(g, x - r * 0.3, y - r * 0.35, r * 0.2, r * 0.1, -0.5, "rgba(255,255,255,.45)");
  }
  function floorSplat(x, y, r, col) {
    const g = floor.g;
    if (y === 0 && overPit(x)) return;
    oval(g, x, y + 3, r * 1.7, r * 0.42 + 1.4, 0, col.deep); oval(g, x, y + 2, r * 1.65, r * 0.38 + 1.1, 0, col.splat);
    if (r > 4) { g.fillStyle = col.splat; g.beginPath(); g.roundRect(x - r * 0.5, y + 2, Math.min(7, r * 0.6), rand(6, 24), 4); g.fill(); }
  }

  /* ---------- Teilchen ---------- */
  let bits = [];
  const add = (b) => { if (bits.length < 420) bits.push(b); };
  function burst(x, y, dir, col, n, force) {
    for (let i = 0; i < n; i++) {
      const back = Math.random() < 0.2 ? -0.5 : 1, a = rand(-1.15, 0.5);
      const s = rand(2, 11) * force;
      add({ k: "paint", x, y, vx: Math.cos(a) * s * dir * back, vy: Math.sin(a) * s - 1.6, r: rand(1.4, i < n * 0.22 ? 7 : 4), col, t: 0, wall: Math.random() < 0.3 ? rand(5, 20) | 0 : 0 });
    }
  }
  function eyes(x, y, dir) { for (let i = 0; i < 2; i++) add({ k: "eye", x: x + i * 6, y, vx: dir * rand(1.5, 5.5), vy: rand(-9.5, -6.5), r: 5.6 - i * 0.5, t: 0, a: 0 }); }
  function sparks(x, y, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.3), s = rand(2, 8); add({ k: "spark", x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, t: 0, life: rand(8, 18) }); } }
  function dust(x, y, n, wet) { for (let i = 0; i < n; i++) add({ k: wet ? "drop" : "dust", x: x + rand(-8, 8), y: y - 2, vx: rand(-2, 2), vy: wet ? rand(-4, -1.4) : rand(-1, -0.2), r: wet ? rand(1.2, 2.6) : rand(3, 6), t: 0, life: rand(14, 26) }); }
  function water(x) { for (let i = 0; i < 46; i++) add({ k: "drop", x: x + rand(-14, 14), y: 24, vx: rand(-3.4, 3.4), vy: rand(-13, -3), r: rand(2, 5), t: 0, life: 90 }); }
  const star = (x, y, r, life = 9) => add({ k: "star", x, y, r, t: 0, life, a: rand(0, 6), vx: 0, vy: 0, n: Array.from({ length: 22 }, (_, i) => (i % 2 ? rand(0.3, 0.42) : rand(0.7, 1.15))) });

  /* Lasso-Aufschlag: Krater mit Rissen im Boden, Druckwelle, Brocken */
  const ring = (x, y, r, life) => add({ k: "ring", x, y, r, t: 0, life, vx: 0, vy: 0 });
  function crater(x, y) {
    const g = floor.g; oval(g, x, y + 4, 62, 9, 0, "rgba(16,14,44,.55)"); oval(g, x, y + 5, 40, 5.5, 0, "rgba(16,14,44,.7)");
    g.strokeStyle = "rgba(16,14,44,.8)"; g.lineCap = g.lineJoin = "round";
    for (let i = 0; i < 11; i++) { const s = i % 2 ? 1 : -1; let px = x + s * rand(10, 40), py = y + rand(2, 7); g.lineWidth = rand(1.8, 4); g.beginPath(); g.moveTo(px, py); for (let k = 0; k < 4; k++) { px += s * rand(9, 26); py += rand(-5, 9); g.lineTo(px, Math.max(y - 2, py)); } g.stroke(); }
    ring(x, y, 250, 24); ring(x, y, 150, 15);
    for (let i = 0; i < 24; i++) add({ k: "rock", x: x + rand(-40, 40), y: y - 3, vx: rand(-7, 7), vy: rand(-13, -4), r: rand(2.5, 7.5), t: 0, life: 70, a: rand(0, 6), c: ["#dfe6f5", "#9aa4c8", "#6d769f"][i % 3] });
    dust(x - 60, y, 14); dust(x + 60, y, 14); dust(x, y, 10);
  }
  /* Aufprall an Kiste, Wand oder Tür: Farbe klatscht vorne drauf, Risse, Brocken fliegen zurück */
  function impact(x, y, dir, col) {
    const g = floor.g; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "rgba(16,14,44,.75)";
    for (let i = 0; i < 7; i++) { let px = x, py = y; const a = (i / 7) * 6.28 + rand(-0.3, 0.3); g.lineWidth = rand(1.6, 3.2); g.beginPath(); g.moveTo(px, py); for (let k = 0; k < 3; k++) { px += Math.cos(a) * rand(5, 13); py = Math.min(-4, py + Math.sin(a) * rand(5, 13)); g.lineTo(px, py); } g.stroke(); }
    for (let i = 0; i < 16; i++) oval(g, x + rand(-13, 13), Math.min(-6, y + rand(-26, 26)), rand(3, 11), rand(3, 9), rand(0, 3), col.splat);
    for (let i = 0; i < 4; i++) { const px = x + rand(-9, 9), len = rand(12, 34); g.strokeStyle = col.splat; g.lineWidth = rand(3, 6); g.beginPath(); g.moveTo(px, y); g.lineTo(px, Math.min(-3, y + len)); g.stroke(); }
    for (let i = 0; i < 14; i++) add({ k: "rock", x, y: y + rand(-20, 20), vx: -dir * rand(1, 8), vy: rand(-9, -2), r: rand(2, 5.5), t: 0, life: 60, a: rand(0, 6), c: ["#dfe6f5", "#9aa4c8", "#6d769f"][i % 3] });
  }
  /* Luftstoß beim Dash: Ring quer zur Flugrichtung */
  const puff = (x, y, dx, dy) => add({ k: "puff", x, y, a: Math.atan2(dy, dx), t: 0, life: 16, vx: 0, vy: 0 });
  /* Die Cap fliegt beim Tod vom Kopf */
  const capFly = (x, y, dir) => add({ k: "cap", x, y, vx: dir * rand(2, 5), vy: rand(-11, -8), a: 0, dir, t: 0, life: 400 });
  function ground(x, py) {
    let y = overPit(x) ? 400 : 0;
    for (const p of [...MAP.plats, ...MAP.solids]) if (!p.mv && x > p.x0 && x < p.x1 && py <= p.y + 1) y = Math.min(y, p.y);
    return y;
  }
  /* Schwerelos: Tropfen, Augen und Brocken bremsen ab, wabern und treiben davon */
  function schwebt(b) {
    if (b.k === "rock" || b.k === "cap" || b.k === "eye" || b.k === "paint") {
      const py = b.y; b.t++; b.vx *= 0.965; b.vy = b.vy * 0.965 + 0.012 + Math.sin(b.t * 0.05 + b.x) * 0.004; b.x += b.vx; b.y += b.vy;
      if (b.a !== undefined) b.a += b.vx * 0.05 + 0.012;
      if (b.k === "paint") { if (b.wall && b.t >= b.wall && b.y < -14 && inHull(b.x, b.y)) { wallSplat(b.x, b.y, b.r * rand(1, 1.7), b.col); b.gone = 1; } if (b.t > (b.end ??= rand(130, 300))) { b.r *= 0.95; if (b.r < 0.7) b.gone = 1; } }
      else if (b.t > 300) b.gone = 1;
      const gr = ground(b.x, py); if (b.y > gr - 2 && py <= gr) { if (b.k === "paint") { floorSplat(b.x, gr, b.r, b.col); b.gone = 1; } else { b.y = gr - 3; b.vy = -Math.abs(b.vy) * 0.6; } }
      if (b.x < -60 || b.x > W + 60 || b.y > 260) b.gone = 1;
      return true;
    }
    return false;
  }
  const line = (x, y, len) => add({ k: "line", x, y, len, t: 0, life: 11, vx: 0, vy: 0 });
  function tick(frozen) {
    for (const b of bits) {
      if (frozen && b.k !== "star" && b.k !== "ring") { continue; }
      if (leicht && schwebt(b)) continue;
      b.t++;
      if (b.k === "ring") { if (b.t > b.life) b.gone = 1; continue; }
      if (b.k === "line" || b.k === "puff") { if (b.t > b.life) b.gone = 1; continue; }
      if (b.k === "star") { if (b.t > b.life) b.gone = 1; continue; }
      const py = b.y; b.x += b.vx; b.y += b.vy;
      if (b.k === "cap") {
        b.vy += 0.3; b.a += b.vx * 0.05; const gr = ground(b.x, py);
        if (b.y > gr - 1 && b.vy > 0) { if (gr < 60) { floor.g.save(); floor.g.translate(b.x, gr + 5); floor.g.scale(b.dir, 1); FIGUR.cap(floor.g); floor.g.restore(); } b.gone = 1; }
        if (b.x < 10 || b.x > MAP.w - 10 || b.y > 60) b.gone = 1; continue;
      }
      if (b.k !== "dust") b.vy += b.k === "spark" ? 0.2 : 0.46; else { b.vx *= 0.9; b.r *= 1.02; }
      if (b.k === "paint") {
        b.vx *= 0.985;
        if (b.wall && b.t >= b.wall && b.y < -14 && b.y > TOP + 20) { wallSplat(b.x, b.y, b.r * rand(1, 1.7), b.col); b.gone = 1; }
        const gr = ground(b.x, py);
        if (b.y >= gr) { floorSplat(b.x, gr, b.r, b.col); b.gone = 1; }
        if (b.x < 4 || b.x > MAP.w - 4 || b.y > 60) b.gone = 1;
      } else if (b.k === "eye") {
        const gr = ground(b.x, py + 5); b.a += b.vx * 0.12;
        if (b.y > gr - b.r) {
          if (Math.abs(b.vy) > 2.4 && b.onPop) b.onPop();
          b.y = gr - b.r; b.vy *= -0.56; b.vx *= 0.8;
          if (Math.abs(b.vy) < 1 && Math.abs(b.vx) < 0.35) { eye(floor.g, b); b.gone = 1; }
        }
        if (b.x < 8 || b.x > MAP.w - 8) { b.vx *= -0.7; b.x = clamp(b.x, 8, MAP.w - 8); }
        if (b.y > 60) b.gone = 1;
      } else if (b.t > b.life || (b.k === "drop" && b.y > ground(b.x, py) && b.vy > 0) || b.y > (leicht ? 260 : 60)) b.gone = 1;
    }
    bits = bits.filter((b) => !b.gone);
  }
  function eye(g, b) { g.save(); g.translate(b.x, b.y); g.rotate(b.a); circ(g, 0, 0, b.r + 0.8, "rgba(60,10,40,.35)"); circ(g, 0, 0, b.r, "#fff"); circ(g, b.r * 0.42, 0, b.r * 0.45, "#17202b"); g.restore(); }
  function drawBits(g, behind) {
    for (const b of bits) {
      if (behind !== (b.k === "star" || b.k === "ring" || b.k === "line" || b.k === "puff")) continue;
      if (b.k === "line") { g.globalAlpha = 0.6 * (1 - b.t / b.life); g.strokeStyle = "#fff"; g.lineWidth = 3.4 * (1 - b.t / b.life); g.lineCap = "round"; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.len, b.y); g.stroke(); g.globalAlpha = 1; continue; }
      if (b.k === "ring") { const q = 1 - (1 - b.t / b.life) ** 2; g.globalAlpha = 1 - b.t / b.life; for (const [c, w] of [["#17353d", 13], ["#fff", 7]]) { g.strokeStyle = c; g.lineWidth = w * (1 - q * 0.7); g.beginPath(); g.ellipse(b.x, b.y, b.r * q, b.r * q * 0.2, 0, 0, 7); g.stroke(); } g.globalAlpha = 1; continue; }
      if (b.k === "cap") { g.save(); g.translate(b.x, b.y); g.scale(b.dir, 1); g.rotate(b.a * b.dir); g.translate(0, 12); FIGUR.cap(g); g.restore(); continue; }
      if (b.k === "puff") { const q = b.t / b.life; g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.globalAlpha = 1 - q; for (const [c, w] of [["#17353d", 8], ["#8ff6ff", 5]]) { g.strokeStyle = c; g.lineWidth = w * (1 - q * 0.6); g.beginPath(); g.ellipse(-q * 26, 0, 7 + q * 9, 14 + q * 30, 0, 0, 7); g.stroke(); } g.restore(); g.globalAlpha = 1; continue; }
      if (b.k === "rock") { g.save(); g.translate(b.x, b.y); g.rotate(b.a + b.t * 0.2); g.fillStyle = "#17353d"; g.fillRect(-b.r - 1.2, -b.r - 1.2, b.r * 2 + 2.4, b.r * 1.7 + 2.4); g.fillStyle = b.c; g.fillRect(-b.r, -b.r, b.r * 2, b.r * 1.7); g.restore(); continue; }
      if (b.k === "paint") { const s = Math.hypot(b.vx, b.vy); g.save(); g.translate(b.x, b.y); g.rotate(Math.atan2(b.vy, b.vx)); oval(g, 0, 0, b.r * (1 + s * 0.055), b.r * 0.86, 0, b.col.splat); if (b.r > 3) oval(g, 0, -b.r * 0.3, b.r * 0.4, b.r * 0.2, 0, b.col.light); g.restore(); }
      else if (b.k === "eye") eye(g, b);
      else if (b.k === "spark") { g.strokeStyle = b.t < 5 ? "#fff" : "#ffe685"; g.lineWidth = 2.4; g.lineCap = "round"; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx * 1.8, b.y - b.vy * 1.8); g.stroke(); }
      else if (b.k === "dust") { g.globalAlpha = 0.5 * (1 - b.t / b.life); circ(g, b.x, b.y, b.r, "#fff"); g.globalAlpha = 1; }
      else if (b.k === "drop") circ(g, b.x, b.y, b.r, "#e8fffb");
      else {
        const q = b.r * (b.t < 2 ? 0.8 : 1.1 - (b.t / b.life) * 0.35);
        for (const [k, c] of [[1, "#17353d"], [0.88, "#fff"]]) { g.fillStyle = c; g.beginPath(); b.n.forEach((v, i) => { const a = b.a + i / 22 * Math.PI * 2; g.lineTo(b.x + Math.cos(a) * v * q * k, b.y + Math.sin(a) * v * q * k); }); g.closePath(); g.fill(); }
      }
    }
  }

  /* ---------- Schwimmbad ---------- */
  let springs = [];                              // je Sprungbrett: Auslenkung und Schwung
  const boing = (v, x, y) => { MAP.plats.forEach((p, i) => { if (p.spring && x > p.x0 - 2 && x < p.x1 + 2 && Math.abs(p.y - y) < 3) springs[i].v += v; }); };
  function palm(g, x, y, s) {
    g.strokeStyle = "#57b7a8"; g.lineWidth = 9 * s; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 18 * s, y - 70 * s, x + 6 * s, y - 132 * s); g.stroke();
    g.fillStyle = "#3fa595";
    for (const a of [-2.9, -2.3, -1.5, -0.75, -0.15]) { const ex = x + 6 * s + Math.cos(a) * 62 * s, ey = y - 132 * s + Math.sin(a) * 34 * s + 24 * s; g.beginPath(); g.moveTo(x + 6 * s, y - 134 * s); g.quadraticCurveTo((x + ex) / 2, ey - 52 * s, ex, ey); g.quadraticCurveTo((x + ex) / 2, ey - 26 * s, x + 6 * s, y - 130 * s); g.fill(); }
  }
  const WIN = [[60, 300], [440, 300], [960, 300], [1340, 300]], WIN4 = [60, 440, 830, 1470, 1860, 2240].map((x) => [x, 300]);
  function backBad(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, t = v.y;
    g.fillStyle = "#0b7480"; g.fillRect(l, t, v.w, -t);
    // Fenster mit Himmel, dahinter Palmen (bewegen sich langsamer)
    const big = W > 2000, mid = W / 2;
    for (const [x, w] of big ? WIN4 : WIN) {
      if (x > r || x + w < l) continue;
      g.save(); g.beginPath(); g.roundRect(x, -372, w, 212, [90, 90, 6, 6]); g.clip();
      const sky = g.createLinearGradient(0, -372, 0, -160); sky.addColorStop(0, "#7fdcf0"); sky.addColorStop(1, "#f3fff0");
      g.fillStyle = sky; g.fillRect(x, -372, w, 212);
      const o = (v.x - mid) * 0.45;
      circ(g, mid + 160 + o, -300, 30, "#fff7c4");
      for (let i = -1; i < (big ? 10 : 6); i++) { const cx = 120 + i * 330 + o + Math.sin(i * 7) * 50; oval(g, cx, -330 + (i % 3) * 18, 44, 11, 0, "#fff"); oval(g, cx + 22, -338 + (i % 3) * 18, 26, 12, 0, "#fff"); }
      g.fillStyle = "#93dccb"; g.beginPath(); g.moveTo(l - 50, -150); for (let i = -4; i < (big ? 32 : 24); i++) g.quadraticCurveTo(i * 120 + o - 60, -215 - (i % 2) * 14, i * 120 + o, -186); g.lineTo(r + 400, -150); g.fill();
      for (let i = 0; i < (big ? 11 : 7); i++) palm(g, 40 + i * 260 + o * 0.7, -152, 0.8 + (i % 3) * 0.17);
      g.fillStyle = "rgba(255,255,255,.28)"; g.beginPath(); g.moveTo(x + 40, -160); g.lineTo(x + 130, -372); g.lineTo(x + 170, -372); g.lineTo(x + 80, -160); g.fill();
      g.restore();
      g.strokeStyle = "#e9fffa"; g.lineWidth = 9; g.beginPath(); g.roundRect(x, -372, w, 212, [90, 90, 6, 6]); g.stroke();
      g.lineWidth = 5; g.beginPath(); g.moveTo(x + w / 2, -372); g.lineTo(x + w / 2, -160); g.moveTo(x, -262); g.lineTo(x + w, -262); g.stroke();
      g.fillStyle = "#0a606c"; g.fillRect(x - 10, -154, w + 20, 7);
    }
    // Kachelsockel
    g.fillStyle = "#14959a"; g.fillRect(l, -132, v.w, 132);
    g.fillStyle = "#e9fffa"; g.fillRect(l, -138, v.w, 6); g.fillStyle = "#ff8a1f"; g.fillRect(l, -120, v.w, 7);
    g.strokeStyle = "rgba(6,84,96,.38)"; g.lineWidth = 1.4; g.beginPath();
    for (let x = Math.floor(l / 24) * 24; x < r; x += 24) { g.moveTo(x, -113); g.lineTo(x, 0); }
    for (let y = -89; y < 0; y += 24) { g.moveTo(l, y); g.lineTo(r, y); } g.stroke();
    // Schild über dem Becken
    if (l < mid + 130 && r > mid - 100) {
      g.save(); g.translate(big ? mid - 330 : mid, big ? -60 : -292); if (big) g.scale(0.62, 0.62); g.rotate(-0.02);
      g.fillStyle = "#075562"; g.beginPath(); g.roundRect(-75, -57, 156, 128, 12); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.roundRect(-78, -62, 156, 128, 12); g.fill();
      g.strokeStyle = "#e8238d"; g.lineWidth = 5; g.beginPath(); g.roundRect(-71, -55, 142, 114, 8); g.stroke();
      g.fillStyle = "#17353d"; g.textAlign = "center"; g.font = "19px 'Wurm Lilita', Impact, sans-serif";
      g.fillText("Vom Beckenrand", 0, -22); g.fillText("stechen", 0, 0); g.fillStyle = "#e8238d"; g.font = "25px 'Wurm Lilita', Impact, sans-serif"; g.fillText("verboten!", 0, 33);
      g.restore();
    }
    // Uhr, Rettungsring
    if (l < 420) { circ(g, 400, -205, 25, "#075562"); circ(g, 400, -208, 25, "#fff"); g.strokeStyle = "#17353d"; g.lineWidth = 3.4; g.lineCap = "round"; const a = time * 0.4; g.beginPath(); g.moveTo(400, -208); g.lineTo(400 + Math.sin(a) * 17, -208 - Math.cos(a) * 17); g.moveTo(400, -208); g.lineTo(410, -203); g.stroke(); }
    if (big) for (const x of [780, 1820]) if (x > l - 60 && x < r + 60) { g.lineWidth = 15; g.strokeStyle = "#fff"; g.beginPath(); g.arc(x, -100, 22, 0, 7); g.stroke(); g.strokeStyle = "#ff5a2b"; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(x, -100, 22, i * 1.571 + 0.4, i * 1.571 + 1.1); g.stroke(); } }
    if (r > 1260 && !big) { g.lineWidth = 15; g.strokeStyle = "#fff"; g.beginPath(); g.arc(1300, -212, 22, 0, 7); g.stroke(); g.strokeStyle = "#ff5a2b"; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(1300, -212, 22, i * 1.571 + 0.4, i * 1.571 + 1.1); g.stroke(); } }
    // Decke
    if (t < -400) { g.fillStyle = "#075562"; g.fillRect(l, t, v.w, -400 - t); g.fillStyle = "#e9fffa"; g.fillRect(l, -404, v.w, 6); g.fillStyle = "#0a606c"; for (let x = 0; x < W; x += 190) g.fillRect(x, t, 22, -404 - t); }
    drawLayer(g, oldWall, v); drawLayer(g, wall, v);
    // Wimpelkette
    for (const x0 of big ? [150, 740, 1440, 2030] : [640]) { g.strokeStyle = "#e9fffa"; g.lineWidth = 1.6; g.beginPath(); const y0 = big ? -372 : -190; g.moveTo(x0, y0); g.quadraticCurveTo(x0 + 210, y0 + 62, x0 + 420, y0); g.stroke();
    for (let i = 1; i < 14; i++) { const q = i / 14, x = x0 + 420 * q, y = y0 + 62 * 2 * q * (1 - q), s = Math.sin(time * 2 + i) * 2; g.fillStyle = i % 2 ? "#ff8a1f" : "#fff"; g.beginPath(); g.moveTo(x - 8, y - 1); g.lineTo(x + 8, y); g.lineTo(x + s, y + 17); g.fill(); } }
    // Sprungturm + Sprungbrett
    MAP.plats.forEach((A, n) => { if (A.spring || A.x1 < l || A.x0 > r) return;
    g.fillStyle = "#0a606c"; for (const x of [A.x0 + 16, A.x1 - 24]) g.fillRect(x, A.y, 8, -A.y);
    g.strokeStyle = "#e9fffa"; g.lineWidth = 3; g.beginPath(); for (const x of [A.x0 + 60, A.x0 + 84]) { g.moveTo(x, A.y - 26); g.lineTo(x, 0); } for (let y = -12; y > A.y; y -= 13) { g.moveTo(A.x0 + 60, y); g.lineTo(A.x0 + 84, y); } g.stroke(); });
    MAP.plats.forEach((B, n) => { if (!B.spring) return; const spring = springs[n]; g.save(); if (big && B.x0 > mid) { g.translate(B.x0 + B.x1, 0); g.scale(-1, 1); }
    g.fillStyle = "#075562"; g.beginPath(); g.moveTo(B.x1 - 70, 0); g.lineTo(B.x1 - 54, B.y); g.lineTo(B.x1 - 22, B.y); g.lineTo(B.x1 - 6, 0); g.fill(); g.fillRect(B.x1 - 108, B.y + 6, 10, -B.y - 6); g.restore();
    spring.v += -spring.a * 0.24; spring.v *= 0.9; spring.a += spring.v; });
  }
  function deckBad(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h;
    MAP.plats.forEach((A, n) => { if (A.spring) {
    const B = A, q = clamp(springs[n].a, -14, 14); g.save(); if (W > 2000 && B.x0 > W / 2) { g.translate(B.x0 + B.x1, 0); g.scale(-1, 1); }
    for (const [o, c] of [[8, "#7b2fb5"], [2, "#b46bf0"]]) { g.strokeStyle = c; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); g.moveTo(B.x1, B.y + o); g.quadraticCurveTo(B.x0 + 90, B.y + o, B.x0 + 2, B.y + o + q); g.stroke(); } g.restore(); return; }
    g.fillStyle = "#c33a12"; g.beginPath(); g.roundRect(A.x0 - 4, A.y, A.x1 - A.x0 + 8, 15, 5); g.fill(); g.fillStyle = "#ff8a1f"; g.beginPath(); g.roundRect(A.x0 - 4, A.y - 3, A.x1 - A.x0 + 8, 11, 5); g.fill(); });
    // Boden mit Vorderkante
    const kanten = [0, ...MAP.pits.flat(), W];
    for (let k = 0; k < kanten.length; k += 2) { const x0 = kanten[k], x1 = kanten[k + 1];
      if (x1 < l || x0 > r) continue;
      g.fillStyle = "#58beb6"; g.fillRect(x0, 0, x1 - x0, b + 20);
      g.strokeStyle = "rgba(10,96,108,.35)"; g.lineWidth = 1.4; g.beginPath(); for (let x = x0 + 20; x < x1; x += 40) if (x > l && x < r) { g.moveTo(x, 18); g.lineTo(x, b); } for (let y = 42; y < b; y += 28) { g.moveTo(Math.max(l, x0), y); g.lineTo(Math.min(r, x1), y); } g.stroke();
      g.fillStyle = "#d9f8f0"; g.fillRect(x0, -5, x1 - x0, 20); g.fillStyle = "#fff"; g.fillRect(x0, -5, x1 - x0, 4); g.fillStyle = "#2f9d9a"; g.fillRect(x0, 15, x1 - x0, 4);
      g.fillStyle = "#ff8a1f"; if (x0) g.fillRect(x0, -5, 13, 20); if (x1 < W) g.fillRect(x1 - 13, -5, 13, 20);
    }
    for (const [x0, x1] of MAP.wet) {
      oval(g, (x0 + x1) / 2, 4, (x1 - x0) / 2, 7.5, 0, "#8fe3ee"); oval(g, (x0 + x1) / 2 - 12, 3, (x1 - x0) / 2.9, 3, 0, "#d3fbff");
      const x = (x0 + x1) / 2 + 24; g.fillStyle = "#17353d"; g.beginPath(); g.moveTo(x - 12, -1); g.lineTo(x, -34); g.lineTo(x + 12, -1); g.fill(); g.fillStyle = "#ffe14d"; g.beginPath(); g.moveTo(x - 9.4, -2.6); g.lineTo(x, -29.5); g.lineTo(x + 9.4, -2.6); g.fill(); g.fillStyle = "#17353d"; g.fillRect(x - 1.4, -20, 2.8, 9); g.fillRect(x - 1.4, -8.6, 2.8, 2.8);
    }
    g.fillStyle = "#0a606c"; for (const [P0, P1] of MAP.pits) g.fillRect(P0, 0, P1 - P0, b + 20);
    // Startblöcke: feste Hindernisse
    MAP.solids.forEach((p, i) => { const w = p.x1 - p.x0; g.fillStyle = "#07424d"; g.beginPath(); g.roundRect(p.x0 - 2.5, p.y - 2.5, w + 5, -p.y + 2.5, 6); g.fill(); g.fillStyle = "#f2fffb"; g.beginPath(); g.roundRect(p.x0, p.y, w, -p.y, 4); g.fill(); g.fillStyle = "#b9e6de"; g.fillRect(i ? p.x1 - 9 : p.x0, p.y + 8, 9, -p.y - 8); g.fillStyle = "#ff8a1f"; g.beginPath(); g.roundRect(p.x0, p.y, w, 10, 4); g.fill(); g.fillStyle = "#17353d"; g.textAlign = "center"; g.font = "27px 'Wurm Lilita', Impact, sans-serif"; g.fillText(i + 1, (p.x0 + p.x1) / 2, -13); });
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
  }
  function front(g, v, time) {
    if (MAP.id === "all" || MAP.id === "kol") return; if (MAP.id === "sch") return frontSch(g, v, time);
    const b = v.y + v.h;
    for (const [P0, P1] of MAP.pits) {
      const bau = MAP.id === "bau" || MAP.id === "rennen" && (P0 < 1000 || P0 > 4000);
      const wave = (o, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(P0, b + 20); for (let x = P0; x <= P1; x += 5) g.lineTo(x, 22 + o + Math.sin(x * 0.09 + time * (bau ? 1.2 : 3) + o) * (bau ? 1.8 : 2.6)); g.lineTo(P1, b + 20); g.fill(); };
      wave(0, bau ? "#c9c4dd" : "rgba(120,235,240,.9)"); wave(5, bau ? "#9d97b8" : "rgba(22,170,196,.86)");
    }
  }

  /* ---------- Baustelle bei Nacht ---------- */
  const houses = Array.from({ length: 42 }, (_, i) => ({ x: i * 74 - 190, w: 60 + (i * 37) % 34, h: 90 + (i * 71) % 170, s: i }));
  function backBau(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, t = v.y, o = (v.x - W / 2) * 0.5, big = W > 2000;
    const sky = g.createLinearGradient(0, -620, 0, 0); sky.addColorStop(0, "#1b1650"); sky.addColorStop(0.6, "#4a2f8c"); sky.addColorStop(1, "#a04e9e");
    g.fillStyle = sky; g.fillRect(l, t, v.w, -t);
    g.fillStyle = "#cfc6ff"; for (let i = 0; i < (big ? 90 : 60); i++) { const x = (i * 197) % (W + 340) - 150 + o * 1.5, y = -680 + (i * 83) % 420; if (x > l && x < r) g.fillRect(x, y, 1.6 + (i % 3) * 0.7, 1.6 + (i % 3) * 0.7); }
    circ(g, 520 + o * 1.6, -470, 46, "#fff3d6"); circ(g, 508 + o * 1.6, -480, 8, "#eedcb4"); circ(g, 535 + o * 1.6, -458, 11, "#eedcb4");
    for (const q of houses) {
      const x = q.x + o; if (x > r || x + q.w < l) continue;
      g.fillStyle = q.s % 2 ? "#352a78" : "#2c2267"; g.fillRect(x, -q.h - 60, q.w, q.h + 60);
      g.fillStyle = "#ffcf6b"; for (let k = 0; k < 14; k++) if ((q.s * 7 + k * 5) % 4 === 0) g.fillRect(x + 8 + (k % 4) * 13, -q.h - 46 + (k >> 2) * 26, 7, 10);
    }
    // Rohbau: Rückwand mit Fensterlöchern
    const wallCol = "#5b4fa8", rib = "#463b8c";
    const C = big ? 14 : 9, x00 = big ? 100 : 60;
    for (let ry = 0; ry < 4; ry++) for (let c = 0; c < C; c++) {
      const x = x00 + c * 160, y = -110 * (ry + 1), m = big ? Math.min(c, C - 1 - c) : c; if (x > r || x + 160 < l || (ry === 3 && (m < 1 || m > 2)) || (ry === 2 && (big ? m === 4 : c > 6 && c < 8))) continue;
      g.fillStyle = wallCol; g.beginPath(); g.rect(x, y, 160, 110); if ((c + ry) % 2 === 0) g.roundRect(x + 38, y + 20, 84, 62, 4); g.fill("evenodd");
      g.fillStyle = rib; g.fillRect(x, y, 13, 110); g.fillRect(x, y, 160, 9);
      if ((c + ry) % 2 === 0) { g.fillStyle = "#7c70cc"; g.fillRect(x + 34, y + 82, 92, 6); }
    }
    const sx = big ? 860 : 620; if (l < sx + 160 && r > sx - 140) {
      g.save(); g.translate(sx, -58); g.rotate(0.03); g.fillStyle = "#1b1650"; g.beginPath(); g.roundRect(-62, -26, 128, 60, 6); g.fill(); g.fillStyle = "#ff6a3a"; g.beginPath(); g.roundRect(-64, -30, 128, 60, 6); g.fill();
      g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "17px 'Wurm Lilita', Impact, sans-serif"; g.fillText("Fechten auf", 0, -7); g.fillText("eigene Gefahr", 0, 15); g.restore();
    }
    drawLayer(g, oldWall, v); drawLayer(g, wall, v);
    // Lichterkette
    g.strokeStyle = "#1b1650"; g.lineWidth = 1.8; g.beginPath(); for (let i = 0; i < (big ? 9 : 6); i++) { const x = 90 + i * 260; g.moveTo(x, -392); g.quadraticCurveTo(x + 130, -340, x + 260, -392); } g.stroke();
    for (let i = 0; i < (big ? 72 : 48); i++) { const q = (i % 8 + 0.5) / 8, x = 90 + (i >> 3) * 260 + 260 * q, y = -392 + 104 * q * (1 - q); if (x < l || x > r) continue; circ(g, x, y + 5, 8, "rgba(255,220,130,.22)"); circ(g, x, y + 5, 3.6, "#ffe9a8"); }
    // Gerüststangen
    g.fillStyle = "#8f8ad6"; for (const p of MAP.plats) if (!p.mv) for (let x = p.x0 + 12; x < p.x1; x += Math.max(90, (p.x1 - p.x0 - 28) / Math.round((p.x1 - p.x0) / 130))) if (!overPit(x)) g.fillRect(x, p.y, 5, -p.y);
    g.strokeStyle = "rgba(143,138,214,.55)"; g.lineWidth = 3; g.beginPath(); for (const p of MAP.plats) if (!p.mv && p.y === -110 && p.x1 - p.x0 > 200) { g.moveTo(p.x0 + 14, 0); g.lineTo(p.x0 + 110, p.y); } g.stroke();
  }
  const plank = (g, x0, x1, y, a, b) => { g.fillStyle = b; g.beginPath(); g.roundRect(x0 - 5, y, x1 - x0 + 10, 13, 4); g.fill(); g.fillStyle = a; g.beginPath(); g.roundRect(x0 - 5, y - 3, x1 - x0 + 10, 10, 4); g.fill(); };
  function deckBau(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, edges = [0, ...MAP.pits.flat(), MAP.w];
    g.fillStyle = "#2c2267"; g.fillRect(l, 0, v.w, b + 20);
    for (let i = 0; i < edges.length; i += 2) {
      const [x0, x1] = [edges[i], edges[i + 1]]; if (x1 < l || x0 > r) continue;
      g.fillStyle = "#4b4192"; g.fillRect(x0, 0, x1 - x0, b + 20); g.fillStyle = "#3d3480"; for (let x = x0 + 24; x < x1 - 20; x += 92) { g.beginPath(); g.ellipse(x + 20, 44 + (x % 5) * 6, 20, 8, 0.2, 0, 7); g.fill(); }
      g.fillStyle = "#b9b2e6"; g.fillRect(x0, -5, x1 - x0, 20); g.fillStyle = "#dcd7fa"; g.fillRect(x0, -5, x1 - x0, 4); g.fillStyle = "#6f65b4"; g.fillRect(x0, 15, x1 - x0, 4);
      for (const [x, d] of [[x0, 1], [x1, -1]]) if (x > 0 && x < MAP.w) { g.fillStyle = "#ff6a3a"; g.fillRect(d > 0 ? x : x - 14, -5, 14, 20); g.fillStyle = "#fff"; g.fillRect(d > 0 ? x + 5 : x - 9, -5, 4, 20); }
    }
    for (const p of MAP.plats) if (!p.mv) plank(g, p.x0, p.x1, p.y, "#e79a5c", "#a65a37");
    for (const s of MAP.solids) { const box = s, bags = s; if (s.x1 - s.x0 > 90) {
    g.fillStyle = "#0f8a86"; g.fillRect(box.x0, box.y, box.x1 - box.x0, -box.y); g.fillStyle = "#17aaa2"; for (let x = box.x0 + 5; x < box.x1 - 5; x += 14) g.fillRect(x, box.y + 9, 7, -box.y - 15); g.fillStyle = "#5fe0d0"; g.fillRect(box.x0, box.y - 3, box.x1 - box.x0, 7);
    } else for (const [x, y] of [[bags.x0 + 21, -10], [bags.x0 + 64, -10], [bags.x0 + 23, -24], [bags.x0 + 62, -24], [bags.x0 + 21, -38], [bags.x0 + 63, -38]]) { g.fillStyle = "#8d84b8"; g.beginPath(); g.roundRect(x - 22, y - 8, 44, 17, 7); g.fill(); g.fillStyle = "#e3def7"; g.beginPath(); g.roundRect(x - 21, y - 8, 42, 13, 6); g.fill(); } }
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
    for (const q of MAP.plats) if (q.mv) {
      const p = SIM.platAt(q, TK), m = (p.x0 + p.x1) / 2;
      g.strokeStyle = "#1b1650"; g.lineWidth = 3; g.beginPath(); if (q.mv[1]) { g.moveTo(p.x0 + 8, p.y); g.lineTo(p.x0 + 8, v.y - 10); g.moveTo(p.x1 - 8, p.y); g.lineTo(p.x1 - 8, v.y - 10); } else { g.moveTo(p.x0 + 6, p.y); g.lineTo(m, p.y - 70); g.lineTo(p.x1 - 6, p.y); g.moveTo(m, p.y - 70); g.lineTo(m, v.y - 10); } g.stroke();
      plank(g, p.x0, p.x1, p.y, q.mv[1] ? "#3fd6c4" : "#ff7d4d", q.mv[1] ? "#12847f" : "#b93d1c");
      g.fillStyle = "#fff"; const d = q.mv[1] ? [[m, 0], [m, 1]] : [[m, 2], [m, 3]]; g.beginPath(); for (const [x, k] of d) { const s = k % 2 ? 1 : -1; if (k < 2) { g.moveTo(x + s * 12 - 5, p.y + 2 + (k ? -2 : 2)); g.lineTo(x + s * 12 + 5, p.y + 2 + (k ? -2 : 2)); g.lineTo(x + s * 12, p.y + 2 + (k ? 3 : -3)); } else { g.moveTo(x + s * 8, p.y - 2); g.lineTo(x + s * 8, p.y + 6); g.lineTo(x + s * 16, p.y + 2); } } g.fill();
    }
  }
  function ball(g) {
    const B = MAP.ball; if (!B) return;
    const p = SIM.ballAt(B, TK), a = Math.atan2(B.y - p.y, B.x - p.x);
    g.strokeStyle = "#0f0b36"; g.lineWidth = 5; g.setLineDash([9, 5]); g.beginPath(); g.moveTo(B.x, B.y); g.lineTo(p.x + Math.cos(a) * B.r, p.y + Math.sin(a) * B.r); g.stroke(); g.setLineDash([]);
    circ(g, p.x, p.y, B.r + 2, "#0f0b36"); circ(g, p.x - 1, p.y - 2, B.r - 2, "#3a3270"); oval(g, p.x - 9, p.y - 11, 8, 5, -0.7, "#8c83d8");
    g.save(); g.translate(p.x + 3, p.y + 2); g.scale(1.1, 1.1); g.fillStyle = "#fff"; g.beginPath(); g.moveTo(-10, -3); g.quadraticCurveTo(0, 4, 9, -4); g.lineTo(6, 5); g.lineTo(3, 1); g.lineTo(0, 7); g.lineTo(-3, 1); g.lineTo(-7, 5); g.fill(); g.restore();
  }
  /* ---------- Rennstrecke: Garten · Keller · Schwimmhalle · Umkleide · Garten bei Nacht ---------- */
  const doors = [0, 0, 0, 0, 0]; let worm = null;
  const FLOOR = [["#6cc26a", "#a9e88c", "#4b9d55"], ["#4a4a8c", "#8f90d6", "#38386f"], ["#58beb6", "#ffffff", "#2f9d9a"], ["#5a86c9", "#d5e8ff", "#3f68a8"], ["#2c6d6a", "#5fb68f", "#1d4f55"]];
  function room(g, i, v, time) {
    const x = i * 1000, l = Math.max(x, v.x - v.w / 2), r = Math.min(x + 1000, v.x + v.w / 2), t = v.y, o = (v.x - x - 500) * 0.4;
    if (l >= r) return;
    g.save(); g.beginPath(); g.rect(l, t, r - l, -t + 4); g.clip();
    if (i === 0 || i === 4) {                         // draußen, hier wohnt der Wurm
      const day = i === 0, sky = g.createLinearGradient(0, -560, 0, 0);
      sky.addColorStop(0, day ? "#5cc4ec" : "#141a4a"); sky.addColorStop(1, day ? "#d8f7e8" : "#3c4a94"); g.fillStyle = sky; g.fillRect(l, t, r - l, -t);
      if (day) { circ(g, x + 720 + o, -400, 44, "#fff3b0"); for (let k = 0; k < 5; k++) { const cx = x + 80 + k * 230 + o, cy = -330 - (k % 2) * 60; oval(g, cx, cy, 52, 15, 0, "#fff"); oval(g, cx + 20, cy - 12, 28, 17, 0, "#fff"); } }
      else { circ(g, x + 330 + o, -390, 38, "#fff3d6"); circ(g, x + 345 + o, -398, 32, "#1b2355"); g.fillStyle = "#cfd6ff"; for (let k = 0; k < 40; k++) g.fillRect(x + (k * 263) % 1100 + o - 50, -640 + (k * 91) % 450, 2.2, 2.2); }
      g.fillStyle = day ? "#8fd6a0" : "#28387c"; g.beginPath(); g.moveTo(x - 60, 0); for (let k = -1; k < 8; k++) g.quadraticCurveTo(x + k * 170 + o - 85, -225 - (k % 2) * 26, x + k * 170 + o, -150); g.lineTo(x + 1200, 0); g.fill();
      for (let k = 0; k < 7; k++) { const cx = x + 70 + k * 155; g.fillStyle = day ? "#3f9d5c" : "#1a4a57"; g.beginPath(); g.roundRect(cx - 86, -104 - (k % 2) * 14, 172, 130, 40); g.fill(); for (let q = 0; q < 4; q++) circ(g, cx - 56 + q * 36, -70 - ((q + k) % 3) * 16, 5, day ? ["#fff", "#c78bff", "#ff8a5c"][(q + k) % 3] : "#2f7a7c"); }
      if (!day) for (let k = 0; k < 3; k++) { const cx = x + 180 + k * 290; g.fillStyle = "#0e1a3c"; g.fillRect(cx - 3, -170, 6, 170); circ(g, cx, -176, 40, "rgba(255,226,140,.18)"); circ(g, cx, -176, 12, "#ffe9a8"); }
    } else if (i === 1) {                             // Keller mit Rohren
      g.fillStyle = "#34366e"; g.fillRect(l, t, r - l, -t); g.fillStyle = "#3d407f";
      for (let y = -20, q = 0; y > -400; y -= 26, q++) for (let bx = x + (q % 2) * 34; bx < x + 1000; bx += 68) if ((bx * 7 + q * 13) % 5 > 1) { g.beginPath(); g.roundRect(bx, y - 18, 60, 19, 4); g.fill(); }
      for (const [y, c, d] of [[-318, "#5c63bd", "#474d9c"], [-282, "#ff8a4d", "#c95a2b"]]) { g.fillStyle = d; g.fillRect(x, y, 1000, 19); g.fillStyle = c; g.fillRect(x, y, 1000, 13); for (let k = 0; k < 6; k++) { g.fillStyle = d; g.beginPath(); g.roundRect(x + 90 + k * 170, y - 4, 16, 27, 4); g.fill(); } }
      g.fillStyle = "#23254f"; g.beginPath(); g.roundRect(x + 545, -196, 170, 200, 14); g.fill(); g.fillStyle = "#5c63bd"; g.beginPath(); g.roundRect(x + 540, -202, 170, 200, 14); g.fill();
      g.fillStyle = "#23254f"; g.beginPath(); g.roundRect(x + 570, -122, 110, 74, 10); g.fill(); for (let k = 0; k < 4; k++) { const f = 34 + Math.sin(time * 9 + k * 2) * 11; oval(g, x + 588 + k * 25, -62, 11, f * 0.7, 0, k % 2 ? "#ffb52e" : "#ff6a3a"); }
      circ(g, x + 625, -165, 19, "#fff"); g.strokeStyle = "#d9304f"; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 625, -165); g.lineTo(x + 625 + Math.cos(time * 1.3) * 13, -165 - 9); g.stroke();
      for (let k = 0; k < 3; k++) { const cx = x + 170 + k * 330; g.fillStyle = "#1c1e44"; g.fillRect(cx - 1.5, -404, 3, 50); circ(g, cx, -346, 34, "rgba(255,226,140,.13)"); circ(g, cx, -346, 9, "#ffe9a8"); }
    } else if (i === 2) {                             // Schwimmhalle, hier geht es los
      g.fillStyle = "#0b7480"; g.fillRect(l, t, r - l, -t);
      for (const [wx, w] of [[x + 90, 270], [x + 640, 270]]) {
        g.save(); g.beginPath(); g.roundRect(wx, -372, w, 212, [90, 90, 6, 6]); g.clip(); const sky = g.createLinearGradient(0, -372, 0, -160); sky.addColorStop(0, "#7fdcf0"); sky.addColorStop(1, "#f3fff0"); g.fillStyle = sky; g.fillRect(wx, -372, w, 212);
        for (let k = 0; k < 4; k++) { oval(g, x + 60 + k * 270 + o, -320 + (k % 2) * 26, 44, 11, 0, "#fff"); palm(g, x + 40 + k * 250 + o, -152, 0.9); }
        g.restore(); g.strokeStyle = "#e9fffa"; g.lineWidth = 9; g.beginPath(); g.roundRect(wx, -372, w, 212, [90, 90, 6, 6]); g.stroke(); g.lineWidth = 5; g.beginPath(); g.moveTo(wx + w / 2, -372); g.lineTo(wx + w / 2, -160); g.stroke();
      }
      g.fillStyle = "#14959a"; g.fillRect(l, -132, r - l, 132); g.fillStyle = "#e9fffa"; g.fillRect(l, -138, r - l, 6); g.fillStyle = "#ff8a1f"; g.fillRect(l, -120, r - l, 7);
      g.strokeStyle = "rgba(6,84,96,.38)"; g.lineWidth = 1.4; g.beginPath(); for (let q = Math.floor(l / 24) * 24; q < r; q += 24) { g.moveTo(q, -113); g.lineTo(q, 0); } for (let y = -89; y < 0; y += 24) { g.moveTo(l, y); g.lineTo(r, y); } g.stroke();
      g.save(); g.translate(x + 500, -262); g.fillStyle = "#fff"; g.beginPath(); g.roundRect(-92, -40, 184, 92, 12); g.fill(); g.textAlign = "center"; g.font = "24px 'Wurm Lilita', Impact, sans-serif"; g.fillStyle = "#17353d"; g.fillText("Zum Wurm", 0, -8);
      for (const [d, c] of [[1, "#ff5470"], [-1, "#e69a00"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(d * 12, 14); g.lineTo(d * 46, 14); g.lineTo(d * 46, 4); g.lineTo(d * 74, 23); g.lineTo(d * 46, 42); g.lineTo(d * 46, 32); g.lineTo(d * 12, 32); g.fill(); } g.restore();
    } else {                                          // Umkleide mit Spinden
      g.fillStyle = "#2f5da3"; g.fillRect(l, t, r - l, -t); g.fillStyle = "#3a6db8"; for (let q = x; q < x + 1000; q += 80) g.fillRect(q, -400, 40, 220);
      for (let k = 0; k < 18; k++) { const q = x + 32 + k * 54; if (k === 8 || k === 9) continue; g.fillStyle = "#1d4480"; g.fillRect(q, -190, 50, 190); g.fillStyle = k % 5 === 2 ? "#7fc4ee" : "#5ea5dc"; g.fillRect(q + 2, -188, 46, 186); g.fillStyle = "#1d4480"; for (let z = 0; z < 3; z++) g.fillRect(q + 12, -174 + z * 8, 26, 3); circ(g, q + 40, -96, 3.4, "#fff"); }
      g.fillStyle = "#e8f4ff"; g.beginPath(); g.roundRect(x + 466, -170, 104, 128, 10); g.fill(); g.fillStyle = "#a9d3ef"; g.beginPath(); g.roundRect(x + 474, -162, 88, 112, 6); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 7; g.beginPath(); g.moveTo(x + 490, -70); g.lineTo(x + 540, -140); g.stroke();
      g.save(); g.translate(x + 518, -268); g.rotate(-0.03); g.fillStyle = "#fff"; g.beginPath(); g.roundRect(-92, -34, 184, 66, 10); g.fill(); g.fillStyle = "#1d4480"; g.textAlign = "center"; g.font = "20px 'Wurm Lilita', Impact, sans-serif"; g.fillText("Wer trödelt,", 0, -7); g.fillText("wird gestochen", 0, 17); g.restore();
    }
    if (i > 0 && i < 4) { g.fillStyle = ["", "#23254f", "#075562", "#1d4480"][i]; g.fillRect(l, t, r - l, Math.max(0, -400 - t)); g.fillStyle = "rgba(255,255,255,.6)"; g.fillRect(l, -404, r - l, 5); }
    g.restore();
  }
  function backRennen(g, v, time) {
    for (let i = 0; i < 5; i++) room(g, i, v, time);
    drawLayer(g, oldWall, v); drawLayer(g, wall, v);
    for (const p of MAP.plats) { g.fillStyle = "rgba(20,30,70,.45)"; for (const x of [p.x0 + 12, p.x1 - 18]) if (!overPit(x)) g.fillRect(x, p.y, 6, -p.y); }
  }
  function deckRennen(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, cuts = [...new Set([0, 1000, 2000, 3000, 4000, 5000, ...MAP.pits.flat()])].sort((a, q) => a - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const x0 = cuts[i], x1 = cuts[i + 1], F = FLOOR[Math.min(4, (x0 + x1) / 2000 | 0)]; if (x1 < l || x0 > r) continue;
      if (overPit((x0 + x1) / 2)) { g.fillStyle = "#1c2350"; g.fillRect(x0, 0, x1 - x0, b + 20); continue; }
      g.fillStyle = F[0]; g.fillRect(x0 - 0.5, 0, x1 - x0 + 1, b + 20); g.fillStyle = F[2]; for (let x = x0 + 26; x < x1 - 30; x += 96) { g.beginPath(); g.ellipse(x + 18, 46 + (x % 7) * 5, 22, 7, 0.1, 0, 7); g.fill(); }
      g.fillStyle = F[1]; g.fillRect(x0 - 0.5, -5, x1 - x0 + 1, 18); g.fillStyle = F[2]; g.fillRect(x0 - 0.5, 13, x1 - x0 + 1, 4);
    }
    for (const [a, q] of MAP.pits) for (const [x, d] of [[a, -14], [q, 0]]) { g.fillStyle = "#ff5a3a"; g.fillRect(x + d, -5, 14, 18); g.fillStyle = "#fff"; g.fillRect(x + d + 5, -5, 4, 18); }
    for (const [x0, x1] of MAP.wet) { oval(g, (x0 + x1) / 2, 4, (x1 - x0) / 2, 7, 0, "#8fe3ee"); oval(g, (x0 + x1) / 2 - 8, 3, (x1 - x0) / 3, 3, 0, "#d3fbff"); }
    for (const p of MAP.solids) { const w = p.x1 - p.x0; g.fillStyle = "#1c2350"; g.beginPath(); g.roundRect(p.x0 - 2, p.y - 2, w + 4, -p.y + 2, 6); g.fill(); g.fillStyle = "#b35f3c"; g.beginPath(); g.roundRect(p.x0, p.y, w, -p.y, 5); g.fill(); g.fillStyle = "#e08a55"; for (let y = p.y + 4; y < -6; y += 20) { g.beginPath(); g.roundRect(p.x0 + 4, y, w - 8, 15, 3); g.fill(); } g.fillStyle = "#ffbd85"; g.fillRect(p.x0, p.y - 2, w, 6); }
    for (const p of MAP.plats) if (p.x1 > l && p.x0 < r) plank(g, p.x0, p.x1, p.y, "#ffb066", "#a65a37");
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
    // Türen: grün = offen, rot = zu
    for (let k = 1; k < 5; k++) {
      const x = k * 1000, o = doors[k]; if (x < l - 40 || x > r + 40) continue;
      g.fillStyle = "#17254f"; g.fillRect(x - 21, v.y - 10, 42, -218 - v.y + 10); g.fillStyle = "#33457f"; g.fillRect(x - 16, v.y - 10, 32, -222 - v.y + 10);
      const y = -218 * o; g.fillStyle = "#17254f"; g.fillRect(x - 12, -220, 24, 220 + y - (o ? 0 : 0)); g.fillStyle = "#ff5a3a"; for (let q = y - 12; q > -218; q -= 22) { g.beginPath(); g.roundRect(x - 9, q - 5, 18, 15, 3); g.fill(); }
      circ(g, x, -236, 12, "#0f1738"); circ(g, x, -236, 8.5, o > 0.5 ? "#6dff9a" : "#ff5a5a");
    }
    // Wurmlöcher
    for (const x of [70, 4930]) if (x > l - 90 && x < r + 90) { oval(g, x, 3, 58, 11, 0, "#3a1e33"); oval(g, x, 0, 50, 7, 0, "#1b0d1c"); if (!worm || worm.x !== x) wormDraw(g, x, 34 + Math.sin(time * 1.7 + x) * 7, 0.18 + 0.12 * Math.sin(time * 3), x < 2500 ? 1 : -1, false); }
  }
  /* Der Wurm. h = wie weit er herausschaut, open = Maul auf */
  function wormDraw(g, x, h, open, face, big) {
    const w = big ? 47 : 24; g.save(); g.beginPath(); g.rect(x - 130, -500, 260, 503); g.clip(); g.translate(x, 0); g.scale(face, 1);
    g.fillStyle = "#8d3b8f"; g.beginPath(); g.roundRect(-w - 2, -h, w * 2 + 4, h + 60, [w, w, 0, 0]); g.fill(); g.fillStyle = "#c561bd"; g.beginPath(); g.roundRect(-w + 2, -h + 2, w * 2 - 6, h + 60, [w, w, 0, 0]); g.fill();
    g.strokeStyle = "#8d3b8f"; g.lineWidth = w * 0.09; for (let y = -h + w * 2; y < 10; y += w * 0.6) { g.beginPath(); g.moveTo(-w, y); g.quadraticCurveTo(0, y + w * 0.24, w, y); g.stroke(); }
    const my = -h + w * 0.95, mh = w * open; oval(g, w * 0.12, my, w * 0.76, Math.max(1.5, mh), 0, "#4a0f35"); if (mh > 6) { g.fillStyle = "#fff"; for (let k = -2; k < 3; k++) for (const s of [-1, 1]) { const tx = w * 0.12 + k * w * 0.27, ty = my + s * mh * Math.sqrt(1 - (k * 0.33) ** 2); g.beginPath(); g.moveTo(tx - w * 0.12, ty); g.lineTo(tx + w * 0.12, ty); g.lineTo(tx, ty - s * Math.min(mh * 0.5, w * 0.3)); g.fill(); } }
    for (const [ex, er] of [[-w * 0.26, 0.24], [w * 0.4, 0.21]]) { const ey = -h + w * (big ? 0.12 : 0.26); circ(g, ex, ey, w * er, "#fff"); circ(g, ex + w * 0.08, ey + 1, w * er * 0.5, "#17202b"); }
    g.restore();
  }
  /* Ziel erreicht: Der Wurm schnappt zu. t = Schritte seit dem Sieg */
  const feed = (x, t) => { worm = { x: x < 2500 ? 70 : 4930, t }; };
  function wormFront(g) {
    if (!worm) return; const t = worm.t, up = t < 26 ? 0 : t < 40 ? (t - 26) / 14 : t < 74 ? 1 : Math.max(0, 1 - (t - 74) / 30), bite = t < 40 ? 0.95 : t < 46 ? 0.95 - (t - 40) / 6.6 : 0.06 + 0.12 * Math.abs(Math.sin((t - 46) * 0.32));
    if (up > 0) wormDraw(g, worm.x, 150 * up, Math.max(0.04, bite), worm.x < 2500 ? 1 : -1, true);
  }
  function doorTick(w) { for (let k = 1; k < 5; k++) { const open = w.prio === 0 ? k > w.room : w.prio === 1 ? k <= w.room : false; doors[k] = clamp(doors[k] + (open ? 0.09 : -0.12), 0, 1); } }
  /* ---------- Raumstation ---------- */
  const sterne = Array.from({ length: 150 }, (_, i) => ({ x: (i * 263) % 1000 / 1000, y: (i * 149) % 997 / 997, s: 1 + (i * 7) % 5 * 0.45, f: 0.05 + (i % 3) * 0.05, p: i }));
  function backAll(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, t = v.y, b = v.y + v.h, mid = W / 2, o = (v.x - mid);
    const sky = g.createLinearGradient(0, t, 0, b); sky.addColorStop(0, "#0a0d2e"); sky.addColorStop(0.55, "#251a5c"); sky.addColorStop(1, "#4a2a78"); g.fillStyle = sky; g.fillRect(l, t, v.w, v.h);
    // Nebel und Sterne
    for (const [x, y, rx, ry, a, c] of [[-420, -330, 420, 90, -0.2, "rgba(214,92,190,.13)"], [380, -120, 460, 110, 0.18, "rgba(80,150,255,.13)"], [60, 90, 520, 100, -0.1, "rgba(214,92,190,.12)"]]) oval(g, mid + x + o * 0.85, y, rx, ry, a, c);
    for (const s of sterne) { const w = v.w * 1.3, x = l - v.w * 0.15 + (((s.x * w - o * s.f) % w) + w) % w, y = t + ((s.y * v.h * 1.2 - v.y * s.f) % (v.h * 1.2) + v.h * 1.2) % (v.h * 1.2); g.globalAlpha = 0.55 + 0.45 * Math.sin(time * 1.4 + s.p * 2.1); circ(g, x, y, s.s, s.p % 9 ? "#dfe6ff" : "#ffe3a1"); } g.globalAlpha = 1;
    // großer Ringplanet, kleiner Mond
    const px = mid + 250 + o * 0.86, py = -330 + v.y * 0.1; g.save(); g.translate(px, py); g.rotate(-0.32);
    const ring = (a0, a1) => { for (const [k, c, q] of [[1, "#ffcf8a", 13], [1.17, "#e98a6b", 7]]) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); g.ellipse(0, 0, 176 * k, 40 * k, 0, a0, a1); g.stroke(); } };
    ring(Math.PI, Math.PI * 2); circ(g, 0, 0, 104, "#ff8f5c"); g.save(); g.beginPath(); g.arc(0, 0, 104, 0, 7); g.clip(); for (const [y, h, c] of [[-70, 24, "#ffb27a"], [-26, 15, "#e8693f"], [6, 30, "#ffb27a"], [56, 20, "#e8693f"]]) { g.fillStyle = c; g.beginPath(); g.ellipse(0, y, 130, h * 0.5, 0, 0, 7); g.fill(); } oval(g, 44, 34, 112, 118, 0.3, "rgba(70,20,80,.28)"); circ(g, 0, 0, 0, "#fff"); g.restore(); ring(0, Math.PI); g.restore();
    circ(g, mid - 520 + o * 0.8, -420, 34, "#7fd6d0"); circ(g, mid - 510 + o * 0.8, -412, 9, "#57b3b0"); circ(g, mid - 534 + o * 0.8, -430, 6, "#57b3b0");
    // Verbindungsrohre zwischen den Modulen, ganz hinten
    g.fillStyle = "#26335e"; g.fillRect(-60, -98, W + 120, 26); g.fillStyle = "#31416f"; g.fillRect(-60, -98, W + 120, 10); g.fillStyle = "#1c2748"; for (let x = 20; x < W; x += 58) if (x > l - 10 && x < r + 10) g.fillRect(x, -101, 7, 32);
    // Module: Rückwand mit Paneelen, Bullaugen und Streifen
    module().forEach(([x0, x1], n) => {
      if (x1 < l || x0 > r) return; const w = x1 - x0;
      g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(x0 - 5, HULL - 5, w + 10, 190, 26); g.fill(); g.fillStyle = "#43568a"; g.beginPath(); g.roundRect(x0, HULL, w, 184, 22); g.fill();
      g.fillStyle = "#53689f"; g.beginPath(); g.roundRect(x0 + 6, HULL + 6, w - 12, 22, 14); g.fill();
      g.strokeStyle = "rgba(24,34,68,.5)"; g.lineWidth = 2; g.beginPath(); for (let x = x0 + 74; x < x1 - 30; x += 94) { g.moveTo(x, HULL + 32); g.lineTo(x, -4); } g.moveTo(x0 + 4, -46); g.lineTo(x1 - 4, -46); g.stroke();
      g.fillStyle = "#ff8a4d"; g.fillRect(x0 + 2, -42, w - 4, 8);
      for (let x = x0 + 121, k = 0; x < x1 - 40; x += 188, k++) { circ(g, x, -104, 34, "#1c2748"); circ(g, x, -104, 30, "#c9d8f5"); circ(g, x, -104, 23, "#141a45"); for (let q = 0; q < 4; q++) circ(g, x - 13 + (q * 17 + n * 7 + k * 5) % 27, -114 + (q * 11 + k * 3) % 24, 1.3, "#fff"); g.fillStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(x - 17, -92); g.lineTo(x + 1, -126); g.lineTo(x + 10, -123); g.lineTo(x - 8, -86); g.fill(); }
      for (let x = x0 + 40; x < x1 - 20; x += 188) { const on = Math.sin(time * 2.4 + x) > 0; circ(g, x, HULL + 17, 5, "#1c2748"); circ(g, x, HULL + 17, 3.2, on ? "#7dffb0" : "#3f8f74"); }
    });
    const m = module()[Math.floor(module().length / 2)], cx = Math.min(m[1] - 90, (m[0] + m[1]) / 2 + 47); if (cx > l - 120 && cx < r + 120) { g.save(); g.translate(cx, -70); g.rotate(-0.03); g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(-62, -23, 128, 52, 7); g.fill(); g.fillStyle = "#fff3d6"; g.beginPath(); g.roundRect(-64, -26, 128, 52, 7); g.fill(); g.fillStyle = "#1c2748"; g.textAlign = "center"; g.font = "16px 'Wurm Lilita', Impact, sans-serif"; g.fillText("Bitte nicht", 0, -5); g.fillStyle = "#e0456a"; g.fillText("abdriften!", 0, 15); g.restore(); }
    // Farbe klebt nur an den Modulen
    g.save(); g.beginPath(); for (const [x0, x1] of module()) g.roundRect(x0, HULL, x1 - x0, 184, 22); g.clip(); drawLayer(g, oldWall, v); drawLayer(g, wall, v); g.restore();
  }
  function plate(g, p, time, rot) {
    const w = p.x1 - p.x0, m = (p.x0 + p.x1) / 2; g.globalAlpha = 0.3 + 0.1 * Math.sin(time * 5 + p.x0); oval(g, m, p.y + 26, w * 0.36, 15, 0, "#6fe9ff"); g.globalAlpha = 1;
    g.fillStyle = "#1c2748"; g.beginPath(); g.moveTo(p.x0 + 14, p.y + 8); g.lineTo(p.x1 - 14, p.y + 8); g.lineTo(p.x1 - 34, p.y + 23); g.lineTo(p.x0 + 34, p.y + 23); g.fill(); g.fillStyle = "#6fe9ff"; g.fillRect(m - w * 0.2, p.y + 19, w * 0.4, 3.4);
    g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(p.x0 - 6, p.y - 4, w + 12, 17, 8); g.fill(); g.fillStyle = rot ? "#ff8a4d" : "#8fa5d6"; g.beginPath(); g.roundRect(p.x0 - 4, p.y - 2, w + 8, 13, 6); g.fill(); g.fillStyle = rot ? "#ffc09a" : "#eaf1ff"; g.beginPath(); g.roundRect(p.x0 - 4, p.y - 3, w + 8, 7, 4); g.fill();
  }
  function deckAll(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, k = [0, ...MAP.pits.flat(), W];
    for (let i = 0; i < k.length; i += 2) {
      const a = i ? k[i] : -60, b = k[i + 1] < W ? k[i + 1] : W + 60; if (b < l || a > r) continue; const w = b - a, m = (a + b) / 2;
      for (const x of [a + w * 0.22, b - w * 0.22]) { const f = 26 + Math.sin(time * 22 + x) * 5; g.fillStyle = "rgba(111,233,255,.35)"; g.beginPath(); g.moveTo(x - 17, 88); g.quadraticCurveTo(x, 104 + f * 1.8, x + 17, 88); g.fill(); g.fillStyle = "#e8fdff"; g.beginPath(); g.moveTo(x - 9, 88); g.quadraticCurveTo(x, 94 + f, x + 9, 88); g.fill(); g.fillStyle = "#1c2748"; g.beginPath(); g.moveTo(x - 15, 60); g.lineTo(x + 15, 60); g.lineTo(x + 23, 90); g.lineTo(x - 23, 90); g.fill(); }
      g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(a - 4, -4, w + 8, 76, [6, 6, 34, 34]); g.fill(); g.fillStyle = "#5a6fa8"; g.beginPath(); g.roundRect(a, 0, w, 67, [2, 2, 30, 30]); g.fill(); g.fillStyle = "#475a8f"; g.beginPath(); g.roundRect(a, 36, w, 31, [0, 0, 30, 30]); g.fill();
      g.fillStyle = "#2c3a68"; for (let x = a + 44; x < b - 60; x += 74) { g.beginPath(); g.roundRect(x, 27, 40, 11, 5); g.fill(); }
      g.fillStyle = "#c3d2f2"; g.fillRect(a, -5, w, 18); g.fillStyle = "#f1f6ff"; g.fillRect(a, -5, w, 5); g.fillStyle = "#7f94c8"; g.fillRect(a, 13, w, 4);
      for (const [x, d] of [[k[i], 1], [k[i + 1], -1]]) if (x > 0 && x < W) for (let q = 0; q < 3; q++) { g.fillStyle = q % 2 ? "#1c2748" : "#ffc93d"; g.fillRect(d > 0 ? x + q * 8 : x - q * 8 - 8, -5, 8, 18); }
    }
    for (const p of MAP.plats) if (!p.mv && p.x1 > l - 20 && p.x0 < r + 20) plate(g, p, time, false);
    for (const p of MAP.solids) { const w = p.x1 - p.x0; g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(p.x0 - 3, p.y - 3, w + 6, -p.y + 3, 8); g.fill(); g.fillStyle = "#e9a23b"; g.beginPath(); g.roundRect(p.x0, p.y, w, -p.y, 6); g.fill(); g.fillStyle = "#ffcf6b"; g.beginPath(); g.roundRect(p.x0 + 3, p.y + 2, w - 6, 10, 4); g.fill(); g.fillStyle = "#1c2748"; g.beginPath(); g.roundRect(p.x0 + 12, p.y + 19, w - 24, 24, 4); g.fill(); g.fillStyle = "#7dffb0"; for (let q = 0; q < 3; q++) g.fillRect(p.x0 + 17, p.y + 24 + q * 6, (w - 34) * (0.45 + 0.5 * Math.abs(Math.sin(time * 1.3 + q * 2))), 2.6); }
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
    for (const q of MAP.plats) if (q.mv) { const p = SIM.platAt(q, TK); plate(g, p, time, true); const m = (p.x0 + p.x1) / 2; circ(g, m, p.y + 4, 4.4, "#1c2748"); circ(g, m, p.y + 4, 2.8, Math.sin(time * 6) > 0 ? "#ff5a5a" : "#7c2f3e"); }
  }
  /* Abgedriftet: eine Wolke aus kleinen Ringen, sonst Stille */
  const drift = (x) => { for (let i = 0; i < 14; i++) add({ k: "dust", x: x + rand(-20, 20), y: rand(20, 70), vx: rand(-1.6, 1.6), vy: rand(-1.2, 1.2), r: rand(3, 7), t: 0, life: rand(24, 50) }); };
  /* ---------- Kolosseum am Abend ---------- */
  let jubel = 0; const cheer = (k) => { jubel = Math.max(jubel, k); };
  let gast = null;               // Zuschauer: einmal vorgezeichnet, je Farbe und Frisur sitzend und jubelnd
  function gaeste() {
    const haar = ["glatze", "iro", "afro", "locken", "cap", "glatze"], L = [];
    for (let i = 0; i < 12; i++) L.push([0, 1].map((hoch) => {
      const c = document.createElement("canvas"); c.width = 128; c.height = 176; const g = c.getContext("2d"), f = FIGUR.COL[i % 6]; g.scale(2, 2);
      g.lineCap = "round"; g.lineWidth = 8; g.strokeStyle = f.shade; if (hoch) { g.beginPath(); g.moveTo(17, 66); g.quadraticCurveTo(6, 50, 9, 24); g.moveTo(47, 66); g.quadraticCurveTo(58, 50, 55, 24); g.stroke(); }
      g.fillStyle = f.base; g.beginPath(); g.roundRect(13, 56, 38, 40, 14); g.fill();
      FIGUR.face(g, i % 6, 32, 46, 0.92, haar[(i * 5 + (i > 5 ? 1 : 0)) % 6], hoch ? "juhu" : "ruhig");
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(72,28,66,.5)"; g.fillRect(0, 0, 128, 176); return c;
    }));
    return L;
  }
  const BRUST = -196;            // Oberkante der Mauer, dahinter sitzt das Publikum
  function backKol(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, t = v.y, mid = W / 2, o = v.x - mid; gast ||= gaeste();
    const sky = g.createLinearGradient(0, -760, 0, -300); sky.addColorStop(0, "#5b3a86"); sky.addColorStop(0.5, "#d9637a"); sky.addColorStop(1, "#ffb36b"); g.fillStyle = sky; g.fillRect(l, t, v.w, v.h);
    const sx = mid + 210 + o * 0.7; circ(g, sx, -470, 118, "rgba(255,226,150,.25)"); circ(g, sx, -470, 78, "rgba(255,232,165,.45)"); circ(g, sx, -470, 52, "#fff0b8");
    for (const [x, y, w] of [[-560, -640, 150], [-120, -560, 110], [470, -620, 170], [900, -540, 120]]) { const X = mid + x + o * 0.75 + Math.sin(time * 0.05 + x) * 20; g.fillStyle = "rgba(255,205,170,.55)"; g.beginPath(); g.roundRect(X - w / 2, y, w, 13, 7); g.roundRect(X - w / 4, y - 12, w * 0.6, 14, 7); g.fill(); }
    // oberer Ring mit Bögen, durch die der Himmel scheint; rechts ist ein Stück weggebrochen
    const ring = (x) => { const q = (x - mid) / W; return q > 0.2 && q < 0.34 ? -424 - Math.abs(((x * 7) % 23)) * 0.4 : -486; };
    g.fillStyle = "#8d4a63"; g.beginPath(); g.moveTo(-60, -330); for (let x = -60; x <= W + 60; x += 23) g.lineTo(x, ring(x)); g.lineTo(W + 60, -330); g.fill();
    g.fillStyle = "#a85d6c"; for (let x = -50; x < W + 50; x += 23) if (ring(x) < -480) g.fillRect(x, -486, 24, 9);
    for (let x = -30; x < W; x += 92) { if (x > r || x + 60 < l || ring(x) > -480 || ring(x + 60) > -480) continue; const h = g.createLinearGradient(0, -470, 0, -390); h.addColorStop(0, "#ef8a72"); h.addColorStop(1, "#ffc07c"); g.fillStyle = "#6d3553"; g.beginPath(); g.roundRect(x - 4, -470, 60, 90, [30, 30, 0, 0]); g.fill(); g.fillStyle = h; g.beginPath(); g.roundRect(x + 4, -463, 49, 84, [25, 25, 0, 0]); g.fill(); }
    // Fahnen auf dem Ring
    for (let x = 110, i = 0; x < W; x += 276, i++) if (x > l - 70 && x < r + 70 && ring(x) < -480) { g.fillStyle = "#4b2446"; g.fillRect(x - 2.5, -566, 5, 84); g.fillStyle = i % 2 ? "#ffc93d" : "#e8415c"; g.beginPath(); g.moveTo(x + 2, -564); for (let q = 0; q <= 6; q++) g.lineTo(x + 2 + q * 9, -564 + Math.sin(time * 4 + q * 0.8 + i) * q * 0.9); for (let q = 6; q >= 0; q--) g.lineTo(x + 2 + q * 9 - (q === 6 ? 12 : 0), -532 + Math.sin(time * 4 + q * 0.8 + i) * q * 0.9 - (q === 6 ? 14 : 0)); g.fill(); }
    // Ränge mit Publikum
    for (let y = 0; y < 3; y++) {
      const Y = -372 + y * 62; g.fillStyle = ["#6f3856", "#7b4060", "#87496a"][y]; g.fillRect(l, Y - 6, v.w, 80); g.fillStyle = "rgba(255,190,150,.22)"; g.fillRect(l, Y - 6, v.w, 5);
      const S = 47, a = Math.floor((l - 40) / S), b = Math.ceil((r + 40) / S);
      for (let k = a; k <= b; k++) {
        const z = Math.floor(Math.abs(Math.sin(k * 12.9898 + y * 78.233) * 43758.5453) % 97); if (z % 9 === 0) continue;
        const wild = jubel * (0.6 + z % 5 * 0.13), hop = Math.abs(Math.sin(time * (5 + z % 4) + z)) * (1.5 + wild * 15), up = wild > 0.28 || Math.sin(time * 0.7 + z * 1.7) > 0.975;
        g.drawImage(gast[z % 12][up ? 1 : 0], k * S + (y % 2) * 23 - 24, Y - 22 - hop + (z % 3) * 2, 49, 67);
      }
    }
    // Mauer um den Sand
    const w = g.createLinearGradient(0, BRUST, 0, 0); w.addColorStop(0, "#8a5570"); w.addColorStop(1, "#6b3f60"); g.fillStyle = w; g.fillRect(l, BRUST, v.w, -BRUST);
    g.strokeStyle = "rgba(60,26,58,.35)"; g.lineWidth = 2; g.beginPath(); for (let q = 0; q < 4; q++) { const Y = BRUST + 26 + q * 44; g.moveTo(l, Y); g.lineTo(r, Y); for (let x = Math.floor(l / 88) * 88 + (q % 2) * 44; x < r; x += 88) { g.moveTo(x, Y); g.lineTo(x, Y + 44); } } g.stroke();
    g.fillStyle = "#5a3052"; g.fillRect(l, BRUST - 3, v.w, 18); g.fillStyle = "#d39a86"; g.fillRect(l, BRUST - 7, v.w, 12); g.fillStyle = "#f0c09a"; g.fillRect(l, BRUST - 7, v.w, 4);
    // Gittertor in der Mitte, Banner und Fackeln
    const big = W > 2000;
    for (const x of big ? [1178, 1322] : [788, 912]) { if (x < l - 60 || x > r + 60) continue; g.fillStyle = "#4b2446"; g.beginPath(); g.roundRect(x - 40, -128, 80, 128, [40, 40, 0, 0]); g.fill(); g.fillStyle = "#2b1430"; g.beginPath(); g.roundRect(x - 32, -119, 64, 119, [32, 32, 0, 0]); g.fill(); g.strokeStyle = "#7a5372"; g.lineWidth = 4; g.beginPath(); for (let q = -2; q < 3; q++) { g.moveTo(x + q * 13, -116 + Math.abs(q) * 8); g.lineTo(x + q * 13, 0); } g.moveTo(x - 32, -70); g.lineTo(x + 32, -70); g.moveTo(x - 32, -28); g.lineTo(x + 32, -28); g.stroke(); }
    for (const x of big ? [480, 735, 1765, 2020] : [385, 655, 1045, 1315]) { if (x < l - 60 || x > r + 60) continue; const s = Math.sin(time * 1.3 + x) * 2.5; g.fillStyle = "#a02848"; g.beginPath(); g.moveTo(x - 27, BRUST + 4); g.lineTo(x + 27, BRUST + 4); g.lineTo(x + 27 + s, -78); g.lineTo(x + s, -62); g.lineTo(x - 27 + s, -78); g.fill(); g.fillStyle = "#ffc93d"; g.fillRect(x - 27, BRUST + 4, 54, 6); g.save(); g.translate(x + s * 0.5, -134); g.strokeStyle = "#ffc93d"; g.lineWidth = 8; g.lineCap = "round"; g.beginPath(); g.moveTo(-12, 20); g.quadraticCurveTo(15, 18, 5, 2); g.quadraticCurveTo(-13, -13, 7, -21); g.stroke(); circ(g, 8, -21, 2, "#a02848"); g.restore(); }
    for (const x of big ? [686, 1034, 1466, 1814] : [583, 1117]) { if (x < l - 60 || x > r + 60) continue; const f = Math.sin(time * 13 + x) * 2; circ(g, x, -152, 34 + f, "rgba(255,176,80,.16)"); circ(g, x, -152, 21 + f, "rgba(255,190,90,.2)"); g.fillStyle = "#3f1f3c"; g.beginPath(); g.moveTo(x - 7, -146); g.lineTo(x + 7, -146); g.lineTo(x + 3, -112); g.lineTo(x - 3, -112); g.fill(); for (const [k, c] of [[1, "#ff7a2e"], [0.6, "#ffd257"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - 8 * k, -146); g.quadraticCurveTo(x - 11 * k, -158, x + f * k, -146 - 25 * k); g.quadraticCurveTo(x + 11 * k, -158, x + 8 * k, -146); g.fill(); } }
    drawLayer(g, oldWall, v); drawLayer(g, wall, v);
    // Tribünen als Treppe und Säulen unter den Bögen
    const S = MAP.plats.filter((p) => p.x0 === 0 || p.x1 === W).sort((a, b) => a.y - b.y);
    for (const p of S) { const a = p.x0 ? p.x0 : l - 5, b = p.x0 ? r + 5 : p.x1; if (b < l || a > r) continue; g.fillStyle = "#a9717a"; g.fillRect(a, p.y, b - a, -p.y); g.fillStyle = "#8f5c6c"; g.fillRect(a, p.y + 12, b - a, 9); g.fillStyle = "#92606c"; for (let x = p.x0 ? p.x0 + 26 : p.x1 - 66; x > -60 && x < W + 60; x += p.x0 ? 74 : -74) { g.beginPath(); g.roundRect(x, p.y + 36, 40, 72, [20, 20, 0, 0]); g.fill(); g.fillStyle = "#6b3f60"; g.beginPath(); g.roundRect(x + 5, p.y + 42, 30, 66, [15, 15, 0, 0]); g.fill(); g.fillStyle = "#92606c"; } }
    for (const p of MAP.plats) if (p.x0 && p.x1 < W && p.x1 > l - 20 && p.x0 < r + 20) { const n = p.x1 - p.x0 > 200 ? 3 : p.x1 - p.x0 > 125 ? 2 : 1; for (let q = 0; q < n; q++) saeule(g, n === 1 ? (p.x0 + p.x1) / 2 : p.x0 + 26 + q * (p.x1 - p.x0 - 52) / (n - 1), unter(p), p.y + 12, 26); }
  }
  // Säulen stehen auf der nächsten Plattform darunter oder im Sand
  const unter = (p) => { let y = 0; for (const q of MAP.plats) if (q !== p && q.y > p.y && q.x0 < p.x0 + 40 && q.x1 > p.x1 - 40) y = Math.min(y, q.y); return y; };
  function saeule(g, x, y0, y1, b) { g.fillStyle = "#b98279"; g.fillRect(x - b / 2, y1, b, y0 - y1); g.fillStyle = "#d9a48c"; g.fillRect(x - b / 2, y1, b * 0.3, y0 - y1); g.fillStyle = "#936070"; g.fillRect(x - b * 0.04, y1, 3, y0 - y1); g.fillRect(x + b * 0.24, y1, 3, y0 - y1); g.fillStyle = "#e8b898"; g.fillRect(x - b / 2 - 5, y1, b + 10, 9); g.fillRect(x - b / 2 - 5, y0 - 9, b + 10, 9); }
  function deckKol(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, a0 = Math.max(l, -60), a1 = Math.min(r, W + 60);
    for (const p of MAP.plats) {
      if (p.x1 < l - 20 || p.x0 > r + 20) continue; const a = p.x0 ? p.x0 - 5 : l - 5, e = p.x1 < W ? p.x1 + 5 : r + 5;
      g.fillStyle = "#8a5563"; g.beginPath(); g.roundRect(a, p.y, e - a, 18, 4); g.fill(); g.fillStyle = "#eec39c"; g.beginPath(); g.roundRect(a, p.y - 3, e - a, 13, 4); g.fill(); g.fillStyle = "#ffe2b8"; g.beginPath(); g.roundRect(a, p.y - 3, e - a, 5, 3); g.fill();
      g.fillStyle = "#c99482"; for (let x = a + 34; x < e - 12; x += 58) g.fillRect(x, p.y + 3, 2.4, 7);
    }
    g.fillStyle = "#c98a5e"; g.fillRect(l, 0, v.w, b + 20); g.fillStyle = "#e0a96f"; g.beginPath(); g.moveTo(l, 0); g.lineTo(l, 40); for (let x = Math.floor(l / 40) * 40; x <= r + 40; x += 40) g.lineTo(x, 38 + Math.sin(x * 0.021) * 7); g.lineTo(r, 0); g.fill();
    g.fillStyle = "#f6d19a"; g.fillRect(l, -4, v.w, 17); g.fillStyle = "#ffe6bb"; g.fillRect(l, -4, v.w, 5);
    for (let k = Math.floor(l / 150); k * 150 < r + 60; k++) { const z = ((k * 47) % 13 + 13) % 13; oval(g, k * 150 + z * 6, 74 + z * 5, 24 + z * 1.6, 11 + z * 0.6, 0.1 * (z % 3), "#b67550"); if (z % 4 === 1) { g.save(); g.translate(k * 150 + 70, 58 + z * 3); g.rotate(z); g.fillStyle = "#f2dcc0"; g.fillRect(-15, -3, 30, 6); for (const [x, y] of [[-15, -3], [-15, 3], [15, -3], [15, 3]]) circ(g, x, y, 4, "#f2dcc0"); g.restore(); } g.fillStyle = "#e0a96f"; g.beginPath(); g.ellipse(k * 150 + 40, 7, 26, 2.4, 0, 0, 7); g.fill(); }
    for (const p of MAP.solids) { const w = p.x1 - p.x0, m = (p.x0 + p.x1) / 2; if (p.x1 < l || p.x0 > r) continue; g.fillStyle = "#b98279"; g.fillRect(p.x0, p.y, w, -p.y); g.fillStyle = "#e2b096"; g.fillRect(p.x0, p.y, w * 0.32, -p.y); g.fillStyle = "#98616a"; for (const q of [0.4, 0.62, 0.84]) g.fillRect(p.x0 + w * q, p.y + 6, 3, -p.y - 14); g.fillStyle = "#f0c8a4"; g.beginPath(); g.moveTo(p.x0 - 1, p.y + 9); g.lineTo(p.x0 - 1, p.y); g.lineTo(p.x1 + 1, p.y); g.lineTo(p.x1 + 1, p.y + 6); g.lineTo(m + 8, p.y + 10); g.lineTo(m + 2, p.y + 6); g.lineTo(m - 9, p.y + 11); g.fill(); g.fillStyle = "#d9a48c"; g.fillRect(p.x0 - 6, -10, w + 12, 10); g.fillStyle = "#98616a"; g.fillRect(p.x0 - 6, -3, w + 12, 3); }
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
    jubel *= 0.988;
  }
  /* ---------- Schloss bei Nacht: düster, alles Feste liegt vorgezeichnet in einem Bild ---------- */
  let halle = null, halleW = 0, kerzen = [], augen = [], blitzT = 0; const blitz = () => { blitzT = 1; };
  const HT = -780, zufall = (a) => { const q = Math.sin(a * 127.1 + 311.7) * 43758.5453; return q - Math.floor(q); };
  const spitz = (g, x, y, w, h) => { g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x - w / 2, y - h + w * 0.95); g.quadraticCurveTo(x - w / 2, y - h + w * 0.3, x, y - h); g.quadraticCurveTo(x + w / 2, y - h + w * 0.3, x + w / 2, y - h + w * 0.95); g.lineTo(x + w / 2, y); g.closePath(); };
  const loch = () => (W > 2000 ? W / 2 : 1120);          // hier ist die Wand eingestürzt, dahinter steht der Mond
  function krone(x) {            // Oberkante der Wand: Zinnen und die Bruchstelle
    const q = Math.abs(x - loch()) / (W > 2000 ? 190 : 150); if (q < 1) return -236 - 150 * q * q - zufall(Math.floor(x / 15)) * 18;
    return (Math.floor((x + 6000) / 34) % 2 ? -404 : -384) - (zufall(Math.floor(x / 34)) > 0.86 ? -14 : 0);
  }
  function ritter(g, x, k) {     // Riesenritter aus Stein, beide Hände auf dem Schwert
    g.save(); g.translate(x, 0); g.scale(k, 1); const A = "#3d4a68", B = "#566686", C = "#28324c", D = "#1a2136", poly = (c, ...p) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); };
    poly(D, -62, 0, -56, -34, 56, -34, 62, 0); poly(C, -56, -34, -50, -44, 50, -44, 56, -34); poly(B, -56, -34, -50, -44, -40, -44, -46, -34);
    poly(C, -46, -44, -52, -170, -40, -214, 40, -214, 52, -170, 46, -44);                                      // Umhang
    poly(A, -30, -44, -26, -120, -3, -120, -4, -44); poly(C, 4, -44, 3, -120, 26, -120, 30, -44); poly(B, -30, -44, -26, -120, -20, -120, -23, -44);
    poly(A, -32, -112, -36, -196, 36, -196, 32, -112, 0, -96); poly(B, -32, -112, -36, -196, -24, -196, -21, -110); poly(C, 6, -100, 8, -196, 36, -196, 32, -112);
    for (const s of [-1, 1]) { g.save(); g.scale(s, 1); poly(s < 0 ? B : A, 26, -212, 56, -204, 60, -176, 34, -172); poly(s < 0 ? A : C, 40, -178, 58, -178, 50, -134, 12, -128, 10, -144, 36, -148); poly(D, 52, -206, 66, -228, 60, -196); g.restore(); }
    poly("#8d9cb8", -4, -128, 4, -128, 4, -42, 0, -32, -4, -42); poly("#5c6b8a", 0, -128, 4, -128, 4, -42, 0, -32); poly(D, -24, -140, 24, -140, 24, -131, -24, -131); poly(D, -4, -160, 4, -160, 4, -140, -4, -140); g.fillStyle = B; g.beginPath(); g.roundRect(-11, -155, 22, 13, 5); g.fill();
    poly(A, -19, -204, -22, -238, -12, -258, 12, -258, 22, -238, 19, -204, 0, -196); poly(B, -19, -204, -22, -238, -12, -258, -6, -258, -11, -204); poly(D, -16, -236, 16, -236, 14, -228, 4, -226, 3, -206, -3, -206, -4, -226, -14, -228);
    poly(C, -20, -246, -44, -276, -34, -240); poly(C, 20, -246, 44, -276, 34, -240); poly(B, -20, -246, -44, -276, -38, -250); g.restore(); augen.push([x - 8 * k, -232], [x + 8 * k, -232]);
  }
  function bauHalle() {
    const S = W > 2000 ? 1.25 : 1.6, c = document.createElement("canvas"); c.width = (W + 120) * S; c.height = -HT * S; const g = c.getContext("2d"); g.scale(S, S); g.translate(60, -HT); kerzen = []; augen = []; const big = W > 2000, mid = W / 2;
    // Türme über der Wand
    for (const [x, w, h] of big ? [[250, 130, 690], [1850, 130, 690], [700, 90, 560], [1400, 90, 560]] : [[215, 120, 690], [560, 84, 560]]) { g.fillStyle = "#1b2238"; g.fillRect(x - w / 2, -h, w, h - 320); g.fillStyle = "#2a3452"; g.fillRect(x - w / 2, -h, w * 0.24, h - 320); g.fillStyle = "#131829"; g.beginPath(); g.moveTo(x - w / 2 - 14, -h + 4); g.lineTo(x, -h - 84); g.lineTo(x + w / 2 + 14, -h + 4); g.fill(); g.fillStyle = "#e9a545"; spitz(g, x + 4, -h + 92, 20, 46); g.fill(); g.fillStyle = "#131829"; g.fillRect(x + 2.5, -h + 44, 3, 50); g.fillRect(x - 8, -h + 68, 24, 3); }
    // Wand
    const w = g.createLinearGradient(0, -400, 0, 0); w.addColorStop(0, "#2d3856"); w.addColorStop(0.5, "#222b45"); w.addColorStop(1, "#171d31"); g.fillStyle = w; g.beginPath(); g.moveTo(-60, 0); for (let x = -60; x <= W + 60; x += 2) g.lineTo(x, krone(x)); g.lineTo(W + 60, 0); g.fill();
    g.strokeStyle = "#5b6d92"; g.lineWidth = 3; g.beginPath(); for (let x = -60; x <= W + 60; x += 2) g.lineTo(x, krone(x) + 1.5); g.stroke();
    g.save(); g.globalCompositeOperation = "source-atop"; for (let i = 0; i < W / 5; i++) { const x = zufall(i) * W, y = -zufall(i + 900) * 390; g.fillStyle = zufall(i + 77) > 0.5 ? "rgba(90,108,150,.16)" : "rgba(8,10,22,.26)"; g.beginPath(); g.roundRect(x, y, 26 + zufall(i + 5) * 26, 14, 3); g.fill(); } g.restore();
    // Fenster, dazwischen Bündelpfeiler, einige Nischen mit Rittern
    const N = big ? 11 : 7, B = W / N, stat = big ? [2, 8] : [2], sp = 40;
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * B; if (Math.abs(x - loch()) < (big ? 190 : 120)) continue;
      if (stat.includes(i)) { g.fillStyle = "#0f1424"; spitz(g, x, 0, 150, 318); g.fill(); g.strokeStyle = "#3b4869"; g.lineWidth = 7; spitz(g, x, 0, 150, 318); g.stroke(); ritter(g, x, 1); continue; }
      g.fillStyle = "#0d1120"; spitz(g, x, -112, 88, 236); g.fill(); const q = g.createLinearGradient(0, -340, 0, -112); q.addColorStop(0, "#a9cbe0"); q.addColorStop(0.5, "#5f86ad"); q.addColorStop(1, "#2d4469"); g.fillStyle = q; spitz(g, x, -118, 74, 220); g.fill();
      if (i % 3 === 1) for (let k = 0; k < 9; k++) { g.fillStyle = ["rgba(150,28,60,.55)", "rgba(76,40,130,.5)", "rgba(24,90,120,.45)"][k % 3]; g.save(); spitz(g, x, -118, 74, 220); g.clip(); g.beginPath(); g.moveTo(x - 37 + (k % 3) * 25, -330 + Math.floor(k / 3) * 72); g.lineTo(x - 12 + (k % 3) * 25, -300 + Math.floor(k / 3) * 72); g.lineTo(x - 25 + (k % 3) * 25, -262 + Math.floor(k / 3) * 72); g.fill(); g.restore(); }
      g.strokeStyle = "#0d1120"; g.lineWidth = 5; g.beginPath(); g.moveTo(x, -112); g.lineTo(x, -300); for (const y of [-160, -212, -262]) { g.moveTo(x - 40, y); g.lineTo(x + 40, y); } g.stroke(); g.beginPath(); g.arc(x, -290, 15, 0, 7); g.stroke(); g.strokeStyle = "#465678"; g.lineWidth = 3; spitz(g, x, -112, 90, 238); g.stroke(); g.fillStyle = "#3b4869"; g.fillRect(x - 53, -114, 106, 9);
    }
    for (let i = 0; i <= N; i++) { const x = i * B; if (Math.abs(x - loch()) < 110) continue; g.fillStyle = "#1a2136"; g.fillRect(x - 17, -372, 34, 372); g.fillStyle = "#44537a"; g.fillRect(x - 17, -372, 7, 372); g.fillStyle = "#303c5c"; g.fillRect(x - 5, -372, 8, 372); g.fillStyle = "#101526"; g.fillRect(x + 11, -372, 6, 372); for (const [y, h, e] of [[-372, 14, 9], [-250, 8, 5], [-20, 20, 8]]) { g.fillStyle = "#3b4869"; g.fillRect(x - 17 - e, y, 34 + 2 * e, h); g.fillStyle = "#6a7ca3"; g.fillRect(x - 17 - e, y, 34 + 2 * e, 3); }
      // Wasserspeier hockt auf dem Pfeiler
      if (i % 2 === 0) { g.save(); g.translate(x, -404); if (i % 4) g.scale(-1, 1); g.fillStyle = "#10152a"; g.beginPath(); g.moveTo(-16, 32); g.quadraticCurveTo(-22, 0, -4, -6); g.lineTo(-30, -36); g.lineTo(-8, -26); g.lineTo(4, -14); g.lineTo(6, -28); g.lineTo(13, -17); g.lineTo(24, -24); g.lineTo(23, -10); g.lineTo(36, -3); g.lineTo(22, 2); g.quadraticCurveTo(20, 14, 26, 32); g.fill(); g.restore(); augen.push([x + (i % 4 ? -21 : 21), -412]); } }
    // Thron
    const tx = mid; g.fillStyle = "#0f1424"; for (const [a, h] of [[92, 12], [72, 24]]) g.fillRect(tx - a, -h, 2 * a, h); g.fillStyle = "#3b4869"; g.fillRect(tx - 92, -12, 184, 3); g.fillRect(tx - 72, -24, 144, 3);
    g.fillStyle = "#0b0f1d"; g.beginPath(); g.moveTo(tx - 42, -24); g.lineTo(tx - 46, -120); g.lineTo(tx - 58, -168); g.lineTo(tx - 32, -138); g.lineTo(tx - 22, -190); g.lineTo(tx - 10, -146); g.lineTo(tx, -206); g.lineTo(tx + 10, -146); g.lineTo(tx + 22, -190); g.lineTo(tx + 32, -138); g.lineTo(tx + 58, -168); g.lineTo(tx + 46, -120); g.lineTo(tx + 42, -24); g.fill(); g.fillStyle = "#5e1426"; g.beginPath(); g.roundRect(tx - 24, -122, 48, 74, [22, 22, 4, 4]); g.fill(); g.fillStyle = "#7d1f35"; g.fillRect(tx - 32, -52, 64, 12); g.fillStyle = "#1d2540"; g.fillRect(tx - 46, -72, 14, 48); g.fillRect(tx + 32, -72, 14, 48);
    circ(g, tx, -142, 10, "#c9c6b4"); g.fillRect(tx - 5, -136, 10, 8); g.fillStyle = "#c9c6b4"; g.fillRect(tx - 6, -136, 12, 6); circ(g, tx - 4, -142, 2.8, "#0b0f1d"); circ(g, tx + 4, -142, 2.8, "#0b0f1d");
    // zerrissene Banner und Ketten
    for (const i of big ? [1, 4, 7, 10] : [1, 3, 6]) { const x = i * B; g.fillStyle = "#6b1a2c"; g.beginPath(); g.moveTo(x - 24, -330); g.lineTo(x + 24, -330); g.lineTo(x + 24, -196); g.lineTo(x + 15, -212); g.lineTo(x + 8, -180); g.lineTo(x - 3, -204); g.lineTo(x - 12, -174); g.lineTo(x - 17, -206); g.lineTo(x - 24, -192); g.fill(); g.fillStyle = "#45101e"; g.fillRect(x + 12, -330, 12, 120); g.fillStyle = "#c08a3e"; g.fillRect(x - 28, -334, 56, 6); g.beginPath(); g.moveTo(x - 13, -256); g.lineTo(x - 13, -276); g.lineTo(x - 6, -266); g.lineTo(x, -282); g.lineTo(x + 6, -266); g.lineTo(x + 13, -276); g.lineTo(x + 13, -256); g.fill(); }
    // Kerzen auf dem Boden, an Pfeilern
    for (let i = 0; i <= N; i++) for (let k = 0; k < 4; k++) { const x = i * B + (k < 2 ? -44 : 34) + (k % 2) * 13, h = 8 + zufall(i * 7 + k) * 17; if (overPit(x) || x < 6 || x > W - 6 || zufall(i * 3 + k) < 0.22) continue; g.fillStyle = "#d8cfae"; g.fillRect(x - 3.5, -h, 7, h); g.fillStyle = "#a89a78"; g.fillRect(x + 1, -h, 2.5, h); kerzen.push([x, -h, k]); }
    for (const x of big ? [610, 990, 1110, 1490] : [600, 800]) { g.strokeStyle = "#5a4c3e"; g.lineWidth = 5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, -84); g.moveTo(x - 19, -98); g.quadraticCurveTo(x - 17, -80, x, -80); g.quadraticCurveTo(x + 17, -80, x + 19, -98); g.moveTo(x - 11, 0); g.lineTo(x, -11); g.lineTo(x + 11, 0); g.stroke(); for (const e of [-19, 0, 19]) { g.fillStyle = "#d8cfae"; g.fillRect(x + e - 3, -112 + (e ? 0 : 14) - 4, 6, 16); kerzen.push([x + e, -116 + (e ? 0 : 14), 1]); } }
    halle = { c, S }; halleW = W;
  }
  function flamme(g, x, y, k, time) { const f = Math.sin(time * 11 + x * 3) * 1.4 + Math.sin(time * 23 + x) * 0.8; g.fillStyle = "#ff9a3d"; g.beginPath(); g.moveTo(x - 3.4 * k, y); g.quadraticCurveTo(x - 4.6 * k, y - 6 * k, x + f * 0.6, y - 14 * k); g.quadraticCurveTo(x + 4.6 * k, y - 6 * k, x + 3.4 * k, y); g.fill(); circ(g, x, y - 4 * k, 2.3 * k, "#fff0b0"); }
  let schein = null; const leuchte = (g, x, y, r, a) => { if (!schein) { schein = document.createElement("canvas"); schein.width = schein.height = 128; const q = schein.getContext("2d"), v = q.createRadialGradient(64, 64, 2, 64, 64, 64); v.addColorStop(0, "rgba(255,176,84,.9)"); v.addColorStop(0.4, "rgba(255,140,56,.3)"); v.addColorStop(1, "rgba(255,120,40,0)"); q.fillStyle = v; q.fillRect(0, 0, 128, 128); } g.globalAlpha = a; g.drawImage(schein, x - r, y - r, 2 * r, 2 * r); g.globalAlpha = 1; };
  function backSch(g, v, time) {
    if (!halle || halleW !== W) bauHalle(); const l = v.x - v.w / 2, r = v.x + v.w / 2, t = v.y, mid = W / 2, o = v.x - mid, L = loch(), bz = blitzT; blitzT = Math.max(0, blitzT - 0.03);
    const sky = g.createLinearGradient(0, -820, 0, -230); sky.addColorStop(0, "#060812"); sky.addColorStop(0.55, "#17203c"); sky.addColorStop(1, "#40527a"); g.fillStyle = sky; g.fillRect(l, t, v.w, v.h);
    if (bz > 0) { g.fillStyle = `rgba(190,210,255,${(bz > 0.7 || bz < 0.45 ? bz * 0.32 : 0.05).toFixed(3)})`; g.fillRect(l, t, v.w, v.h); }
    const mx = L + (v.x - L) * 0.22, my = -424 + v.y * 0.05; circ(g, mx, my, 150, "rgba(190,212,240,.10)"); circ(g, mx, my, 116, "rgba(200,220,245,.14)"); circ(g, mx, my, 86, "#dfe7ea"); for (const [x, y, s] of [[-30, -22, 17], [24, 12, 23], [-12, 38, 12], [42, -36, 9], [-52, 16, 8]]) circ(g, mx + x, my + y, s, "#c3d0d8");
    // ferne Türme, Wolkenfetzen, Fledermäuse
    g.fillStyle = "#1a2340"; for (let i = -9; i < 10; i++) { const x = L + i * 118 + o * 0.35, h = 300 + zufall(i + 40) * 130, w = 26 + zufall(i + 60) * 26; if (x < l - 90 || x > r + 90) continue; g.fillRect(x - w, -h, w * 2, h); g.beginPath(); g.moveTo(x - w - 6, -h); g.lineTo(x, -h - 62 - zufall(i) * 40); g.lineTo(x + w + 6, -h); g.fill(); }
    for (let i = 0; i < 7; i++) { const q = W + 700, x = ((i * 377 + time * (7 + i * 2)) % q + q) % q - 350 + o * 0.4, y = -640 + zufall(i + 9) * 250; g.fillStyle = "rgba(28,36,62,.62)"; g.beginPath(); g.ellipse(x, y, 150, 13, 0, 0, 7); g.ellipse(x + 50, y - 10, 90, 12, 0, 0, 7); g.fill(); }
    g.fillStyle = "#070914"; for (let i = 0; i < 6; i++) { const a = time * (0.5 + i * 0.09) + i * 2, x = L + Math.sin(a) * (150 + i * 34) + o * 0.3, y = -470 + Math.sin(a * 1.7 + i) * 54, f = Math.sin(time * 15 + i) * 6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - 8, y - 9 - f, x - 17, y - f); g.quadraticCurveTo(x - 9, y - 1, x, y + 5); g.quadraticCurveTo(x + 9, y - 1, x + 17, y - f); g.quadraticCurveTo(x + 8, y - 9 - f, x, y); g.fill(); }
    // die Halle selbst
    { const x0 = Math.max(l, -60), x1 = Math.min(r, W + 60), y0 = Math.max(t, HT), y1 = Math.min(0, t + v.h), S = halle.S; if (x1 > x0 && y1 > y0) g.drawImage(halle.c, (x0 + 60) * S, (y0 - HT) * S, (x1 - x0) * S, (y1 - y0) * S, x0, y0, x1 - x0, y1 - y0); }
    // Mondlicht fällt schräg herein
    const m = g.createLinearGradient(0, -330, 0, 0); m.addColorStop(0, "rgba(160,200,240,.20)"); m.addColorStop(1, "rgba(160,200,240,0)"); g.fillStyle = m; const N = W > 2000 ? 11 : 7, B = W / N;
    for (let i = 0; i < N; i++) { const x = (i + 0.5) * B; if (x < l - 260 || x > r + 60 || (N > 7 ? [2, 8] : [2]).includes(i)) continue; g.beginPath(); g.moveTo(x - 34, -300); g.lineTo(x + 34, -300); g.lineTo(x + 176, 0); g.lineTo(x + 62, 0); g.fill(); }
    for (const [x, y] of augen) if (x > l - 9 && x < r + 9) { const a = 0.45 + 0.4 * Math.sin(time * 1.6 + x); circ(g, x, y, 5.5, `rgba(255,50,40,${(a * 0.3).toFixed(2)})`); circ(g, x, y, 2.3, `rgba(255,96,70,${(0.4 + a * 0.6).toFixed(2)})`); }
    for (const [x, y, k] of kerzen) if (x > l - 60 && x < r + 60) { if (k % 2) leuchte(g, x, y - 6, 52 + Math.sin(time * 9 + x) * 3, 0.5); flamme(g, x, y, 0.9, time); }
    drawLayer(g, oldWall, v); drawLayer(g, wall, v);
    // Pfeiler unter den Galerien
    for (const p of MAP.plats) { if (p.x1 < l - 20 || p.x0 > r + 20 || p.y < -400) continue; const u = unter(p), rand1 = p.x0 === 0 || p.x1 === W; for (const x of rand1 ? [p.x0 ? p.x0 + 14 : p.x1 - 14] : p.x1 - p.x0 > 300 ? [p.x0 + 20, (p.x0 + p.x1) / 2, p.x1 - 20] : [p.x0 + 20, p.x1 - 20]) { let y = u; for (const q of MAP.plats) if (q.y > p.y && x > q.x0 && x < q.x1) y = Math.min(y === u && u === 0 ? 0 : y, q.y); if (y === 0 && overPit(x)) { g.fillStyle = "#2b3654"; g.beginPath(); g.moveTo(x - 9, p.y + 10); g.lineTo(x + 9, p.y + 10); g.lineTo(x, p.y + 48); g.fill(); continue; } g.fillStyle = "#2b3654"; g.fillRect(x - 8, p.y + 10, 16, y - p.y - 10); g.fillStyle = "#5a6b92"; g.fillRect(x - 8, p.y + 10, 4, y - p.y - 10); g.fillStyle = "#3d4a6b"; g.fillRect(x - 12, y - 10, 24, 10); g.beginPath(); g.moveTo(x - 24, p.y + 10); g.quadraticCurveTo(x - 9, p.y + 14, x - 8, p.y + 34); g.lineTo(x + 8, p.y + 34); g.quadraticCurveTo(x + 9, p.y + 14, x + 24, p.y + 10); g.fill(); } }
  }
  function stacheln(g, a, b, y0, n, h, c1, c2) { const s = (b - a) / n; for (let i = 0; i < n; i++) { const x = a + (i + 0.5) * s; g.fillStyle = c1; g.beginPath(); g.moveTo(x - s * 0.36, y0); g.lineTo(x, y0 - h - (i % 2) * 7); g.lineTo(x + s * 0.36, y0); g.fill(); g.fillStyle = c2; g.beginPath(); g.moveTo(x - s * 0.36, y0); g.lineTo(x, y0 - h - (i % 2) * 7); g.lineTo(x - s * 0.06, y0); g.fill(); } }
  function deckSch(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, k = [0, ...MAP.pits.flat(), W];
    g.fillStyle = "#0a0d1a"; g.fillRect(l, 0, v.w, b + 20);
    for (let i = 0; i < k.length; i += 2) {
      const a = i ? k[i] : l - 5, e = k[i + 1] < W ? k[i + 1] : r + 5; if (e < l || a > r) continue;
      g.fillStyle = "#1a2136"; g.fillRect(a, 0, e - a, b + 20);
      for (let q = 0; q < 5; q++) for (let x = Math.floor(Math.max(a, l) / 74) * 74 + (q % 2) * 37; x < Math.min(e, r); x += 74) { const x0 = Math.max(a, x + 2), x1 = Math.min(e, x + 72), z = zufall(x * 0.13 + q * 9); if (x1 - x0 < 5) continue; g.fillStyle = z > 0.6 ? "#262f4a" : z > 0.3 ? "#212942" : "#1d243b"; g.fillRect(x0, 17 + q * 27, x1 - x0, 24); if (z > 0.9 && x1 - x0 > 40) { circ(g, x + 36, 27 + q * 27, 7.5, "#a9a897"); g.fillStyle = "#a9a897"; g.fillRect(x + 31, 31 + q * 27, 10, 6); circ(g, x + 33, 27 + q * 27, 2.2, "#11162a"); circ(g, x + 39, 27 + q * 27, 2.2, "#11162a"); } }
      g.fillStyle = "#3f4d70"; g.fillRect(a, -4, e - a, 19); g.fillStyle = "#93a6c9"; g.fillRect(a, -4, e - a, 5); g.fillStyle = "#28324d"; for (let x = Math.ceil(Math.max(a, l) / 62) * 62; x < Math.min(e, r); x += 62) g.fillRect(x, 1, 3, 14);
      if (k[i + 1] < W) { g.fillStyle = "#93a6c9"; g.fillRect(e - 5, -4, 5, 40); } if (i) { g.fillStyle = "#5c6d94"; g.fillRect(a, -4, 5, 40); }
    }
    // roter Läufer bis zum Thron
    { const a = W > 2000 ? 830 : 470, e = W - a; g.fillStyle = "#7a1c31"; g.fillRect(a, -5, e - a, 8); g.fillStyle = "#a83248"; g.fillRect(a, -5, e - a, 3); g.fillStyle = "#c08a3e"; g.fillRect(a, 2, e - a, 2); }
    for (const [p0, p1] of MAP.pits) { const q = g.createLinearGradient(0, 0, 0, 100); q.addColorStop(0, "#141a2e"); q.addColorStop(1, "#04050b"); g.fillStyle = q; g.fillRect(p0, 0, p1 - p0, b + 20); stacheln(g, p0, p1, 112, 6, 66, "#4d5b7c", "#8797b8"); }
    for (const p of MAP.plats) {
      if (p.x1 < l - 20 || p.x0 > r + 20) continue; const a = p.x0 ? p.x0 - 4 : l - 5, e = p.x1 < W ? p.x1 + 4 : r + 5;
      if (p.y < -400) { g.fillStyle = "#1f2740"; for (let x = p.x0 + 4; x < p.x1 - 18; x += 38) { g.fillRect(x, p.y - 25, 22, 26); g.fillStyle = "#44537a"; g.fillRect(x, p.y - 25, 22, 3); g.fillRect(x, p.y - 25, 3, 26); g.fillStyle = "#1f2740"; } }
      g.fillStyle = "#1a2136"; g.beginPath(); g.moveTo(a, p.y + 6); g.lineTo(e, p.y + 6); g.lineTo(e - 7, p.y + 19); g.lineTo(a + 7, p.y + 19); g.fill(); g.fillStyle = "#4b5a80"; g.fillRect(a, p.y - 3, e - a, 14); g.fillStyle = "#a9bad8"; g.fillRect(a, p.y - 3, e - a, 4.5); g.fillStyle = "#2f3a58"; for (let x = a + 30; x < e - 8; x += 44) g.fillRect(x, p.y + 2, 2.6, 9);
    }
    for (const p of MAP.solids) { const w = p.x1 - p.x0; if (p.x1 < l || p.x0 > r) continue; g.fillStyle = "#38456a"; g.fillRect(p.x0 + 3, p.y + 8, w - 6, -p.y - 8); g.fillStyle = "#55658c"; g.fillRect(p.x0 + 3, p.y + 8, 7, -p.y - 8); g.fillStyle = "#1a2136"; spitz(g, (p.x0 + p.x1) / 2, -6, 24, 32); g.fill(); g.fillStyle = "#6a7ca3"; g.fillRect(p.x0, p.y, w, 10); g.fillStyle = "#b9c8e2"; g.fillRect(p.x0, p.y, w, 4); g.fillStyle = "#28324d"; g.fillRect(p.x0, -5, w, 5); }
    drawLayer(g, oldFloor, v); drawLayer(g, floor, v);
  }
  function frontSch(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2;
    for (const [p0, p1] of MAP.pits) { g.fillStyle = "#04050b"; g.fillRect(p0, 96, p1 - p0, v.y + v.h - 90); stacheln(g, p0 + 9, p1 - 9, 112, 5, 50, "#65759a", "#b4c2dc"); }
    // Nebel kriecht über den Boden, dünn genug, dass man die Füße sieht
    for (let i = 0; i < W / 130; i++) { const q = W + 400, x = ((i * 173 + time * (9 + i % 4 * 4)) % q + q) % q - 200; if (x < l - 180 || x > r + 180) continue; oval(g, x, 6 + (i % 3) * 6 + Math.sin(time * 0.6 + i) * 4, 150, 15 + (i % 3) * 5, 0, "rgba(150,176,214,.085)"); }
  }
  /* Kronleuchter mit Kette. Der helle Kreis am Boden zeigt, wo er einschlägt */
  function kette(g, x, y0, y1) { g.lineWidth = 2.6; for (let y = y0, i = 0; y < y1 - 3; y += 9, i++) { g.strokeStyle = "#0a0d1a"; g.lineWidth = 5; const f = () => { g.beginPath(); if (i % 2) { g.moveTo(x, y); g.lineTo(x, y + 10); } else g.ellipse(x, y + 5, 3.6, 6.4, 0, 0, 7); g.stroke(); }; f(); g.strokeStyle = "#c79a4d"; g.lineWidth = 2.4; f(); } }
  function luster(g, w, time) {
    MAP.luster.forEach((m, n) => {
      const q = w.lu[n]; if (!q) return; const an = q.st === "hang" || q.st === "warn" || q.st === "fall", bebt = q.st === "warn" ? Math.sin(q.t * 2.4) * 3.5 : 0, x = q.x + bebt, y = q.y - 4;
      if (q.st === "hang") oval(g, q.x, 0, m.r + 4, 6, 0, "rgba(255,186,96,.22)"); else if (q.st === "warn" || q.st === "fall") oval(g, q.x, 0, m.r + 8, 8, 0, "rgba(255,70,50,.55)");
      if (an) leuchte(g, x, y - 26, 150 + Math.sin(time * 7) * 5, 0.5);
      if (q.st === "fall" || q.st === "lie") { const s = Math.sin(time * 5) * 5; kette(g, q.x + s * 0.4, m.top, m.top + 74); } else { kette(g, x, m.top, y - 74); if (q.st === "hang" && w.tick % 170 < 26) { const h = (w.tick % 170) / 26; circ(g, x, m.top + 10 + (y - 84 - m.top) * h, 4.6 * Math.sin(h * 3.14), "#fff3cf"); } }
      g.save(); g.translate(x, y); if (q.st === "lie") g.rotate(0.07 * (n % 2 ? -1 : 1));
      g.strokeStyle = "#0a0d1a"; g.lineCap = "round"; const st = () => { g.beginPath(); for (const e of [-56, 0, 56]) { g.moveTo(0, -72); g.quadraticCurveTo(e * 0.75, -60, e, -16); } g.stroke(); }; g.lineWidth = 7; st(); g.strokeStyle = "#8a6331"; g.lineWidth = 3.4; st();
      for (const e of [-50, -26, 26, 50]) { g.fillStyle = "#0a0d1a"; g.beginPath(); g.moveTo(e - 6, -8); g.lineTo(e, 12); g.lineTo(e + 6, -8); g.fill(); } g.fillStyle = "#0a0d1a"; g.beginPath(); g.moveTo(-9, -8); g.lineTo(0, 20); g.lineTo(9, -8); g.fill();
      g.fillStyle = "#0a0d1a"; g.beginPath(); g.roundRect(-m.r - 3, -23, 2 * m.r + 6, 18, 8); g.fill(); g.fillStyle = "#a87b3c"; g.beginPath(); g.roundRect(-m.r, -20, 2 * m.r, 12, 6); g.fill(); g.fillStyle = "#e2b869"; g.beginPath(); g.roundRect(-m.r + 3, -19, 2 * m.r - 6, 4, 2); g.fill();
      circ(g, 0, -13, 9.5, "#0a0d1a"); circ(g, 0, -14, 7.6, "#d9d4bd"); circ(g, -2.8, -14, 2, "#0a0d1a"); circ(g, 2.8, -14, 2, "#0a0d1a");
      for (const e of [-56, -37, -18, 18, 37, 56]) { g.fillStyle = "#0a0d1a"; g.fillRect(e - 5, -40, 10, 20); g.fillStyle = "#eadfbd"; g.fillRect(e - 3.2, -38, 6.4, 18); if (an) flamme(g, e, -38, 1.05, time + e); }
      g.restore();
    });
  }
  const THEME = { sch: [backSch, deckSch], kol: [backKol, deckKol], all: [backAll, deckAll], bad: [backBad, deckBad], bau: [backBau, deckBau], rennen: [backRennen, deckRennen] };
  // Mauer hinter dem Kartenrand
  function sides(g, v) {
    const c = { bad: ["#075562", "#0a6876"], bau: ["#1b1650", "#2c2267"], rennen: ["#14304a", "#1c4460"], all: ["#1c2748", "#2b3a66"], kol: ["#5a3052", "#7b4060"], sch: ["#0a0d1a", "#141a2d"] }[MAP.id], l = v.x - v.w / 2, r = v.x + v.w / 2;
    for (const [x0, x1, e] of [[l - 2, 0, -9], [MAP.w, r + 2, 0]]) if (x1 > x0) { g.fillStyle = c[1]; g.fillRect(x0, v.y - 5, x1 - x0, v.h + 10); g.fillStyle = c[0]; g.fillRect(e ? -9 : MAP.w, v.y - 5, 9, v.h + 10); }
  }
  const back = (g, v, time, tk) => { TK = tk; THEME[MAP.id][0](g, v, time); };
  const deck = (g, v, time) => THEME[MAP.id][1](g, v, time);
  function drawLayer(g, L, v) {
    const x0 = clamp(v.x - v.w / 2, 0, W), x1 = clamp(v.x + v.w / 2, 0, W), y0 = clamp(v.y, TOP, 60), y1 = clamp(v.y + v.h, TOP, 60);
    if (x1 - x0 > 1 && y1 - y0 > 1) g.drawImage(L.c, x0 * DS, (y0 - TOP) * DS, (x1 - x0) * DS, (y1 - y0) * DS, x0, y0, x1 - x0, y1 - y0);
  }
  /* Alte Farbe trocknet nach und wird dunkler, damit die Figuren immer gut zu sehen sind */
  function dry(v, viele) {       // v = wessen Farbe gerade frisch ist; zu viert ist alles gemischt und verblasst mit der Zeit
    const [tint, k] = viele ? ["#2b2152", 0.4] : v ? ["#e0521c", 0.55] : ["#5e0f52", 0.46];
    if (viele) for (const o of [oldWall, oldFloor]) { o.g.globalCompositeOperation = "destination-out"; o.g.globalAlpha = 0.05; o.g.fillRect(0, TOP, W, 60 - TOP); o.g.globalAlpha = 1; o.g.globalCompositeOperation = "source-over"; }
    for (const [l, old, a] of [[wall, oldWall, k], [floor, oldFloor, k * 0.6]]) {
      l.g.globalCompositeOperation = "source-atop"; l.g.globalAlpha = a; l.g.fillStyle = tint; l.g.fillRect(0, TOP, W, 60 - TOP); l.g.globalAlpha = 1; l.g.globalCompositeOperation = "source-over";
      old.g.drawImage(l.c, 0, TOP, W, 60 - TOP);
    }
    wipe([wall, floor]);
  }
  const reset = (map, extra = true) => { MAP = SIM.MAPS[map]; leicht = !!MAP.g && extra; TOP = Math.min(-430, (MAP.top || 0) - 90); bits = []; doors.fill(0); worm = null; springs = MAP.plats.map(() => ({ a: 0, v: 0 })); sizeLayers(); };
  // Raum verlassen: große Bilder freigeben (reset() legt sie neu an)
  const frei = () => { for (const l of [wall, floor, oldWall, oldFloor]) l.c.width = l.c.height = 0; halle = null; halleW = 0; bits = []; };
  return { frei, blitz, luster, cheer, get leicht() { return leicht; }, drift, sides, feed, wormFront, doorTick, back, deck, front, drawBits, tick, burst, line, ball, eyes, sparks, dust, water, star, crater, impact, puff, capFly, ring, wallSplat, floorSplat, floor, reset, dry, boing };
})();
