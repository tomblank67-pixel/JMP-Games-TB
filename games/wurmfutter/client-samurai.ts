// @ts-nocheck – Zeichen-Code (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { blatt, hauch, z } from "./client-orte";
import { SIM } from "./logic";

/*
 * Samurai-Tempel bei Vollmond. Das Haus ist aufgeschnitten: hinten die Räume, vorn die Papierwände.
 * Wer hinter heilem Papier steht, ist nur als Schatten zu sehen (papier). K = Zugriff auf die Bühne.
 */
const { circ, oval, clamp } = FIGUR;
const T = "#170d20", ROT = "#c23a35", ROT2 = "#8e2430", GOLD = "#e8b75a";
export function samuraitempel(K) {
  let fern = null, haus = null, off = null;
  const tore = () => K.MAP.plats.filter((p) => p.x1 < 300 || p.x0 > K.W - 300);
  const daecher = () => K.MAP.plats.filter((p) => p.y < -200);
  const decken = () => K.MAP.plats.filter((p) => p.y > -200 && !tore().includes(p));
  /* Räume: unter jeder Decke und unter jedem Dach, das über einem Fußboden liegt */
  function raeume() {
    const R = decken().map((p) => ({ x0: p.x0 + 14, x1: p.x1 - 14, o: p.y, u: 0 }));
    for (const d of daecher()) for (const f of [...decken(), ...daecher()]) if (f.y > d.y + 60 && f.y < d.y + 150) { const x0 = Math.max(d.x0 + 26, f.x0 + 14), x1 = Math.min(d.x1 - 26, f.x1 - 14); if (x1 - x0 > 80) R.push({ x0, x1, o: d.y, u: f.y }); }
    return R;
  }
  const innen = (x, y) => raeume().some((r) => x > r.x0 + 8 && x < r.x1 - 8 && y > r.o + 14 && y < r.u - 6);

  function bluetenbaum(g, x, y, s, n, dunkel = 0) {
    g.lineCap = "round"; const st = dunkel ? "#2c1c3a" : "#3d2233"; for (const [c, d] of dunkel ? [[st, 0]] : [[T, 5], [st, 0]]) { g.strokeStyle = c; for (const [w, a] of [[20, [0, 4, -14, -64, 6, -128]], [12, [4, -110, 34, -150, 78, -176]], [11, [0, -92, -40, -128, -74, -150]], [9, [6, -128, -4, -170, -26, -204]]]) { g.lineWidth = w * s + d; g.beginPath(); g.moveTo(x + a[0] * s, y + a[1] * s); g.quadraticCurveTo(x + a[2] * s, y + a[3] * s, x + a[4] * s, y + a[5] * s); g.stroke(); } }
    const C = dunkel ? ["#4b2a55", "#5d3463", "#6f3f70"] : ["#a84878", "#d96f9c", "#f3a3bd", "#ffd0da"]; C.forEach((c, k) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 24; i++) { const a = z(i * 3 + n) * 6.28, q = Math.sqrt(z(i * 7 + n)), m = [[70, -186], [-70, -164], [-14, -214], [22, -196]][i % 4], X = x + (m[0] + Math.cos(a) * q * 50) * s - k * 3 * s, Y = y + (m[1] + Math.sin(a) * q * 30) * s - k * 7 * s, r = (24 - k * 5.4) * (0.7 + z(i + n) * 0.6) * s; g.moveTo(X + r, Y); g.arc(X, Y, r, 0, 7); } g.fill(); });
  }
  function pagode(g, x, y, s, c) { g.fillStyle = c; for (let i = 0; i < 4; i++) { const w = (92 - i * 15) * s, e = y - i * 50 * s; g.fillRect(x - w * 0.55, e - 46 * s, w * 1.1, 47 * s); g.beginPath(); g.moveTo(x - w * 1.12, e - 38 * s); g.quadraticCurveTo(x - w * 0.6, e - 42 * s, x - w * 0.42, e - 64 * s); g.lineTo(x + w * 0.42, e - 64 * s); g.quadraticCurveTo(x + w * 0.6, e - 42 * s, x + w * 1.12, e - 38 * s); g.quadraticCurveTo(x, e - 30 * s, x - w * 1.12, e - 38 * s); g.fill(); } g.fillRect(x - 3 * s, y - 262 * s, 6 * s, 50 * s); }
  function bauFern() {
    fern = blatt(1700, 1000, 0.8); const { g, w, h } = fern, q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, "#130f33"); q.addColorStop(0.42, "#2e1f58"); q.addColorStop(0.72, "#74396f"); q.addColorStop(1, "#d77a7a"); g.fillStyle = q; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { g.globalAlpha = 0.3 + z(i) * 0.6; circ(g, z(i * 3) * w, z(i * 7) * h * 0.55, 0.8 + z(i * 5) * 1.4, "#fff1dc"); } g.globalAlpha = 1;
    const mx = 1010, my = 560; hauch(g, mx, my, 420, 420, 0, "255,196,150", 0.5); circ(g, mx, my, 150, "#ffe9c4"); circ(g, mx - 12, my - 10, 134, "#fff4da"); for (const [x, y, r] of [[-50, -34, 24], [34, 30, 32], [-26, 62, 16], [66, -52, 14]]) circ(g, mx + x, my + y, r, "#f7dcb4");
    // Wolkenbänder, wie auf alten Holzschnitten
    for (const [x, y, b, c] of [[760, 470, 260, "#4a2c66"], [1130, 648, 300, "#8a4a7c"], [300, 380, 220, "#33225a"], [1480, 420, 240, "#33225a"], [520, 610, 260, "#6a3a70"]]) { g.fillStyle = c; for (const [d, e, k] of [[0, 0, 1], [70, 19, 0.7], [-60, -18, 0.6]]) { g.beginPath(); g.roundRect(x + d - b * k / 2, y + e, b * k, 20, 10); g.fill(); } }
    const berg = (y, H, c, n, sn) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 20) g.lineTo(x, y - H * (0.5 + 0.5 * Math.sin(x * 0.0042 + n)) - z(Math.floor(x / 20) + n) * 7); g.lineTo(w, h); g.fill(); }; g.fillStyle = "#6b3d78"; g.beginPath(); g.moveTo(110, 860); g.quadraticCurveTo(330, 760, 420, 590); g.lineTo(510, 590); g.quadraticCurveTo(600, 760, 840, 860); g.fill(); g.fillStyle = "#f3d9e0"; g.beginPath(); g.moveTo(420, 590); g.lineTo(510, 590); g.quadraticCurveTo(536, 645, 556, 676); g.lineTo(520, 656); g.lineTo(500, 690); g.lineTo(470, 654); g.lineTo(438, 692); g.lineTo(416, 658); g.lineTo(378, 676); g.quadraticCurveTo(404, 636, 420, 590); g.fill();
    berg(830, 70, "#5b3169", 1); pagode(g, 1330, 838, 0.95, "#43264f"); berg(880, 60, "#43264f", 3.1); hauch(g, w * 0.5, 880, 900, 66, 0, "255,190,190", 0.35); berg(930, 50, "#321d42", 5);
    for (let i = 0; i < 34; i++) { const x = z(i * 3 + 2) * w, y = 918 + z(i) * 40, s = 0.6 + z(i * 5) * 0.7; g.fillStyle = "#281738"; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x - (34 - k * 7) * s, y - k * 22 * s); g.lineTo(x, y - (k * 22 + 40) * s); g.lineTo(x + (34 - k * 7) * s, y - k * 22 * s); g.fill(); } }
  }
  function laterne(g, x, y, s = 1) { hauch(g, x, y + 16 * s, 78 * s, 74 * s, 0, "255,150,70", 0.6); g.strokeStyle = T; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 14 * s); g.lineTo(x, y); g.stroke(); g.fillStyle = T; g.beginPath(); g.ellipse(x, y + 16 * s, 14 * s, 18 * s, 0, 0, 7); g.fill(); g.fillStyle = "#f0603c"; g.beginPath(); g.ellipse(x, y + 16 * s, 12 * s, 16 * s, 0, 0, 7); g.fill(); g.fillStyle = "#ffc46b"; g.beginPath(); g.ellipse(x, y + 16 * s, 6 * s, 14 * s, 0, 0, 7); g.fill(); g.fillStyle = "#5a2a22"; g.fillRect(x - 7 * s, y - 2, 14 * s, 4 * s); g.fillRect(x - 7 * s, y + 31 * s, 14 * s, 4 * s); }
  function bauHaus() {
    const W = K.W; haus = blatt(W + 120, 660, W > 2000 ? 1.25 : 1.6); const { g } = haus; g.translate(60, 640); g.lineJoin = "round";
    // Haupthaus weit hinten, nur als dunkler Umriss
    for (const [w, y, c] of [[250, -250, "#3a2350"], [180, -345, "#432858"]]) { const m = W / 2; g.fillStyle = c; g.fillRect(m - w * 0.62, y, w * 1.24, 130); g.beginPath(); g.moveTo(m - w - 34, y + 26); g.quadraticCurveTo(m - w * 0.7, y + 16, m - w * 0.5, y - 44); g.lineTo(m + w * 0.5, y - 44); g.quadraticCurveTo(m + w * 0.7, y + 16, m + w + 34, y + 26); g.quadraticCurveTo(m, y + 40, m - w - 34, y + 26); g.fill(); g.fillStyle = "rgba(255,190,110,.4)"; for (let i = -2; i < 3; i++) g.fillRect(m + i * w * 0.23 - 11, y + 54, 22, 34); }
    bluetenbaum(g, 452, 2, 0.92, 3, 1); bluetenbaum(g, W - 452, 2, 0.92, 9, 1); bluetenbaum(g, 26, 2, 1.22, 1); bluetenbaum(g, W - 20, 2, 1.22, 5);
    for (const r of raeume()) {
      const w = r.x1 - r.x0, q = g.createLinearGradient(0, r.o, 0, r.u); q.addColorStop(0, "#3a1d2c"); q.addColorStop(1, "#6e3732"); g.fillStyle = q; g.fillRect(r.x0, r.o, w, r.u - r.o);
      // Rückwand: Holzfelder, Rollbild, Fenster zum Mond
      const n = Math.max(2, Math.round(w / 74)), b = w / n; for (let i = 0; i < n; i++) { const x = r.x0 + i * b; g.fillStyle = i % 2 ? "rgba(255,190,120,.10)" : "rgba(20,6,20,.16)"; g.fillRect(x + 5, r.o + 24, b - 10, r.u - r.o - 40); g.strokeStyle = "rgba(24,8,20,.5)"; g.lineWidth = 2; g.strokeRect(x + 5, r.o + 24, b - 10, r.u - r.o - 40); const m = x + b / 2, y = (r.o + r.u) / 2 + 2, k = Math.floor(z(r.x0 + i * 3) * 4); if (k === 0) { circ(g, m, y, 21, "#f3c489"); circ(g, m, y, 18, "#2e1f58"); circ(g, m + 5, y - 3, 8, "#fff0cf"); g.strokeStyle = "#f3c489"; g.lineWidth = 2.4; g.beginPath(); g.moveTo(m, y - 20); g.lineTo(m, y + 20); g.moveTo(m - 20, y); g.lineTo(m + 20, y); g.stroke(); } else if (k === 1) { g.fillStyle = "#e9d6ac"; g.fillRect(m - 12, y - 27, 24, 52); g.fillStyle = "#8a3a34"; g.fillRect(m - 14, y - 30, 28, 4); g.fillRect(m - 14, y + 24, 28, 4); circ(g, m, y - 9, 7, "#c23a35"); g.strokeStyle = "#3b2030"; g.lineWidth = 2.6; g.beginPath(); g.moveTo(m - 6, y + 8); g.lineTo(m + 5, y + 5); g.moveTo(m - 1, y + 4); g.lineTo(m + 2, y + 18); g.stroke(); } }
      g.fillStyle = "#2a121e"; g.fillRect(r.x0, r.u - 15, w, 11);
      for (let i = 0; i <= n; i += i && i % 2 && n - i > 2 ? 2 : i ? 1 : 1) { if (i && i < n && i % 2) continue; const x = clamp(r.x0 + i * b, r.x0 + 6, r.x1 - 6); g.fillStyle = T; g.fillRect(x - 9, r.o, 18, r.u - r.o); g.fillStyle = ROT2; g.fillRect(x - 6.5, r.o, 13, r.u - r.o); g.fillStyle = ROT; g.fillRect(x - 6.5, r.o, 6, r.u - r.o); g.fillStyle = GOLD; g.fillRect(x - 8, r.u - 20, 16, 4); g.fillRect(x - 8, r.o + 27, 16, 4); }
      for (const x of w > 380 ? [r.x0 + w * 0.3, r.x1 - w * 0.3] : [(r.x0 + r.x1) / 2]) laterne(g, x, r.o + 24, 0.72);
    }
    // Steinlaternen im Garten
    for (const x of [K.MAP.pits[0][1] + 40, W - K.MAP.pits[0][1] - 40]) { hauch(g, x, -52, 60, 56, 0, "255,180,90", 0.65); g.fillStyle = "#4b4262"; g.fillRect(x - 6, -36, 12, 36); g.fillRect(x - 15, -6, 30, 6); g.fillRect(x - 15, -42, 30, 7); g.fillStyle = "#5d5377"; g.fillRect(x - 11, -62, 22, 21); g.fillStyle = "#ffcf7a"; g.fillRect(x - 6, -58, 12, 14); g.fillStyle = "#4b4262"; g.beginPath(); g.moveTo(x - 23, -60); g.quadraticCurveTo(x, -72, x, -80); g.quadraticCurveTo(x, -72, x + 23, -60); g.fill(); }
  }
  /* Reste einer zerrissenen Wand: Rahmen, geknickte Latten, Fetzen */
  function reste(g, q, n) {
    const y0 = q.y - SIM.PAPIER.hoch, w = q.x1 - q.x0; g.strokeStyle = "#4a2820"; g.lineWidth = 4; g.strokeRect(q.x0 + 2, y0 + 2, w - 4, q.y - y0 - 4); g.fillStyle = "#e9d3a6"; for (let i = 0; i < 9; i++) { const u = z(n * 9 + i), x = q.x0 + 4 + u * (w - 8), t = i % 3; g.beginPath(); if (t) { g.moveTo(x - 13, y0 + 4); g.lineTo(x + 12, y0 + 4); g.lineTo(x + (z(i) - 0.5) * 16, y0 + 12 + z(i * 3 + n) * 30); } else { g.moveTo(x - 12, q.y - 5); g.lineTo(x + 12, q.y - 5); g.lineTo(x, q.y - 10 - z(i * 5 + n) * 17); } g.fill(); } for (const s of [0, 1]) { const x = s ? q.x1 - 4 : q.x0 + 4, d = s ? -1 : 1; g.beginPath(); g.moveTo(x, y0 + 4); g.lineTo(x + d * 20, y0 + 4); g.lineTo(x + d * 7, y0 + 34); g.lineTo(x + d * 14, y0 + 52); g.lineTo(x, q.y - 26); g.fill(); } g.strokeStyle = "#7a4a30"; g.lineWidth = 2.6; g.beginPath(); for (let i = 1; i < 5; i++) { const x = q.x0 + w * i / 5; g.moveTo(x, y0 + 4); g.lineTo(x + (z(i + n) - 0.5) * 18, y0 + 16 + z(i * 3 + n) * 18); g.moveTo(x, q.y - 4); g.lineTo(x + (z(i * 7 + n) - 0.5) * 14, q.y - 12 - z(i * 5 + n) * 12); } g.stroke();
  }
  function back(g, v, time) {
    if (!fern) { bauFern(); bauHaus(); } const W = K.W, l = v.x - v.w / 2, o = v.x - W / 2, b = v.y + v.h, f = Math.max(1, (v.w + 60) / 1300, (v.h + 40) / 940); g.fillStyle = "#130f33"; g.fillRect(l, v.y, v.w, v.h); g.drawImage(fern.c, W / 2 + o * 0.86 - fern.w * f / 2, 40 - fern.h * f + b * 0.12, fern.w * f, fern.h * f);
    for (let i = 0; i < 5; i++) { const x = ((i * 460 + time * (7 + i)) % (W + 700)) - 350; hauch(g, x, -24 - (i % 3) * 20, 300, 26, 0, "240,196,214", 0.2); }
    g.drawImage(haus.c, -60, -640, haus.w, haus.h); K.wand(g, v); const pa = K.welt && K.welt.pa; if (pa && pa.length) K.MAP.papier.forEach((q, n) => { if (pa[n] && q.x1 > l && q.x0 < l + v.w) reste(g, q, n + Math.floor(q.x0)); });
  }
  function dach(g, p) {
    const w = p.x1 - p.x0, m = (p.x0 + p.x1) / 2, a = p.x0 - 30, e = p.x1 + 30, y = p.y; const form = (d) => { g.beginPath(); g.moveTo(p.x0 + 2 - d, y - 4 - d); g.lineTo(p.x1 - 2 + d, y - 4 - d); g.quadraticCurveTo(p.x1 + 8, y + 12, e + d, y + 7 - d); g.quadraticCurveTo(e + 1 + d, y + 20, e - 12, y + 29 + d); g.quadraticCurveTo(m, y + 24 + d, a + 12, y + 29 + d); g.quadraticCurveTo(a - 1 - d, y + 20, a - d, y + 7 - d); g.quadraticCurveTo(p.x0 - 8, y + 12, p.x0 + 2 - d, y - 4 - d); g.closePath(); g.fill(); }; g.fillStyle = T; form(3); g.fillStyle = "#2f4a62"; form(0);
    g.save(); form(0); g.clip(); for (let x = a; x < e; x += 15) { g.fillStyle = "#3e6079"; g.fillRect(x, y, 6, 32); g.fillStyle = "rgba(14,20,40,.35)"; g.fillRect(x + 11, y, 3, 32); } g.fillStyle = "#1f3049"; g.fillRect(a, y + 21, e - a, 9); g.restore(); for (let x = a + 14; x < e - 8; x += 15) circ(g, x, y + 25, 3.6, "#6f98ac"); g.fillStyle = "#a9d3d6"; g.fillRect(p.x0, y - 4, w, 5); for (const [x, s] of [[a, -1], [e, 1]]) { circ(g, x, y + 7, 6.5, T); circ(g, x, y + 7, 4.4, GOLD); }
  }
  function decke(g, p) { const a = p.x0 - 6, w = p.x1 - p.x0 + 12; g.fillStyle = T; g.fillRect(a - 3, p.y - 7, w + 6, 24); g.fillStyle = "#6b3527"; g.fillRect(a, p.y - 4, w, 18); g.fillStyle = "#f0c98a"; g.fillRect(a, p.y - 4, w, 5); g.fillStyle = "#4a2320"; g.fillRect(a, p.y + 8, w, 6); for (let x = p.x0 + 22; x < p.x1; x += 58) { g.fillStyle = GOLD; g.fillRect(x, p.y + 3, 9, 7); } }
  function torii(g, p) {
    const y = p.y, m = (p.x0 + p.x1) / 2, a = p.x0 - 12, e = p.x1 + 12; for (const x of [p.x0 + 30, p.x1 - 30]) { const s = x < m ? 1 : -1; g.fillStyle = T; g.beginPath(); g.moveTo(x - 11 - s * 5, 0); g.lineTo(x - 9, y); g.lineTo(x + 9, y); g.lineTo(x + 11 - s * 5, 0); g.fill(); g.fillStyle = ROT; g.beginPath(); g.moveTo(x - 8 - s * 5, 0); g.lineTo(x - 6.5, y); g.lineTo(x + 6.5, y); g.lineTo(x + 8 - s * 5, 0); g.fill(); g.fillStyle = ROT2; g.beginPath(); g.moveTo(x + 2 - s * 5, 0); g.lineTo(x + 2, y); g.lineTo(x + 6.5, y); g.lineTo(x + 8 - s * 5, 0); g.fill(); g.fillStyle = T; g.fillRect(x - 12 - s * 5, -13, 24, 13); }
    g.fillStyle = T; g.fillRect(p.x0 + 4, y + 33, p.x1 - p.x0 - 8, 15); g.fillStyle = ROT; g.fillRect(p.x0 + 7, y + 36, p.x1 - p.x0 - 14, 9); g.fillStyle = T; g.fillRect(m - 14, y + 14, 28, 25); g.fillStyle = GOLD; g.fillRect(m - 11, y + 16, 22, 20); circ(g, m, y + 26, 6, ROT2);
    const form = (d) => { g.beginPath(); g.moveTo(a - d, y - 10 - d); g.quadraticCurveTo(p.x0 + 8, y - 4 - d, p.x0 + 26, y - 4 - d); g.lineTo(p.x1 - 26, y - 4 - d); g.quadraticCurveTo(p.x1 - 8, y - 4 - d, e + d, y - 10 - d); g.lineTo(e - 6 + d, y + 15 + d); g.lineTo(a + 6 - d, y + 15 + d); g.closePath(); g.fill(); }; g.fillStyle = T; form(3); g.fillStyle = ROT; form(0); g.fillStyle = "#33203f"; g.beginPath(); g.moveTo(a, y - 10); g.quadraticCurveTo(p.x0 + 8, y - 4, p.x0 + 26, y - 4); g.lineTo(p.x1 - 26, y - 4); g.quadraticCurveTo(p.x1 - 8, y - 4, e, y - 10); g.lineTo(e - 2, y + 2); g.lineTo(a + 2, y + 2); g.fill(); g.fillStyle = "#ffb3a2"; g.fillRect(p.x0 + 10, y - 4, p.x1 - p.x0 - 20, 3.4);
  }
  function deck(g, v, time) {
    const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, D = decken(), h0 = Math.min(...D.map((p) => p.x0)) - 30, h1 = Math.max(...D.map((p) => p.x1)) + 30, k = [0, ...K.MAP.pits.flat().sort((p, q) => p - q), W]; g.fillStyle = "#14233f"; g.fillRect(l, 14, v.w, b + 20);
    for (let i = 0; i < k.length; i += 2) {
      const a = i ? k[i] : l - 5, e = k[i + 1] < W ? k[i + 1] : r + 5; if (e < l || a > r) continue; g.fillStyle = "#2c2140"; g.fillRect(a, 0, e - a, b + 20); for (let q = 0; q < 4; q++) for (let x = Math.floor(Math.max(a, l) / 64) * 64 + (q % 2) * 32; x < Math.min(e, r); x += 64) { const x0 = Math.max(a + 2, x + 2), x1 = Math.min(e - 2, x + 61); if (x1 - x0 < 9) continue; g.fillStyle = z(x * 0.13 + q * 9) > 0.5 ? "#3b2d50" : "#352748"; g.beginPath(); g.roundRect(x0, 17 + q * 27, x1 - x0, 23, 8); g.fill(); } g.fillStyle = "#4f6b52"; g.fillRect(a, -4, e - a, 17); g.fillStyle = "#a8cf86"; g.fillRect(a, -4, e - a, 5); g.fillStyle = "#3a5244"; for (let x = Math.ceil(Math.max(a, l) / 22) * 22; x < Math.min(e, r) - 6; x += 22) { g.beginPath(); g.moveTo(x, 13); g.lineTo(x + 5, 13); g.lineTo(x + 2.5, 7 - z(x) * 4); g.fill(); }
    }
    for (const [x, d] of K.MAP.pits.flatMap(([a, e]) => [[a, -1], [e, 1]])) { oval(g, x + d * 7, 2, 13, 8, 0, T); oval(g, x + d * 7, 1, 11, 6.4, 0, "#6d6286"); oval(g, x + d * 5, -1.4, 6, 2.4, 0, "#948aac"); }
    // Tempelboden auf Steinsockel
    if (h1 > l && h0 < r) { g.fillStyle = T; g.fillRect(h0 - 3, -4, h1 - h0 + 6, 27); g.fillStyle = "#8b4a30"; g.fillRect(h0, -4, h1 - h0, 14); g.fillStyle = "#f0c98a"; g.fillRect(h0, -4, h1 - h0, 5); g.fillStyle = "#5d2f26"; for (let x = h0 + 46; x < h1; x += 46) g.fillRect(x, 1, 2.6, 9); g.fillStyle = "#5e5276"; g.fillRect(h0, 11, h1 - h0, 10); }
    for (const p of K.MAP.solids) { if (p.x1 < l || p.x0 > r) continue; const m = (p.x0 + p.x1) / 2, w = p.x1 - p.x0; g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 3, p.y - 3, w + 6, 51, 7); g.fill(); g.fillStyle = ROT2; g.beginPath(); g.roundRect(p.x0, p.y, w, 46, 5); g.fill(); g.fillStyle = "#f0c98a"; g.fillRect(p.x0, p.y, w, 6); g.fillStyle = T; for (let x = p.x0 + 5; x < p.x1; x += 9.4) circ(g, x, p.y + 10, 1.7, GOLD); circ(g, m, p.y + 28, 15.5, T); circ(g, m, p.y + 28, 13.5, "#f3dfb6"); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; circ(g, m + Math.cos(a) * 5, p.y + 28 + Math.sin(a) * 5, 4.2, i % 2 ? ROT : "#3b2c55"); } }
    for (const p of tore()) if (p.x1 > l - 20 && p.x0 < r + 20) torii(g, p); for (const p of D) decke(g, p); for (const p of daecher()) dach(g, p); K.boden(g, v);
  }
  function front(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h; for (const [a, e] of K.MAP.pits) { if (e < l || a > r) continue; const q = g.createLinearGradient(0, 26, 0, 120); q.addColorStop(0, "rgba(58,120,150,.82)"); q.addColorStop(1, "rgba(16,34,70,.96)"); g.fillStyle = q; g.fillRect(a, 28, e - a, b); g.fillStyle = "rgba(190,226,235,.75)"; g.fillRect(a, 27 + Math.sin(time * 2 + a) * 1.2, e - a, 3); for (let i = 0; i < 2; i++) { const t = time * 0.5 + i * 3 + a, x = (a + e) / 2 + Math.sin(t) * (e - a) * 0.28, s = Math.cos(t) > 0 ? 1 : -1; g.save(); g.translate(x, 50 + i * 20); g.scale(s, 1); oval(g, 0, 0, 12, 5, 0, i ? "#f7efe2" : "#ff7a45"); g.fillStyle = i ? "#ff7a45" : "#f7efe2"; g.beginPath(); g.moveTo(-10, 0); g.lineTo(-19, -5); g.lineTo(-19, 5); g.fill(); oval(g, 2, -1, 4, 2.6, 0, i ? "#ff7a45" : "#f7efe2"); g.restore(); } oval(g, a + 20, 29, 13, 4, 0, "#5f9a62"); circ(g, a + 22, 24, 4, "#ffb3cb"); }
    for (let i = 0; i < 7; i++) { const q = K.W + 500, x = ((i * 290 + time * (11 + i % 3 * 5)) % q + q) % q - 250; if (x > l - 200 && x < r + 200) oval(g, x, 8 + (i % 3) * 6, 160, 13 + (i % 3) * 5, 0, "rgba(236,200,222,.09)"); }
    for (let i = 0; i < 26; i++) { const t = (time * (0.07 + z(i) * 0.06) + z(i * 3)) % 1, x = l + ((z(i * 7) * v.w + t * v.w * 0.35 + Math.sin(time * 1.4 + i) * 16) % v.w), y = v.y + t * v.h; g.save(); g.translate(x, y); g.rotate(time * (0.6 + z(i)) + i); g.fillStyle = i % 3 ? "rgba(255,176,203,.85)" : "rgba(255,218,228,.9)"; g.beginPath(); g.ellipse(0, 0, 4.4, 2.5, 0, 0, 7); g.fill(); g.restore(); }
  }
  /*
   * Papierwände über den Figuren. male(g) zeichnet alle Figuren, ich(g) nur die eigene. Beides landet auf einer
   * Hilfsfläche und wird zum Schatten eingefärbt; der eigene Schatten bekommt einen Hauch der eigenen Farbe.
   */
  function papier(g, v, time, w, da, male, ich, farbe) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, H = SIM.PAPIER.hoch, S = Math.min(2.2, g.getTransform().a);
    K.MAP.papier.forEach((q, n) => {
      if (q.x1 < l || q.x0 > r) return; const zu = w.pa[n] === 0 ? 1 : w.pa[n] < 24 ? 1 - w.pa[n] / 24 : 0; if (!zu) return; const b = q.x1 - q.x0, y0 = q.y - H, m = (q.x0 + q.x1) / 2; g.save(); g.beginPath(); g.rect(q.x0, y0, b / 2 * zu + 0.5, H); g.rect(q.x1 - b / 2 * zu - 0.5, y0, b / 2 * zu + 0.5, H); g.clip();
      const p = g.createRadialGradient(m, q.y - 50, 8, m, q.y - 50, b * 0.68); p.addColorStop(0, "#fff0c9"); p.addColorStop(0.6, "#f7d9a0"); p.addColorStop(1, "#dba96c"); g.fillStyle = p; g.fillRect(q.x0, y0, b, H);
      if (da(q)) { const cw = Math.ceil(b * S), ch = Math.ceil(H * S); if (!off) off = document.createElement("canvas"); if (off.width < cw || off.height < ch) { off.width = Math.max(off.width, cw); off.height = Math.max(off.height, ch); } const h = off.getContext("2d"); for (const [f, c, a] of [[male, "#3a1d2e", 0.86], [ich, farbe, 0.4]]) { h.setTransform(1, 0, 0, 1, 0, 0); h.globalCompositeOperation = "source-over"; h.clearRect(0, 0, cw, ch); h.setTransform(S, 0, 0, S, -q.x0 * S, -y0 * S); f(h); h.setTransform(1, 0, 0, 1, 0, 0); h.globalCompositeOperation = "source-in"; h.fillStyle = c; h.fillRect(0, 0, cw, ch); for (const [d, k] of [[2.4, 0.22], [-2.4, 0.22], [0, 1]]) { g.globalAlpha = a * k; g.drawImage(off, 0, 0, cw, ch, q.x0 + d, y0, cw / S, ch / S); } } g.globalAlpha = 1; }
      // Kirschzweig als Tuschezeichnung, Gitter aus Holz
      g.globalAlpha = 0.3; g.strokeStyle = "#8a4a4a"; g.lineCap = "round"; g.lineWidth = 3; g.beginPath(); g.moveTo(q.x1, y0 + 20); g.quadraticCurveTo(m + b * 0.22, y0 + 34, m + b * 0.1, y0 + 22); g.moveTo(m + b * 0.3, y0 + 29); g.lineTo(m + b * 0.24, y0 + 48); g.stroke(); for (let i = 0; i < 7; i++) circ(g, m + b * (0.1 + z(i + n) * 0.36), y0 + 18 + z(i * 3 + n) * 30, 4.2, "#e0607a"); g.globalAlpha = 1;
      g.fillStyle = "#6b3a28"; const c = Math.round(b / 34); for (let i = 1; i < c; i++) g.fillRect(q.x0 + b * i / c - 1.3, y0, 2.6, H); for (const e of [0.26, 0.52, 0.78]) g.fillRect(q.x0, y0 + H * e - 1.2, b, 2.4); g.fillStyle = "#4a2820"; g.fillRect(q.x0, y0, b, 5); g.fillRect(q.x0, q.y - 8, b, 8); g.restore(); g.fillStyle = "#4a2820"; for (const x of [q.x0 - 2, q.x1 - 3, ...(zu < 1 ? [q.x0 + b / 2 * zu - 2, q.x1 - b / 2 * zu - 2] : [m - 2.5])]) g.fillRect(x, y0, 5, H);
    });
  }
  return { back, deck, front, papier, innen, frei() { for (const b of [fern, haus]) if (b) b.c.width = 0; if (off) off.width = 0; fern = haus = off = null; } };
}
