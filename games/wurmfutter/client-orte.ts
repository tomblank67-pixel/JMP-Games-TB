// @ts-nocheck – Zeichen-Code (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { SIM } from "./logic";

/*
 * Weltraum und Hexenwald. Die ruhigen Hintergründe werden einmal vorgezeichnet und dann nur noch
 * verschoben (Handy-Akku!). K = Zugriff auf die Bühne: K.MAP, K.W, K.TK, K.wand(g, v), K.boden(g, v).
 */
const { circ, oval, clamp } = FIGUR;
export const z = (a) => { const q = Math.sin(a * 127.1 + 311.7) * 43758.5453; return q - Math.floor(q); };      // fester Zufall
export const blatt = (w, h, s) => { const c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s); const g = c.getContext("2d"); g.scale(s, s); return { c, g, w, h, s }; };
export const hauch = (g, x, y, rx, ry, a, c, k = 1) => { g.save(); g.translate(x, y); g.rotate(a); g.scale(1, ry / rx); const q = g.createRadialGradient(0, 0, 0, 0, 0, rx); q.addColorStop(0, `rgba(${c},${k})`); q.addColorStop(0.45, `rgba(${c},${k * 0.42})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore(); };

/* ================= Weltraum ================= */
export function weltraum(K) {
  let kosmos = null; const HULL = -178, T = "#1c2748";
  const station = () => [K.MAP.pits[0][1], K.MAP.pits[1][0]];
  /* Umriss der Station: langer Rumpf, darüber die Türme mit den Dächern */
  function rumpf(g, d = 0) { const [a, b] = station(); g.roundRect(a + 14 - d, HULL - d, b - a - 28 + 2 * d, -HULL + 6 + d, 26); for (const p of K.MAP.plats) if (p.dach) g.roundRect(p.x0 + 12 - d, p.y - d, p.x1 - p.x0 - 24 + 2 * d, 90, 16); }
  const innen = (x, y) => { const [a, b] = station(); return y > HULL + 14 && x > a + 24 && x < b - 24 || K.MAP.plats.some((p) => p.dach && x > p.x0 + 20 && x < p.x1 - 20 && y > p.y + 14 && y < 0); };

  function galaxie(g, x, y, r, a, flach, c1, c2, n) {
    hauch(g, x, y, r * 1.25, r * 1.25 * flach, a, c1, 0.34); g.save(); g.translate(x, y); g.rotate(a); g.scale(1, flach);
    for (let i = 0; i < n; i++) { const q = Math.pow(z(i * 3.1 + x), 0.62), w = q * 7.4 + (i % 2) * Math.PI + (z(i * 7.7 + y) - 0.5) * (0.9 - q * 0.35), R = q * r; g.globalAlpha = (1 - q * 0.75) * (0.35 + 0.65 * z(i)); circ(g, Math.cos(w) * R, Math.sin(w) * R, 0.7 + z(i * 1.7) * 1.7, i % 5 ? `rgb(${i % 3 ? c1 : c2})` : "#ffffff"); }
    g.restore(); g.globalAlpha = 1; hauch(g, x, y, r * 0.36, r * 0.36 * Math.max(0.55, flach), a, "255,244,214", 0.95);
  }
  function schwarzesLoch(g, x, y, r) {
    hauch(g, x, y, r * 5.2, r * 3.4, -0.25, "255,140,70", 0.34); hauch(g, x, y, r * 2.6, r * 2.6, 0, "255,196,120", 0.4);
    g.save(); g.translate(x, y); g.rotate(-0.25);
    const scheibe = (a0, a1) => { for (let i = 0; i < 26; i++) { const q = i / 25; g.globalAlpha = 0.75 * (1 - q) + 0.05; g.strokeStyle = q < 0.25 ? "#fff6dc" : q < 0.55 ? "#ffc56b" : "#ff7a3c"; g.lineWidth = r * 0.085; g.beginPath(); g.ellipse(0, 0, r * (1.45 + q * 1.75), r * (0.24 + q * 0.42), 0, a0, a1); g.stroke(); } g.globalAlpha = 1; };
    scheibe(Math.PI, Math.PI * 2);
    for (const [k, w, c] of [[1.3, 0.3, "rgba(255,150,70,.5)"], [1.16, 0.16, "#ffcf83"], [1.08, 0.07, "#fffbe9"]]) { g.strokeStyle = c; g.lineWidth = r * w; g.beginPath(); g.arc(0, 0, r * k, 0, 7); g.stroke(); }      // gebogenes Licht
    circ(g, 0, 0, r * 1.04, "#04040d"); scheibe(0, Math.PI); g.restore();
  }
  function bauKosmos() {
    kosmos = blatt(1760, 1320, 0.9); const { g, w, h } = kosmos, sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, "#070a26"); sky.addColorStop(0.5, "#17144a"); sky.addColorStop(1, "#33205f"); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    // Gasnebel: viele weiche Flecken entlang zweier Bänder
    for (let i = 0; i < 54; i++) { const q = i / 53, x = q * w, y = 760 - q * 330 + Math.sin(q * 9) * 90 + (z(i) - 0.5) * 210, r = 90 + z(i * 5.3) * 170; hauch(g, x, y, r, r * (0.45 + z(i * 2.9) * 0.4), z(i * 4.1) * 3, ["190,60,190", "80,90,255", "40,170,220", "240,90,130"][Math.floor(z(i * 9.7) * 4)], 0.15 + z(i * 6.1) * 0.13); }
    for (let i = 0; i < 20; i++) hauch(g, 1180 + (z(i * 3) - 0.5) * 520, 1000 + (z(i * 5) - 0.5) * 260, 80 + z(i) * 120, 60 + z(i * 7) * 60, z(i) * 3, i % 2 ? "60,200,200" : "150,70,230", 0.17);
    for (let i = 0; i < 18; i++) hauch(g, 300 + (z(i * 11) - 0.5) * 460, 980 + (z(i * 13) - 0.5) * 300, 80 + z(i * 2) * 110, 60 + z(i * 3) * 50, z(i) * 3, i % 3 ? "230,80,150" : "255,160,90", 0.13);
    g.globalCompositeOperation = "source-over";
    for (let i = 0; i < 16; i++) { const q = i / 15; hauch(g, 120 + q * 1500, 740 - q * 300 + (z(i * 21) - 0.5) * 120, 70 + z(i * 23) * 90, 24 + z(i * 29) * 26, -0.25, "8,8,36", 0.5); }      // dunkle Staubbänder
    for (let i = 0; i < 620; i++) { g.globalAlpha = 0.3 + 0.7 * z(i * 1.3); circ(g, z(i * 3.7) * w, z(i * 5.9) * h, 0.6 + Math.pow(z(i * 7.1), 5) * 2.4, i % 11 ? "#dfe6ff" : i % 2 ? "#ffd9a0" : "#a9e4ff"); } g.globalAlpha = 1;
    galaxie(g, 470, 420, 165, -0.45, 0.46, "150,170,255", "255,150,220", 900); galaxie(g, 830, 210, 78, 0.6, 0.3, "255,190,140", "255,240,200", 340); galaxie(g, 1490, 860, 105, 0.3, 0.62, "120,230,230", "190,160,255", 460); galaxie(g, 640, 1010, 62, -0.9, 0.4, "255,160,190", "255,220,170", 260);
    schwarzesLoch(g, 1150, 520, 58);
  }
  /* Kleiner Planet zum Draufspringen. Oben hell, damit man die Trittfläche erkennt */
  const ART = [["#b9a7e8", "#7d68bd", "#e9dfff", "#5d4a99"], ["#ff9d62", "#d3572f", "#ffd9a6", "#a83c26"], ["#5fd3a4", "#2b8f86", "#c9ffd9", "#1f6d77"], ["#8fd8ff", "#4b8fdb", "#f0fcff", "#346cb6"], ["#f27aa5", "#b23d7d", "#ffd0dd", "#862b66"], ["#f2cf62", "#c0862b", "#fff3bd", "#97631f"], ["#9fe06a", "#4c9b3f", "#e9ffbf", "#33762f"]];
  function planet(g, p, n, time) {
    const x = (p.x0 + p.x1) / 2, r = p.r, y = p.y + r, [c, s, h, d] = ART[n % ART.length], ring = n % 7 === 1 || n % 7 === 3;
    hauch(g, x, y, r * 1.55, r * 1.55, 0, "190,215,255", 0.2);
    const reif = (a0, a1) => { g.save(); g.translate(x, y + r * 0.2); g.rotate(-0.24); for (const [k, q, f] of [[1.62, 9, T], [1.62, 5.5, h], [1.4, 4, s]]) { g.strokeStyle = f; g.lineWidth = q; g.beginPath(); g.ellipse(0, 0, r * k, r * k * 0.26, 0, a0, a1); g.stroke(); } g.restore(); };
    if (ring) reif(Math.PI, Math.PI * 2);
    circ(g, x, y, r + 3.5, T); circ(g, x, y, r, c); g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    if (n % 7 === 1 || n % 7 === 5) for (const [q, k] of [[-0.42, 0.13], [0.02, 0.2], [0.5, 0.15]]) { g.fillStyle = q ? s : h; g.beginPath(); g.ellipse(x, y + q * r, r * 1.2, r * k, -0.1, 0, 7); g.fill(); }
    else if (n % 7 === 2 || n % 7 === 6) { g.fillStyle = s; for (const [a, b, w, q] of [[-0.45, -0.3, 0.42, 0.24], [0.42, 0.05, 0.36, 0.3], [-0.2, 0.5, 0.5, 0.2]]) { g.beginPath(); g.ellipse(x + a * r, y + b * r, w * r, q * r, a, 0, 7); g.fill(); } }
    else for (const [a, b, q] of [[-0.42, -0.32, 0.2], [0.36, -0.12, 0.26], [-0.12, 0.34, 0.17], [0.5, 0.44, 0.13], [-0.6, 0.24, 0.12], [0.06, -0.55, 0.1]]) { circ(g, x + a * r, y + b * r, q * r, d); circ(g, x + a * r + q * r * 0.12, y + b * r + q * r * 0.16, q * r * 0.84, s); }
    oval(g, x + r * 0.5, y + r * 0.62, r * 1.1, r * 0.95, -0.4, "rgba(24,14,66,.34)");
    g.strokeStyle = h; g.lineWidth = 9; g.beginPath(); g.arc(x, y, r - 2, -Math.PI / 2 - 0.86, -Math.PI / 2 + 0.86); g.stroke(); g.strokeStyle = "#ffffff"; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r - 1, -Math.PI / 2 - 0.7, -Math.PI / 2 + 0.7); g.stroke();
    g.restore(); if (ring) reif(0, Math.PI);
    if (n % 7 === 0) { g.strokeStyle = "#dfe6ff"; g.lineWidth = 3; g.beginPath(); g.moveTo(x + r * 0.62, y - r * 0.8); g.lineTo(x + r * 0.62, y - r * 0.8 - 26); g.stroke(); const f = Math.sin(time * 2) * 2; g.fillStyle = "#ff5a7a"; g.beginPath(); g.moveTo(x + r * 0.62, y - r * 0.8 - 27); g.lineTo(x + r * 0.62 + 18, y - r * 0.8 - 21 + f); g.lineTo(x + r * 0.62, y - r * 0.8 - 14); g.fill(); }
  }
  function back(g, v, time) {
    if (!kosmos) bauKosmos(); const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, mid = W / 2, [a, b] = station();
    // Hintergrund bewegt sich kaum mit und passt sich an, wenn die Kamera weit weg ist
    const f = Math.max(1, (v.w + 60) / 1300, (v.h + 60) / 1040), kw = kosmos.w * f, kh = kosmos.h * f, cx = v.x - clamp((v.x - mid) * 0.13, v.w / 2 - kw / 2, kw / 2 - v.w / 2), cy = v.y + v.h / 2 - clamp((v.y + v.h / 2 + 290) * 0.13, v.h / 2 - kh / 2, kh / 2 - v.h / 2);
    g.drawImage(kosmos.c, cx - kw / 2, cy - kh / 2, kw, kh);
    for (let i = 0; i < 26; i++) { const x = cx + (z(i * 3.3) - 0.5) * 1200, y = cy + (z(i * 8.1) - 0.5) * 1000, q = 0.5 + 0.5 * Math.sin(time * (0.8 + z(i)) + i); if (q < 0.25) continue; g.globalAlpha = q; circ(g, x, y, 1.3 + z(i * 2) * 1.2, "#fff"); } g.globalAlpha = 1;
    // Station: Rückwand mit Paneelen, Bullaugen, Streifen
    if (b > l && a < r) {
      g.fillStyle = T; g.beginPath(); rumpf(g, 5); g.fill(); g.fillStyle = "#43568a"; g.beginPath(); rumpf(g); g.fill();
      g.save(); g.beginPath(); rumpf(g); g.clip();
      for (const p of K.MAP.plats) if (p.dach) { g.fillStyle = "#4b5f96"; g.fillRect(p.x0 + 12, p.y, p.x1 - p.x0 - 24, HULL - p.y + 4); for (let x = p.x0 + 44; x < p.x1 - 50; x += 62) { g.fillStyle = T; g.beginPath(); g.roundRect(x, p.y + 20, 44, 20, 8); g.fill(); g.fillStyle = (x * 7 | 0) % 3 ? "#ffe9a8" : "#6fe9ff"; g.beginPath(); g.roundRect(x + 3, p.y + 23, 38, 14, 6); g.fill(); } }
      g.fillStyle = "#53689f"; g.fillRect(a, HULL + 6, b - a, 20);
      g.strokeStyle = "rgba(24,34,68,.5)"; g.lineWidth = 2; g.beginPath(); for (let x = a + 74; x < b - 30; x += 94) { g.moveTo(x, HULL + 32); g.lineTo(x, 0); } g.moveTo(a, -46); g.lineTo(b, -46); g.stroke(); g.fillStyle = "#ff8a4d"; g.fillRect(a, -42, b - a, 8);
      const n0 = Math.floor((b - a - 90) / 188), s0 = (b + a - n0 * 188) / 2;
      for (let k = 0; k <= n0; k++) { const x = s0 + k * 188; if (x < l - 50 || x > r + 50) continue; circ(g, x, -104, 34, T); circ(g, x, -104, 30, "#c9d8f5"); circ(g, x, -104, 23, "#141a45"); for (let q = 0; q < 4; q++) circ(g, x - 13 + (q * 17 + k * 5) % 27, -114 + (q * 11 + k * 3) % 24, 1.3, "#fff"); g.fillStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(x - 17, -92); g.lineTo(x + 1, -126); g.lineTo(x + 10, -123); g.lineTo(x - 8, -86); g.fill(); }
      for (let x = a + 90; x < b - 40; x += 188) { const on = Math.sin(time * 2.4 + x) > 0; circ(g, x, HULL + 16, 5, T); circ(g, x, HULL + 16, 3.2, on ? "#7dffb0" : "#3f8f74"); }
      g.restore();
      const m = (a + b) / 2 + (K.W > 2400 ? 0 : 100); if (m > l - 90 && m < r + 90) { g.save(); g.translate(m, -78); g.rotate(-0.03); g.fillStyle = T; g.beginPath(); g.roundRect(-52, -22, 108, 46, 7); g.fill(); g.fillStyle = "#fff3d6"; g.beginPath(); g.roundRect(-54, -25, 108, 46, 7); g.fill(); g.fillStyle = T; g.textAlign = "center"; g.font = "15px 'Wurm Lilita', Impact, sans-serif"; g.fillText("Bitte nicht", 0, -6); g.fillStyle = "#e0456a"; g.fillText("abdriften!", 0, 12); g.restore(); }
    }
    // Aussichtsplattform: Glaskuppel und Funkschüssel
    for (const p of K.MAP.plats) if (p.y < -440 && !p.r) {
      const x = (p.x0 + p.x1) / 2, w = p.x1 - p.x0; if (p.x1 < l || p.x0 > r) continue;
      g.fillStyle = "rgba(143,216,255,.16)"; g.beginPath(); g.ellipse(x, p.y, w * 0.3, 112, 0, Math.PI, 0); g.fill(); g.strokeStyle = "rgba(200,226,255,.55)"; g.lineWidth = 4; g.stroke(); g.lineWidth = 2; g.beginPath(); for (const q of [-0.5, 0, 0.5]) { g.moveTo(x + q * w * 0.18, p.y - 110 + Math.abs(q) * 14); g.quadraticCurveTo(x + q * w * 0.46, p.y - 70, x + q * w * 0.5, p.y); } g.moveTo(x - w * 0.25, p.y - 62); g.lineTo(x + w * 0.25, p.y - 62); g.stroke();
      const s = p.x1 - 38; g.strokeStyle = "#8fa5d6"; g.lineWidth = 5; g.beginPath(); g.moveTo(s, p.y); g.lineTo(s, p.y - 34); g.stroke(); g.save(); g.translate(s, p.y - 44); g.rotate(0.6 + Math.sin(time * 0.3) * 0.2); g.fillStyle = "#c3d2f2"; g.beginPath(); g.ellipse(0, 0, 26, 11, 0, 0, Math.PI); g.fill(); g.strokeStyle = "#8fa5d6"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, 6); g.lineTo(0, -15); g.stroke(); circ(g, 0, -16, 4, Math.sin(time * 3) > 0 ? "#ff5a7a" : "#8b3554"); g.restore();
      const e = p.x0 + 34; g.fillStyle = "#5a6fa8"; g.fillRect(e - 2, p.y - 58, 4, 58); circ(g, e, p.y - 60, 5, Math.sin(time * 3 + 1) > 0 ? "#7dffb0" : "#3f8f74");
    }
    g.save(); g.beginPath(); rumpf(g); g.clip(); K.wand(g, v); g.restore();      // Farbe klebt nur an der Station
  }
  function platte(g, p, time, rot) {
    const w = p.x1 - p.x0, m = (p.x0 + p.x1) / 2;
    if (!p.dach) { g.globalAlpha = 0.3 + 0.1 * Math.sin(time * 5 + p.x0); oval(g, m, p.y + 26, w * 0.36, 15, 0, "#6fe9ff"); g.globalAlpha = 1; g.fillStyle = T; g.beginPath(); g.moveTo(p.x0 + 14, p.y + 8); g.lineTo(p.x1 - 14, p.y + 8); g.lineTo(p.x1 - 34, p.y + 23); g.lineTo(p.x0 + 34, p.y + 23); g.fill(); g.fillStyle = "#6fe9ff"; g.fillRect(m - w * 0.2, p.y + 19, w * 0.4, 3.4); }
    g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 6, p.y - 4, w + 12, 17, 8); g.fill(); g.fillStyle = rot ? "#ff8a4d" : "#8fa5d6"; g.beginPath(); g.roundRect(p.x0 - 4, p.y - 2, w + 8, 13, 6); g.fill(); g.fillStyle = rot ? "#ffc09a" : "#eaf1ff"; g.beginPath(); g.roundRect(p.x0 - 4, p.y - 3, w + 8, 7, 4); g.fill();
  }
  function deck(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, [a, b] = station(), w = b - a;
    let n = 0; for (const p of K.MAP.plats) if (p.r) { const i = n++; if (p.x1 + p.r > l && p.x0 - p.r < r) planet(g, p, i >> 1 ^ (i & 1 ? 3 : 0), time); }
    if (b > l && a < r) {
      for (let k = 0, c = Math.round(w / 260); k < c; k++) { const x = a + (k + 0.5) * w / c, f = 26 + Math.sin(time * 22 + x) * 5; g.fillStyle = "rgba(111,233,255,.35)"; g.beginPath(); g.moveTo(x - 17, 98); g.quadraticCurveTo(x, 114 + f * 1.8, x + 17, 98); g.fill(); g.fillStyle = "#e8fdff"; g.beginPath(); g.moveTo(x - 9, 98); g.quadraticCurveTo(x, 104 + f, x + 9, 98); g.fill(); g.fillStyle = T; g.beginPath(); g.moveTo(x - 15, 66); g.lineTo(x + 15, 66); g.lineTo(x + 23, 100); g.lineTo(x - 23, 100); g.fill(); }
      g.fillStyle = T; g.beginPath(); g.roundRect(a - 4, -4, w + 8, 86, [6, 6, 40, 40]); g.fill(); g.fillStyle = "#5a6fa8"; g.beginPath(); g.roundRect(a, 0, w, 77, [2, 2, 36, 36]); g.fill(); g.fillStyle = "#475a8f"; g.beginPath(); g.roundRect(a, 40, w, 37, [0, 0, 36, 36]); g.fill();
      g.fillStyle = "#2c3a68"; for (let x = a + 48; x < b - 60; x += 74) { g.beginPath(); g.roundRect(x, 27, 40, 11, 5); g.fill(); } g.fillStyle = "#ffe9a8"; for (let x = a + 58, k = 0; x < b - 60; x += 74, k++) if (k % 3 === 0) g.fillRect(x, 30, 20, 5);
      g.fillStyle = "#c3d2f2"; g.fillRect(a, -5, w, 18); g.fillStyle = "#f1f6ff"; g.fillRect(a, -5, w, 5); g.fillStyle = "#7f94c8"; g.fillRect(a, 13, w, 4);
      for (const [x, d] of [[a, 1], [b, -1]]) for (let q = 0; q < 5; q++) { g.fillStyle = q % 2 ? T : "#ffc93d"; g.fillRect(d > 0 ? x + q * 9 : x - q * 9 - 9, -5, 9, 18); }
    }
    for (const p of K.MAP.plats) if (!p.mv && !p.r && p.x1 > l - 20 && p.x0 < r + 20) platte(g, p, time, false);
    for (const p of K.MAP.solids) { const q = p.x1 - p.x0; g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 3, p.y - 3, q + 6, -p.y + 3, 8); g.fill(); g.fillStyle = "#e9a23b"; g.beginPath(); g.roundRect(p.x0, p.y, q, -p.y, 6); g.fill(); g.fillStyle = "#ffcf6b"; g.beginPath(); g.roundRect(p.x0 + 3, p.y + 2, q - 6, 10, 4); g.fill(); g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 + 12, p.y + 19, q - 24, 24, 4); g.fill(); g.fillStyle = "#7dffb0"; for (let k = 0; k < 3; k++) g.fillRect(p.x0 + 17, p.y + 24 + k * 6, (q - 34) * (0.45 + 0.5 * Math.abs(Math.sin(time * 1.3 + k * 2))), 2.6); }
    K.boden(g, v);
    for (const q of K.MAP.plats) if (q.mv) { const p = SIM.platAt(q, K.TK); platte(g, p, time, true); const m = (p.x0 + p.x1) / 2; circ(g, m, p.y + 4, 4.4, T); circ(g, m, p.y + 4, 2.8, Math.sin(time * 6) > 0 ? "#ff5a5a" : "#7c2f3e"); }
  }
  return { back, deck, innen, frei() { if (kosmos) kosmos.c.width = 0; kosmos = null; } };
}

/* ================= Hexenwald ================= */
const LICHT = ["96,255,214", "214,120,255", "150,255,120", "110,200,255"], KAPPE = ["#5ff0cf", "#cf7dff", "#a6f26a", "#7cc8ff"], DUNKEL = ["#1f8f8a", "#7a35b8", "#4c9a37", "#3a72c4"];
/* Kleiner leuchtender Pilz, x/y = Fuß. Auch für das Steuerfeld. */
export function leuchtpilz(g, x, y, k, art, glanz = 0.5) {
  if (glanz) hauch(g, x, y - 13 * k, 34 * k, 30 * k, 0, LICHT[art], glanz);
  g.fillStyle = "#d9f5e6"; g.beginPath(); g.moveTo(x - 2.6 * k, y); g.quadraticCurveTo(x - 1.4 * k, y - 8 * k, x - 2 * k, y - 13 * k); g.lineTo(x + 2 * k, y - 13 * k); g.quadraticCurveTo(x + 1.6 * k, y - 8 * k, x + 3 * k, y); g.fill();
  g.fillStyle = DUNKEL[art]; g.beginPath(); g.ellipse(x, y - 12 * k, 9.5 * k, 3.4 * k, 0, 0, 7); g.fill(); g.fillStyle = KAPPE[art]; g.beginPath(); g.moveTo(x - 9.5 * k, y - 12 * k); g.quadraticCurveTo(x - 8 * k, y - 23 * k, x, y - 23.5 * k); g.quadraticCurveTo(x + 8 * k, y - 23 * k, x + 9.5 * k, y - 12 * k); g.quadraticCurveTo(x, y - 9.5 * k, x - 9.5 * k, y - 12 * k); g.fill();
  circ(g, x - 3.4 * k, y - 17 * k, 1.5 * k, "#fff"); circ(g, x + 2.6 * k, y - 19 * k, 1.2 * k, "#fff"); circ(g, x + 5 * k, y - 14.6 * k, 1 * k, "#fff");
}
/* Wurzel: geschwungen, läuft spitz zu */
export function wurzel(g, x, y, len, a, dick, c, n) { let px = x, py = y; g.strokeStyle = c; g.lineCap = "round"; for (let i = 0; i < 9; i++) { const q = i / 9, w = a + Math.sin(q * 5 + n) * 0.55, nx = px + Math.cos(w) * len / 9, ny = py + Math.sin(w) * len / 9; g.lineWidth = dick * (1 - q) + 1; g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); if (i === 4 && dick > 5) wurzel(g, nx, ny, len * 0.45, a + (n % 2 ? 0.7 : -0.7), dick * 0.45, c, n + 1); px = nx; py = ny; } }

export function hexenwald(K) {
  let dunst = null;                                      // weiche Nebelschwade, einmal gezeichnet
  const schwade = (g, x, y, rx, ry, a) => { if (!dunst) { dunst = blatt(256, 64, 1); hauch(dunst.g, 128, 32, 126, 31, 0, "150,230,220", 1); } g.globalAlpha = a; g.drawImage(dunst.c, x - rx, y - ry, rx * 2, ry * 2); g.globalAlpha = 1; };
  let fern = null, mitte = null, nah = null, augen = [], pilze = [];
  /* Krummer, kahler Baum: Stamm und Äste als Linien, die dünner werden */
  function ast(g, x, y, a, len, dick, tief, n) {
    let px = x, py = y, w = a; const S = 5; g.lineCap = "round";
    for (let i = 0; i < S; i++) { w += (z(n * 7.3 + i * 3.1) - 0.5) * 0.85; const nx = px + Math.cos(w) * len / S, ny = py + Math.sin(w) * len / S; g.lineWidth = Math.max(1, dick * (1 - i / S * 0.55)); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny; if (tief && i > 1) ast(g, px, py, w + (i % 2 ? 0.95 : -0.95) + (z(n + i) - 0.5) * 0.5, len * 0.52, dick * 0.45, tief - 1, n * 1.7 + i); }
  }
  function baum(g, x, y, h, dick, c, n, tief = 2) {
    g.strokeStyle = g.fillStyle = c; ast(g, x, y - h * 0.32, -Math.PI / 2 + (z(n) - 0.5) * 0.4, h * 0.72, dick * 0.8, tief, n);
    g.beginPath(); g.moveTo(x - dick * 1.35, y + 4); g.quadraticCurveTo(x - dick * 0.5, y - h * 0.08, x - dick * 0.42, y - h * 0.36); g.lineTo(x + dick * 0.42, y - h * 0.36); g.quadraticCurveTo(x + dick * 0.5, y - h * 0.08, x + dick * 1.5, y + 4); g.fill();
  }
  function bauFern() {
    fern = blatt(1700, 1100, 0.8); const { g, w, h } = fern, B = 1000, sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, "#0d0a26"); sky.addColorStop(0.45, "#241a4f"); sky.addColorStop(0.8, "#33527a"); sky.addColorStop(1, "#4d8f93"); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) { g.globalAlpha = 0.25 + 0.6 * z(i); circ(g, z(i * 3.1) * w, z(i * 5.3) * 560, 0.7 + z(i * 7) * 0.9, "#d8dcff"); } g.globalAlpha = 1;
    // riesiger, kränklich grüner Mond
    const mx = 850, my = 560; hauch(g, mx, my, 420, 420, 0, "170,255,200", 0.4); circ(g, mx, my, 128, "#dff7c6"); for (const [x, y, q] of [[-46, -34, 24], [38, 20, 32], [-22, 56, 17], [66, -52, 13], [-82, 22, 11]]) circ(g, mx + x, my + y, q, "#c2e2ab");
    for (let i = 0; i < 9; i++) { const x = z(i * 13) * w, y = 330 + z(i * 17) * 330; g.fillStyle = "rgba(24,18,58,.5)"; g.beginPath(); g.ellipse(x, y, 170, 11, 0, 0, 7); g.ellipse(x + 60, y - 9, 100, 10, 0, 0, 7); g.fill(); }
    // ferne Wipfel im Dunst
    for (const [n, c, y, e] of [[26, "#35507a", 0, 330], [22, "#293a66", 30, 430]]) { for (let i = 0; i < n; i++) baum(g, (i + z(i * 3 + n) * 0.8) / n * w, B + y, e + z(i * 5 + n) * 170, 13 + z(i) * 9, c, i * 2.3 + n, 2); hauch(g, w / 2, B + y - 30, w * 0.75, 150, 0, "110,190,190", 0.5); }
  }
  /* Schiefes Hexenhaus auf Stelzen, Fenster leuchten warm */
  function haus(g, x, y, k) {
    g.save(); g.translate(x, y); g.scale(k, k); const D = "#120d2b", M = "#241a47";
    g.strokeStyle = D; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); for (const [a, b] of [[-46, -62], [-14, -6], [24, 34], [50, 70]]) { g.moveTo(a, -92); g.quadraticCurveTo(a + 8, -44, b, 2); } g.stroke();
    g.fillStyle = M; g.beginPath(); g.moveTo(-60, -90); g.lineTo(-52, -176); g.lineTo(56, -184); g.lineTo(64, -92); g.fill(); g.fillStyle = D; g.beginPath(); g.moveTo(-86, -166); g.quadraticCurveTo(-30, -196, -14, -292); g.quadraticCurveTo(-4, -318, 22, -322); g.quadraticCurveTo(8, -300, 18, -270); g.quadraticCurveTo(38, -202, 88, -178); g.quadraticCurveTo(0, -158, -86, -166); g.fill();
    g.fillRect(44, -262, 15, 60); hauch(g, -24, -132, 74, 66, 0, "255,170,70", 0.6); hauch(g, 28, -136, 60, 54, 0, "255,170,70", 0.5); g.fillStyle = "#ffc668"; g.beginPath(); g.roundRect(-38, -152, 28, 36, [14, 14, 2, 2]); g.fill(); g.beginPath(); g.arc(28, -138, 13, 0, 7); g.fill(); g.strokeStyle = M; g.lineWidth = 3; g.beginPath(); g.moveTo(-24, -152); g.lineTo(-24, -116); g.moveTo(-38, -134); g.lineTo(-10, -134); g.moveTo(28, -151); g.lineTo(28, -125); g.moveTo(15, -138); g.lineTo(41, -138); g.stroke(); g.restore();
  }
  function bauMitte() {
    const W = K.W; mitte = blatt(W * 0.62 + 1300, 760, 0.85); const { g, w } = mitte, B = 720; pilze = [];
    const n = Math.round(w / 118); for (let i = 0; i < n; i++) { if (Math.abs((i + 0.5) / n - 0.36) < 0.05) continue; baum(g, (i + 0.25 + z(i * 9.1) * 0.5) / n * w, B + 12, 430 + z(i * 4.7) * 210, 20 + z(i * 6.3) * 17, i % 2 ? "#1d1740" : "#221c4b", i * 3.7 + 1, 2); }
    haus(g, w * 0.36, B + 6, 0.95); haus(g, w * 0.8, B - 8, 0.6);
    for (let i = 0; i < w / 90; i++) { const x = (i + z(i * 7)) * 90, q = i % 3; g.fillStyle = "#1a1539"; g.beginPath(); g.ellipse(x, B + 6, 74, 26 + z(i) * 30, 0, Math.PI, 0); g.fill(); if (q) leuchtpilz(g, x + 20, B - 16 - z(i) * 14, 0.6 + z(i * 3) * 0.6, i % 4, 0.5); }
    hauch(g, w / 2, B + 6, w * 0.7, 120, 0, "110,200,190", 0.34);
  }
  /* Alles direkt hinter den Figuren: dicke Stämme, die die Äste tragen */
  function bauNah() {
    const W = K.W, S = W > 2000 ? 1.25 : 1.6; nah = blatt(W + 120, 780, S); const { g } = nah; g.translate(60, 760); augen = [];
    const P = K.MAP.plats.filter((p) => !p.zauber && Math.abs((p.x0 + p.x1) / 2 - W / 2) > 10), xs = [];
    for (const p of P.slice().sort((a, b) => a.y - b.y)) { const m = (p.x0 + p.x1) / 2, x = clamp(m, 40, W - 40); if (!xs.some((q) => Math.abs(q[0] - x) < 105 && q[0] > p.x0 - 16 && q[0] < p.x1 + 16)) xs.push([x, p.y]); }
    xs.forEach(([x, y], i) => {
      const d = 30 + z(i * 3 + 2) * 12, h = -y + 250, s = x < W / 2 ? 1 : -1; g.save(); g.translate(x, 0); g.scale(s, 1);
      for (const [q, c] of [[4, "#0c0920"], [0, "#2c2450"]]) { g.strokeStyle = g.fillStyle = c; ast(g, 0, y - 40, -1.75, 260, d * 0.95 + q, 2, i + 5); ast(g, 6, y - 20, -1.1, 190, d * 0.6 + q, 1, i + 9); g.beginPath(); g.moveTo(-d * 2.1 - q, 6); g.quadraticCurveTo(-d * 0.8 - q, -26, -d * 0.62 - q, y * 0.5); g.quadraticCurveTo(-d * 0.8 - q, y - 10, -d * 0.42 - q, y - 60); g.lineTo(d * 0.42 + q, y - 60); g.quadraticCurveTo(d * 0.44 + q, y + 10, d * 0.7 + q, y * 0.45); g.quadraticCurveTo(d * 0.8 + q, -30, d * 2.4 + q, 6); g.fill(); }
      g.strokeStyle = "#3f356c"; g.lineWidth = 4; g.beginPath(); g.moveTo(-d * 0.4, -8); g.quadraticCurveTo(-d * 0.35, y * 0.5, -d * 0.3, y - 40); g.stroke(); g.strokeStyle = "#1c1638"; g.lineWidth = 2.6; for (let k = 0; k < 6; k++) { const q = -30 - k * (h / 8); g.beginPath(); g.moveTo(-d * 0.1 + k % 2 * 8, q); g.quadraticCurveTo(d * 0.15 + k % 2 * 8, q - 16, k % 2 * 8, q - 34); g.stroke(); }
      if (i % 3 === 1) { const e = Math.max(y * 0.42, -150); g.fillStyle = "#0a0719"; for (const [a, w, r] of [[-11, 8, 0.5], [11, 8, -0.5]]) { g.beginPath(); g.ellipse(a, e, w, 6.5, r, 0, 7); g.fill(); } g.beginPath(); g.moveTo(-15, e + 24); g.quadraticCurveTo(0, e + 14, 16, e + 23); g.quadraticCurveTo(8, e + 44, 0, e + 38); g.quadraticCurveTo(-9, e + 46, -15, e + 24); g.fill(); augen.push([x - 11 * s, e], [x + 11 * s, e]); }      // Gesicht im Stamm
      for (let k = 0; k < 3; k++) { const q = y * (0.22 + k * 0.2) - 8, e = k % 2 ? 1 : -1; g.fillStyle = DUNKEL[(i + k) % 4]; hauch(g, e * d * 0.68, q, 26, 22, 0, LICHT[(i + k) % 4], 0.4); g.beginPath(); g.ellipse(e * d * 0.72, q, 13, 5, 0, 0, 7); g.fill(); g.fillStyle = KAPPE[(i + k) % 4]; g.beginPath(); g.ellipse(e * d * 0.72, q, 13, 9, 0, Math.PI, 0); g.fill(); }
      g.restore();
    });
    // Farn und Büsche am Boden
    for (let i = 0; i < W / 74; i++) { const x = (i + z(i * 5)) * 74; if (Math.abs(x - W / 2) < 120) continue; g.strokeStyle = i % 2 ? "#23564f" : "#2b4470"; g.lineWidth = 3; g.lineCap = "round"; for (let k = -3; k < 4; k++) { g.beginPath(); g.moveTo(x, 2); g.quadraticCurveTo(x + k * 5, -20 - z(i + k) * 14, x + k * 13, -13 - (3 - Math.abs(k)) * 9); g.stroke(); } if (i % 3 === 0) leuchtpilz(g, x + 24, 1, 0.75 + z(i) * 0.5, i / 3 % 4 | 0, 0.42); }
  }
  function back(g, v, time) {
    if (!fern) { bauFern(); bauMitte(); bauNah(); } const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, o = v.x - W / 2;
    const f = Math.max(1, (v.w + 40) / 1300, (v.h + 40) / 1000), y0 = -960 * f + 24 + (v.y + v.h) * 0.12; g.fillStyle = "#0d0a26"; g.fillRect(l, v.y, v.w, v.h); g.drawImage(fern.c, W / 2 + o * 0.86 - fern.w * f / 2, y0, fern.w * f, fern.h * f);
    { const b = mitte; g.drawImage(b.c, W / 2 + o * 0.42 - b.w / 2, -712, b.w, b.h); }
    // Nebelschwaden zwischen den Bäumen
    for (let i = 0; i < 8; i++) { const q = W + 900, x = ((i * 331 + time * (6 + i % 3 * 4)) % q + q) % q - 450 + o * 0.3, y = -40 - z(i * 3) * 190; if (x < l - 330 || x > r + 330) continue; schwade(g, x, y, 340, 50 + (i % 3) * 16, 0.26); }
    // Augen im Dunkeln blinzeln
    for (let i = 0; i < W / 210; i++) { const x = (i + 0.2 + z(i * 7) * 0.6) * 210 + o * 0.42, y = -64 - z(i * 11) * 190, q = Math.sin(time * 0.7 + i * 2.7); if (x < l - 9 || x > r + 9 || q < 0.1 || q > 0.97) continue; for (const e of [-5, 5]) oval(g, x + e, y, 2.7, 3.4, 0, i % 2 ? "#ffd75e" : "#ff7a5e"); }
    g.drawImage(nah.c, -60, -760, nah.w, nah.h);
    for (const [x, y] of augen) if (x > l - 9 && x < r + 9) { const a = 0.5 + 0.4 * Math.sin(time * 1.3 + (x / 60 | 0)); circ(g, x, y, 6, `rgba(150,255,120,${(a * 0.3).toFixed(2)})`); circ(g, x, y, 2.5, `rgba(200,255,140,${(0.35 + a * 0.6).toFixed(2)})`); }
    K.wand(g, v);
    // Ranken, an denen die mittlere Brücke hängt
    for (const p of K.MAP.plats) if (!p.zauber && Math.abs((p.x0 + p.x1) / 2 - W / 2) < 10) for (const x of [p.x0 + 12, p.x1 - 12]) { g.strokeStyle = "#0c0920"; g.lineWidth = 7; const s = Math.sin(time * 0.7 + x) * 4, top = v.y - 20, q = () => { g.beginPath(); g.moveTo(x, p.y); g.quadraticCurveTo(x + s * 2, (p.y + top) / 2, x + s, top); g.stroke(); }; q(); g.strokeStyle = "#3e7a56"; g.lineWidth = 3.6; q(); g.fillStyle = "#58a56a"; for (let y = p.y - 22, k = 0; y > Math.max(top, p.y - 420); y -= 34, k++) { g.beginPath(); g.ellipse(x + (k % 2 ? 7 : -7), y, 7, 3.4, k % 2 ? -0.5 : 0.5, 0, 7); g.fill(); } }
  }
  /* Ast oder Brücke: dunkle Rinde, oben helles Moos */
  function moosast(g, p, n, bruecke) {
    const w = p.x1 - p.x0; g.fillStyle = "#0c0920"; g.beginPath(); g.moveTo(p.x0 - 9, p.y - 2); g.lineTo(p.x1 + 9, p.y - 2); g.quadraticCurveTo(p.x1 + 6, p.y + 15, p.x1 - w * 0.2, p.y + 18); g.quadraticCurveTo((p.x0 + p.x1) / 2, p.y + 25, p.x0 + w * 0.2, p.y + 18); g.quadraticCurveTo(p.x0 - 6, p.y + 15, p.x0 - 9, p.y - 2); g.fill();
    g.fillStyle = bruecke ? "#6d4f5f" : "#574579"; g.beginPath(); g.moveTo(p.x0 - 5, p.y); g.lineTo(p.x1 + 5, p.y); g.quadraticCurveTo(p.x1, p.y + 12, p.x1 - w * 0.2, p.y + 14.5); g.quadraticCurveTo((p.x0 + p.x1) / 2, p.y + 21, p.x0 + w * 0.2, p.y + 14.5); g.quadraticCurveTo(p.x0, p.y + 12, p.x0 - 5, p.y); g.fill();
    g.fillStyle = "#2a7d5b"; g.beginPath(); g.moveTo(p.x0 - 7, p.y - 3); for (let i = 0, c = Math.round(w / 22); i < c; i++) { const x = p.x0 - 7 + (i + 1) * (w + 14) / c; g.quadraticCurveTo(x - (w + 14) / c / 2, p.y + 11 + z(i * 3 + n) * 9, x, p.y + 5); } g.lineTo(p.x1 + 7, p.y - 3); g.fill();
    g.fillStyle = "#63d189"; g.beginPath(); g.roundRect(p.x0 - 7, p.y - 4, w + 14, 8, 4); g.fill(); g.fillStyle = "#c6ffb4"; g.beginPath(); g.roundRect(p.x0 - 5, p.y - 4, w + 10, 3.4, 2); g.fill();
  }
  function deck(g, v, time) {
    const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h;
    const e = g.createLinearGradient(0, 0, 0, 130); e.addColorStop(0, "#3a2c56"); e.addColorStop(1, "#231a3d"); g.fillStyle = e; g.fillRect(l, 0, v.w, b + 20);
    for (let k = Math.floor(l / 130) - 1; k * 130 < r + 130; k++) { const q = z(k * 3.3); wurzel(g, k * 130 + q * 60, 8, 120 + q * 60, 0.5 + z(k) * 1.9, 8 + q * 5, "#1b1433", k + 40); circ(g, k * 130 + 96, 52 + q * 40, 5 + q * 6, "#4b3b6c"); circ(g, k * 130 + 94, 50 + q * 40, 3 + q * 4, "#5d4b82"); }
    g.fillStyle = "#1f6650"; g.beginPath(); g.moveTo(l, -3); g.lineTo(l, 14); for (let x = Math.floor(l / 26) * 26; x < r + 26; x += 26) g.quadraticCurveTo(x + 13, 18 + z(x) * 15, x + 26, 12); g.lineTo(r, -3); g.fill();
    g.fillStyle = "#48b57c"; g.fillRect(l, -4, v.w, 11); g.fillStyle = "#b9f7a8"; g.fillRect(l, -4, v.w, 4);
    let n = 0; for (const p of K.MAP.plats) if (!p.zauber) { n++; if (p.x1 > l - 20 && p.x0 < r + 20) { const mid = Math.abs((p.x0 + p.x1) / 2 - W / 2) < 10; moosast(g, p, n, mid); if (!mid) { const x = p.x0 < W / 2 ? p.x0 + 6 : p.x1 - 6; leuchtpilz(g, x, p.y - 2, 0.72, n % 4, 0.42 + 0.12 * Math.sin(time * 2 + n)); } } }
    // Baumstümpfe
    for (const p of K.MAP.solids) { const m = (p.x0 + p.x1) / 2, w = p.x1 - p.x0; if (p.x1 < l - 20 || p.x0 > r + 20) continue; g.fillStyle = "#0c0920"; g.beginPath(); g.moveTo(p.x0 - 14, 2); g.quadraticCurveTo(p.x0 - 1, -10, p.x0 - 3, p.y - 2); g.lineTo(p.x1 + 3, p.y - 2); g.quadraticCurveTo(p.x1 + 1, -10, p.x1 + 14, 2); g.fill(); g.fillStyle = "#6a4f74"; g.beginPath(); g.moveTo(p.x0 - 8, 0); g.quadraticCurveTo(p.x0 + 2, -10, p.x0, p.y + 4); g.lineTo(p.x1, p.y + 4); g.quadraticCurveTo(p.x1 - 2, -10, p.x1 + 8, 0); g.fill(); g.strokeStyle = "#48345a"; g.lineWidth = 3; g.beginPath(); for (const q of [0.25, 0.5, 0.78]) { g.moveTo(p.x0 + w * q, p.y + 12); g.quadraticCurveTo(p.x0 + w * q + 4, p.y + 28, p.x0 + w * q - 2, -5); } g.stroke(); g.fillStyle = "#e0b98e"; g.beginPath(); g.roundRect(p.x0 - 2, p.y - 2, w + 4, 10, 5); g.fill(); g.strokeStyle = "#a97b63"; g.lineWidth = 1.8; g.beginPath(); g.ellipse(m, p.y + 3, w * 0.32, 2.6, 0, 0, 7); g.ellipse(m, p.y + 3, w * 0.14, 1.2, 0, 0, 7); g.stroke(); g.fillStyle = "#63d189"; g.beginPath(); g.roundRect(p.x0 - 5, p.y - 3, 17, 13, 6); g.fill(); }
    zauber(g, time); K.boden(g, v);
  }
  /* Der große Pilz. Fünf Punkte leuchten nacheinander auf (alle drei Sekunden einer), dann ist er bereit. */
  function zauber(g, time) {
    const p = K.MAP.plats.find((q) => q.zauber), n = K.pilz, an = n === 0, m = (p.x0 + p.x1) / 2, voll = n < 0 ? 0 : 1 - n / SIM.PILZ.pause, puls = 0.5 + 0.5 * Math.sin(time * 4), y = p.y, D = "#0c0920";
    if (an) { hauch(g, m, y + 16, 190 + puls * 16, 130 + puls * 10, 0, "255,110,240", 0.5); hauch(g, m, y, 96, 70, 0, "255,230,255", 0.3); }
    g.fillStyle = D; g.beginPath(); g.moveTo(m - 33, 3); g.quadraticCurveTo(m - 19, -16, m - 21, y + 26); g.lineTo(m + 21, y + 26); g.quadraticCurveTo(m + 19, -16, m + 33, 3); g.fill(); g.fillStyle = an ? "#fff0fb" : "#c9b7d6"; g.beginPath(); g.moveTo(m - 27, 0); g.quadraticCurveTo(m - 15, -16, m - 17, y + 26); g.lineTo(m + 17, y + 26); g.quadraticCurveTo(m + 15, -16, m + 27, 0); g.fill(); g.fillStyle = "rgba(60,30,90,.3)"; g.beginPath(); g.moveTo(m + 4, 0); g.quadraticCurveTo(m + 6, -16, m + 6, y + 26); g.lineTo(m + 17, y + 26); g.quadraticCurveTo(m + 15, -16, m + 27, 0); g.fill();
    const hut = (d) => { g.beginPath(); g.moveTo(m - 86 - d, y + 33 + d * 0.4); g.quadraticCurveTo(m - 84 - d, SIM.top(p, p.x0) - 2 - d, p.x0, SIM.top(p, p.x0) - 3 - d); for (let x = p.x0; x <= p.x1; x += 12) g.lineTo(x, SIM.top(p, x) - 3 - d); g.quadraticCurveTo(m + 84 + d, SIM.top(p, p.x1) - 2 - d, m + 86 + d, y + 33 + d * 0.4); g.quadraticCurveTo(m, y + 45 + d * 1.6, m - 86 - d, y + 33 + d * 0.4); g.fill(); };
    g.fillStyle = D; hut(3.5); const c = g.createLinearGradient(0, y, 0, y + 40); c.addColorStop(0, an ? "#ff7be6" : "#8d5f9f"); c.addColorStop(1, an ? "#a02bd6" : "#4d3468"); g.fillStyle = c; hut(0);
    g.fillStyle = an ? "#ffd3f7" : "#6d5683"; g.beginPath(); g.ellipse(m, y + 35, 74, 6, 0, 0, 7); g.fill(); g.strokeStyle = an ? "rgba(160,43,214,.5)" : "rgba(40,24,60,.6)"; g.lineWidth = 1.6; g.beginPath(); for (let k = -6; k <= 6; k++) { g.moveTo(m + k * 11, y + 30); g.lineTo(m + k * 8, y + 40); } g.stroke();
    g.strokeStyle = an ? "#fff" : "#c7a3d6"; g.lineWidth = 3.4; g.lineCap = "round"; g.beginPath(); for (let x = p.x0 + 6; x <= p.x1 - 6; x += 12) g.lineTo(x, SIM.top(p, x) - 1); g.stroke();
    [[-58, 19, 9], [-30, 12, 7], [0, 16, 11], [31, 11, 7.5], [59, 20, 9]].forEach(([x, h, q], k) => { const hell = an || voll * 5 >= k + 1 - 0.001; if (hell) hauch(g, m + x, y + h, q * 2.4, q * 2, 0, "150,255,235", 0.7); oval(g, m + x, y + h, q, q * 0.68, x * 0.006, hell ? "#d9fff6" : "#5a4470"); });
    if (an) for (let k = 0; k < 9; k++) { const q = (time * 0.33 + z(k * 3)) % 1, x = m + (z(k * 7) - 0.5) * 150 + Math.sin(time * 1.6 + k) * 9; g.globalAlpha = Math.sin(q * 3.14) * 0.9; circ(g, x, y + 8 - q * 96, 2.2 + z(k) * 2, k % 2 ? "#ffd3f7" : "#b6fff0"); } g.globalAlpha = 1;
  }
  function front(g, v, time) {
    const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2;
    for (let i = 0; i < W / 120; i++) { const q = W + 400, x = ((i * 167 + time * (8 + i % 4 * 4)) % q + q) % q - 200; if (x < l - 180 || x > r + 180) continue; schwade(g, x, 4 + (i % 3) * 6 + Math.sin(time * 0.6 + i) * 4, 170, 30 + (i % 3) * 9, 0.2); }
    for (let i = 0; i < W / 90; i++) { const x = z(i * 3.7) * W + Math.sin(time * 0.6 + i * 1.9) * 46, y = -30 - z(i * 5.1) * 400 + Math.sin(time * 0.9 + i) * 22, q = Math.sin(time * 2.1 + i * 2.3); if (q < 0 || x < l - 9 || x > r + 9) continue; g.globalAlpha = q * 0.3; circ(g, x, y, 6.5, "#d6ff7a"); g.globalAlpha = q; circ(g, x, y, 2, "#f4ffb8"); } g.globalAlpha = 1;
  }
  return { back, deck, front, frei() { for (const b of [fern, mitte, nah]) if (b) b.c.width = 0; fern = mitte = nah = null; } };
}
