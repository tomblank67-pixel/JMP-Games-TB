// @ts-nocheck – Zeichen-Code (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { leuchtpilz, wurzel } from "./client-orte";

/*
 * Steuerfeld unter dem Spielfeld (Hochformat): Der Boden der Karte geht nach unten weiter.
 * Ein ruhendes Bild pro Karte, nur bei Größenänderung neu gezeichnet. Bewusst wenig Kontrast,
 * damit Stick und Knöpfe vorn bleiben. Auffälliges sitzt dort, wo keine Knöpfe liegen.
 */
const { circ, oval } = FIGUR;
const z = (a) => { const q = Math.sin(a * 91.7 + 47.3) * 43758.5453; return q - Math.floor(q); };
const fuell = (g, w, h, ...c) => { const q = g.createLinearGradient(0, 0, 0, h); c.forEach((f, i) => q.addColorStop(i / (c.length - 1), f)); g.fillStyle = q; g.fillRect(0, 0, w, h); };
/* Schicht mit welliger Oberkante */
const schicht = (g, w, h, y, hub, c, n) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); g.lineTo(0, y); for (let x = 0; x <= w + 12; x += 12) g.lineTo(x, y + Math.sin(x * 0.017 + n) * hub + Math.sin(x * 0.041 + n * 2) * hub * 0.4); g.lineTo(w, h); g.fill(); };
function knochen(g, x, y, k, a, c) { g.save(); g.translate(x, y); g.rotate(a); g.scale(k, k); g.fillStyle = c; g.beginPath(); g.roundRect(-20, -4, 40, 8, 4); g.fill(); for (const s of [-1, 1]) for (const q of [-1, 1]) circ(g, s * 20, q * 4.4, 6, c); g.restore(); }
function schaedel(g, x, y, k, a, c, d) { g.save(); g.translate(x, y); g.rotate(a); g.scale(k, k); circ(g, 0, 0, 17, c); g.fillStyle = c; g.beginPath(); g.roundRect(-10, 8, 20, 15, 4); g.fill(); oval(g, -6.5, 2, 4.6, 5.4, 0.1, d); oval(g, 6.5, 2, 4.6, 5.4, -0.1, d); g.fillStyle = d; g.beginPath(); g.moveTo(0, 7); g.lineTo(-2.6, 12); g.lineTo(2.6, 12); g.fill(); for (const q of [-5, 0, 5]) g.fillRect(q - 0.8, 17, 1.6, 6); g.restore(); }

const MALEN = {
  /* Kolosseum: Sandschichten, darin Knochen, Schädel, Krug und ein altes Schwert */
  kol(g, w, h) {
    fuell(g, w, h, "#c98a5e", "#a4654a"); schicht(g, w, h, h * 0.2, 6, "#bd7c54", 1); schicht(g, w, h, h * 0.46, 8, "#a9694b", 3.2); schicht(g, w, h, h * 0.74, 7, "#8f5344", 5);
    for (let i = 0; i < 46; i++) oval(g, z(i) * w, z(i * 3) * h, 2 + z(i * 5) * 5, 1.6 + z(i * 7) * 2.6, z(i) * 3, i % 2 ? "rgba(255,222,176,.16)" : "rgba(70,24,34,.16)");
    knochen(g, w * 0.52, h * 0.2, 0.85, 0.4, "#e2bd96"); knochen(g, w * 0.09, h * 0.84, 0.95, -0.5, "#cf9f7e"); schaedel(g, w * 0.43, h * 0.87, 1, -0.28, "#d2a482", "#70393a"); knochen(g, w * 0.56, h * 0.92, 0.66, 0.15, "#bd8a6d");
    g.save(); g.translate(w * 0.1, h * 0.17); g.rotate(0.5); g.fillStyle = "#93564a"; g.beginPath(); g.ellipse(0, 4, 13, 17, 0, 0, 7); g.fill(); g.fillRect(-5.5, -20, 11, 12); g.fillRect(-9, -23, 18, 5); g.strokeStyle = "#93564a"; g.lineWidth = 3.4; g.beginPath(); g.arc(-9, -9, 7, 1.5, 4.7); g.moveTo(9, -16); g.arc(9, -9, 7, -1.57, 1.6); g.stroke(); g.fillStyle = "#c08266"; g.fillRect(-12.6, 1, 25.2, 4); g.restore();
    g.save(); g.translate(w * 0.93, h * 0.16); g.rotate(2.1); g.fillStyle = "#d9b08f"; g.beginPath(); g.moveTo(-4, -26); g.lineTo(4, -26); g.lineTo(4, 10); g.lineTo(0, 19); g.lineTo(-4, 10); g.fill(); g.fillStyle = "#7c4540"; g.fillRect(-10, -30, 20, 5); g.fillRect(-2.6, -42, 5.2, 12); g.restore();
  },
  /* Schwimmbad: Beckenrand, Wasser, Fliesen, Bahnleine und ein Tauchring */
  bad(g, w, h) {
    const y = h * 0.16; g.fillStyle = "#58beb6"; g.fillRect(0, 0, w, h); g.strokeStyle = "rgba(10,96,108,.3)"; g.lineWidth = 1.4; g.beginPath(); for (let x = 14; x < w; x += 28) { g.moveTo(x, 0); g.lineTo(x, y); } g.stroke();
    const q = g.createLinearGradient(0, y, 0, h); q.addColorStop(0, "#1fa3b4"); q.addColorStop(0.4, "#127f93"); q.addColorStop(1, "#0a5a6d"); g.fillStyle = q; g.beginPath(); g.moveTo(0, h); g.lineTo(0, y); for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, y + Math.sin(x * 0.055) * 3.4); g.lineTo(w, h); g.fill();
    g.strokeStyle = "rgba(4,58,72,.2)"; g.lineWidth = 1.4; g.beginPath(); for (let x = 14; x < w; x += 28) { g.moveTo(x, y + 9); g.lineTo(x, h); } for (let e = y + 30; e < h; e += 28) { g.moveTo(0, e); g.lineTo(w, e); } g.stroke();
    g.strokeStyle = "rgba(190,250,255,.6)"; g.lineWidth = 3; g.beginPath(); for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, y + Math.sin(x * 0.055) * 3.4); g.stroke();
    g.lineCap = "round"; for (let i = 0; i < 17; i++) { const x = z(i) * w, e = y + 26 + z(i * 3) * (h - y - 40), l = 14 + z(i * 7) * 26; g.strokeStyle = `rgba(190,250,255,${0.08 + z(i * 5) * 0.12})`; g.lineWidth = 3; g.beginPath(); g.moveTo(x - l, e); g.quadraticCurveTo(x - l / 2, e - 8, x, e); g.quadraticCurveTo(x + l / 2, e + 8, x + l, e); g.stroke(); }
    for (let x = 6, i = 0; x < w; x += 19, i++) { g.fillStyle = i % 4 < 2 ? "#ff9a4a" : "#eafffb"; g.beginPath(); g.roundRect(x - 8, y - 5 + Math.sin(x * 0.055) * 3.4, 16, 10, 5); g.fill(); }
    for (const [x, e, c] of [[0.51, 0.87, "#ffd257"], [0.075, 0.88, "#ff8a5c"]]) { g.strokeStyle = "rgba(2,40,52,.32)"; g.lineWidth = 8; g.beginPath(); g.ellipse(w * x, h * e + 5, 19, 8, 0, 0, 7); g.stroke(); g.globalAlpha = 0.66; g.strokeStyle = c; g.lineWidth = 6.5; g.beginPath(); g.ellipse(w * x, h * e, 19, 8, 0, 0, 7); g.stroke(); g.globalAlpha = 1; }
    for (let i = 0; i < 12; i++) { g.strokeStyle = "rgba(210,252,255,.3)"; g.lineWidth = 1.8; g.beginPath(); g.arc(w * 0.5 + (z(i * 3) - 0.5) * 34, h * (0.36 + i * 0.037), 2 + z(i) * 4.5, 0, 7); g.stroke(); }
  },
  /* Baustelle: Beton mit Eisen, Rohr, Kabel und Warnstreifen */
  bau(g, w, h) {
    fuell(g, w, h, "#4b4192", "#372e74", "#251e57"); schicht(g, w, h, h * 0.36, 6, "#3d3480", 2); schicht(g, w, h, h * 0.68, 7, "#2f276a", 4);
    for (let i = 0; i < 30; i++) { const x = z(i) * w, y = z(i * 3) * h; g.fillStyle = i % 2 ? "rgba(140,130,215,.2)" : "rgba(16,10,54,.24)"; g.beginPath(); g.ellipse(x, y, 5 + z(i * 5) * 12, 3 + z(i * 7) * 5, z(i) * 0.6 - 0.3, 0, 7); g.fill(); }
    g.save(); g.beginPath(); g.rect(0, 0, w, 13); g.clip(); g.fillStyle = "#e2ac3e"; g.fillRect(0, 0, w, 13); g.fillStyle = "#1b1650"; for (let x = -20; x < w + 20; x += 34) { g.beginPath(); g.moveTo(x, 13); g.lineTo(x + 13, 0); g.lineTo(x + 30, 0); g.lineTo(x + 17, 13); g.fill(); } g.restore(); g.fillStyle = "rgba(15,10,50,.45)"; g.fillRect(0, 13, w, 4);
    const rohr = (y, d, a, b) => { g.fillStyle = "#1d174c"; g.fillRect(0, y - 2, w, d + 4); g.fillStyle = b; g.fillRect(0, y, w, d); g.fillStyle = a; g.fillRect(0, y + d * 0.16, w, d * 0.28); for (const x of [w * 0.08, w * 0.5, w * 0.92]) { g.fillStyle = "#1d174c"; g.beginPath(); g.roundRect(x - 11, y - 6, 22, d + 12, 4); g.fill(); g.fillStyle = b; g.beginPath(); g.roundRect(x - 9, y - 4, 18, d + 8, 3); g.fill(); g.fillStyle = a; g.fillRect(x - 6, y - 1, 4, d + 2); } };
    rohr(h * 0.84, 21, "#7f74c6", "#5a4fa3");
    g.strokeStyle = "#7268b4"; g.lineWidth = 5; g.lineCap = "round"; for (const [x, y] of [[0.02, 0.2], [0.045, 0.27], [0.985, 0.13], [0.96, 0.2]]) { const s = x < 0.5 ? 1 : -1; g.beginPath(); g.moveTo(w * x - s * 20, h * y); g.lineTo(w * x + s * 32, h * y + 4); g.stroke(); }
    g.strokeStyle = "#1d174c"; g.lineWidth = 6; g.beginPath(); g.moveTo(w * 0.49, 14); g.bezierCurveTo(w * 0.46, h * 0.1, w * 0.54, h * 0.16, w * 0.5, h * 0.25); g.stroke(); g.strokeStyle = "#d8693f"; g.lineWidth = 3; g.stroke();
    g.save(); g.translate(w * 0.5, h * 0.32); g.rotate(-0.12); g.fillStyle = "#1d174c"; g.beginPath(); g.moveTo(0, -22); g.lineTo(23, 17); g.lineTo(-23, 17); g.closePath(); g.lineJoin = "round"; g.lineWidth = 6; g.strokeStyle = "#1d174c"; g.stroke(); g.fill(); g.fillStyle = "#d9a53f"; g.beginPath(); g.moveTo(0, -20); g.lineTo(20, 15.4); g.lineTo(-20, 15.4); g.closePath(); g.fill(); g.fillStyle = "#1d174c"; g.fillRect(-2.2, -7, 4.4, 12); g.fillRect(-2.2, 8, 4.4, 4.2); g.restore();
  },
  /* Weltraum: freier Blick nach unten, Nebel, Sterne und der Rand eines großen Planeten */
  all(g, w, h) {
    fuell(g, w, h, "#2a1f63", "#1b1650", "#0f0f38"); const nebel = (x, y, r, c) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${c},.34)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(0, 0, w, h); };
    nebel(w * 0.12, h * 0.1, w * 0.5, "200,70,190"); nebel(w * 0.86, h * 0.3, w * 0.48, "60,130,240"); nebel(w * 0.5, h * 0.66, w * 0.4, "70,190,210");
    for (let i = 0; i < 74; i++) { g.globalAlpha = 0.3 + z(i * 5) * 0.65; circ(g, z(i) * w, z(i * 3) * h, 0.7 + z(i * 7) ** 4 * 1.9, i % 7 ? "#e5e9ff" : "#ffdfa6"); } g.globalAlpha = 1;
    const R = w * 1.05, y = h * 0.8 + R; circ(g, w * 0.5, y, R + 16, "rgba(120,220,255,.12)"); circ(g, w * 0.5, y, R + 7, "rgba(140,226,255,.2)"); circ(g, w * 0.5, y, R, "#2f7f9c"); g.save(); g.beginPath(); g.arc(w * 0.5, y, R, 0, 7); g.clip(); g.fillStyle = "#3f9d94"; for (const [a, b, q, e] of [[0.13, 0.95, 0.15, 14], [0.5, 0.89, 0.13, 9], [0.8, 0.96, 0.14, 13]]) { g.beginPath(); g.ellipse(w * a, h * b, w * q, e, 0.08, 0, 7); g.fill(); } g.fillStyle = "rgba(235,252,255,.4)"; for (const [a, b, q] of [[0.34, 0.86, 0.12], [0.64, 0.93, 0.15], [0.22, 0.97, 0.12]]) { g.beginPath(); g.ellipse(w * a, h * b, w * q, 3.6, -0.04, 0, 7); g.fill(); } g.restore(); g.strokeStyle = "rgba(200,246,255,.65)"; g.lineWidth = 2.6; g.beginPath(); g.arc(w * 0.5, y, R, -2.2, -0.9); g.stroke();
    const mx = w * 0.51, my = h * 0.2; circ(g, mx, my, 16, "#c9c1ea"); circ(g, mx + 5, my + 3, 13.5, "#a79cd4"); circ(g, mx - 6, my - 4, 4, "#8f83c4"); circ(g, mx + 5, my + 6, 3, "#8a7dbf");
    g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 2; g.lineCap = "round"; g.beginPath(); g.moveTo(w * 0.05, h * 0.12); g.lineTo(w * 0.14, h * 0.06); g.stroke(); circ(g, w * 0.05, h * 0.12, 2.4, "#fff");
  },
  /* Schloss: Gruft aus Steinquadern, Nischen mit Schädeln, Kette und Kerze */
  sch(g, w, h) {
    fuell(g, w, h, "#1c2338", "#131829", "#0b0e1b"); const H = 34;
    for (let y = 0, r = 0; y < h; y += H, r++) for (let x = -(r % 2) * 37 - 6; x < w; x += 74) { const q = z(x * 0.13 + r * 9), a = 1 - y / h * 0.62; g.fillStyle = q > 0.62 ? `rgba(60,74,112,${0.62 * a})` : q > 0.3 ? `rgba(48,60,94,${0.6 * a})` : `rgba(38,47,76,${0.6 * a})`; g.beginPath(); g.roundRect(x + 2, y + 2, 70, H - 4, 4); g.fill(); g.fillStyle = `rgba(150,172,214,${0.12 * a})`; g.fillRect(x + 5, y + 2, 64, 2); }
    const nische = (x, y, k) => { g.fillStyle = "#070915"; g.beginPath(); g.roundRect(x - 25 * k, y - 32 * k, 50 * k, 62 * k, [25 * k, 25 * k, 3, 3]); g.fill(); g.strokeStyle = "#3b486b"; g.lineWidth = 3.4; g.stroke(); g.fillStyle = "#4a5a82"; g.fillRect(x - 30 * k, y + 28 * k, 60 * k, 5); schaedel(g, x, y + 8 * k, 0.78 * k, 0.05, "#8f8f88", "#0b0e1b"); };
    nische(w * 0.09, h * 0.85, 0.95); nische(w * 0.52, h * 0.93, 0.6);
    g.lineWidth = 2.6; for (let y = -3, i = 0; y < h * 0.4; y += 10, i++) { g.strokeStyle = "#59698f"; g.beginPath(); if (i % 2) { g.moveTo(w * 0.5, y); g.lineTo(w * 0.5, y + 11); } else g.ellipse(w * 0.5, y + 5.5, 4, 7, 0, 0, 7); g.stroke(); } g.strokeStyle = "#59698f"; g.lineWidth = 4; g.beginPath(); g.arc(w * 0.5, h * 0.4 + 13, 9, 0, 7); g.stroke();
    const kx = w * 0.07, ky = h * 0.2, q = g.createRadialGradient(kx, ky - 12, 0, kx, ky - 12, 84); q.addColorStop(0, "rgba(255,170,80,.36)"); q.addColorStop(1, "rgba(255,140,60,0)"); g.fillStyle = q; g.fillRect(0, 0, w * 0.4, h * 0.6); g.fillStyle = "#4a5a82"; g.fillRect(kx - 15, ky + 12, 30, 5); g.fillStyle = "#cfc6a6"; g.fillRect(kx - 4, ky - 6, 8, 18); g.fillStyle = "#ff9a3d"; g.beginPath(); g.moveTo(kx - 4, ky - 7); g.quadraticCurveTo(kx - 5, ky - 14, kx + 1, ky - 23); g.quadraticCurveTo(kx + 6, ky - 13, kx + 4, ky - 7); g.fill(); circ(g, kx, ky - 11, 2.4, "#fff0b0");
    g.strokeStyle = "rgba(170,190,225,.2)"; g.lineWidth = 1.4; g.beginPath(); for (const a of [0.1, 0.5, 0.95, 1.4]) { g.moveTo(w, 0); g.lineTo(w - Math.cos(a) * 62, Math.sin(a) * 62); } for (const r of [20, 38, 55]) { g.moveTo(w - r, 0); g.quadraticCurveTo(w - r * 0.62, r * 0.62, w, r); } g.stroke();
  },
  /* Hexenwald: dunkle Erde, dicke Wurzeln, leuchtende Pilze */
  wald(g, w, h) {
    fuell(g, w, h, "#2c2148", "#1e1636", "#120d26"); schicht(g, w, h, h * 0.4, 7, "#1a1331", 2.4); schicht(g, w, h, h * 0.74, 8, "#130e28", 5.3);
    for (let i = 0; i < 26; i++) { const x = z(i) * w, y = z(i * 3) * h, r = 3 + z(i * 5) * 7; oval(g, x, y, r, r * 0.72, z(i) * 3, "rgba(120,98,170,.22)"); }
    const W = [[0.03, -8, h * 0.95, 1.15, 17], [0.2, -8, h * 0.5, 1.9, 9], [0.46, -8, h * 0.98, 1.45, 14], [0.6, -8, h * 0.5, 0.85, 9], [0.97, -8, h * 0.9, 1.95, 17], [0.8, -8, h * 0.36, 1.3, 8]]; W.forEach(([x, y, l, a, d], i) => wurzel(g, w * x + 2, y + 2, l, a, d + 3, "#0c081c", i)); W.forEach(([x, y, l, a, d], i) => wurzel(g, w * x, y, l, a, d, "#4a3862", i));
    for (const [x, y, k, a, q] of [[0.5, 0.95, 1.7, 0, 0.5], [0.56, 0.97, 1.05, 3, 0.45], [0.445, 0.97, 0.9, 1, 0.42], [0.06, 0.95, 1.25, 2, 0.4], [0.12, 0.97, 0.85, 0, 0.38], [0.505, 0.4, 0.85, 1, 0.38], [0.055, 0.3, 0.9, 3, 0.36], [0.965, 0.24, 0.8, 0, 0.36]]) leuchtpilz(g, w * x, h * y, k, a, q);
    for (let i = 0; i < 18; i++) { const x = z(i * 13) * w, y = z(i * 17) * h; g.globalAlpha = 0.16; circ(g, x, y, 5, "#a6ffe6"); g.globalAlpha = 0.55; circ(g, x, y, 1.5, "#d9fff4"); } g.globalAlpha = 1;
  },
  /* Geisterschiff: unter Wasser. Lichtstrahlen, Blasen, Fische, Anker und eine Truhe */
  geist(g, w, h) {
    fuell(g, w, h, "#12444c", "#0c323d", "#08222d"); g.save(); g.globalCompositeOperation = "lighter"; for (const [x, b, d] of [[0.2, 0.1, 0.16], [0.52, 0.14, 0.1], [0.8, 0.09, 0.2]]) { const q = g.createLinearGradient(0, 0, 0, h * 0.8); q.addColorStop(0, "rgba(70,170,145,.2)"); q.addColorStop(1, "rgba(70,170,145,0)"); g.fillStyle = q; g.beginPath(); g.moveTo(w * x, 0); g.lineTo(w * (x + b), 0); g.lineTo(w * (x + b + d), h * 0.8); g.lineTo(w * (x + d * 0.6), h * 0.8); g.fill(); } g.restore();
    schicht(g, w, h, h * 0.84, 6, "#0c2c33", 1.2); schicht(g, w, h, h * 0.92, 5, "#0a242b", 4);
    const fisch = (x, y, k, s) => { g.save(); g.translate(w * x, h * y); g.scale(k * s, k); g.fillStyle = "#256a6e"; g.beginPath(); g.ellipse(0, 0, 15, 7.5, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(-11, 0); g.lineTo(-23, -8); g.lineTo(-20, 0); g.lineTo(-23, 8); g.fill(); circ(g, 8, -1.6, 1.8, "#c9ffe6"); g.restore(); }; fisch(0.5, 0.13, 0.95, 1); fisch(0.57, 0.2, 0.7, 1); fisch(0.44, 0.22, 0.6, 1); fisch(0.08, 0.13, 0.8, -1); fisch(0.95, 0.12, 0.7, 1);
    g.save(); g.translate(w * 0.505, h * 0.86); g.rotate(0.22); for (const [c, q] of [["#071b21", 11], ["#46706f", 6]]) { g.strokeStyle = c; g.lineWidth = q; g.lineCap = "round"; g.beginPath(); g.moveTo(0, -40); g.lineTo(0, 20); g.moveTo(-13, -26); g.lineTo(13, -26); g.moveTo(-26, 2); g.quadraticCurveTo(-20, 22, 0, 22); g.quadraticCurveTo(20, 22, 26, 2); g.stroke(); g.beginPath(); g.arc(0, -47, 7, 0, 7); g.stroke(); } g.restore();
    g.save(); g.translate(w * 0.085, h * 0.9); g.rotate(-0.1); g.fillStyle = "#071b21"; g.beginPath(); g.roundRect(-25, -23, 50, 39, 6); g.fill(); g.fillStyle = "#5a4636"; g.beginPath(); g.roundRect(-22, -20, 44, 33, 4); g.fill(); g.fillStyle = "#a88a45"; g.fillRect(-22, -7, 44, 4); g.fillRect(-15, -20, 4, 33); g.fillRect(11, -20, 4, 33); circ(g, 0, -4, 4.4, "#d9bd66"); g.restore();
    for (let i = 0; i < 16; i++) { g.strokeStyle = "rgba(170,245,215,.26)"; g.lineWidth = 1.6; g.beginPath(); g.arc(w * (i % 2 ? 0.93 : 0.1) + (z(i * 3) - 0.5) * 46, h * (0.3 + i * 0.034), 2 + z(i) * 4, 0, 7); g.stroke(); }
    g.strokeStyle = "#1a5a52"; g.lineWidth = 6; g.lineCap = "round"; for (const [x, l] of [[0.955, 0.26], [0.925, 0.18], [0.985, 0.2], [0.2, 0.12]]) { g.beginPath(); g.moveTo(w * x, h); g.bezierCurveTo(w * x - 12, h * (1 - l * 0.4), w * x + 12, h * (1 - l * 0.7), w * x - 3, h * (1 - l)); g.stroke(); }
  },
  /* Drachenhöhle: Fels mit Lavaadern, Goldmünzen und ein Drachenei */
  drache(g, w, h) {
    fuell(g, w, h, "#47203a", "#331630", "#1f0c22"); schicht(g, w, h, h * 0.38, 7, "#3a1932", 2); schicht(g, w, h, h * 0.72, 8, "#28102a", 4.4);
    for (let i = 0; i < 26; i++) { const x = z(i) * w, y = z(i * 3) * h; g.fillStyle = i % 2 ? "rgba(150,74,86,.2)" : "rgba(16,4,18,.28)"; g.beginPath(); g.ellipse(x, y, 6 + z(i * 5) * 13, 4 + z(i * 7) * 6, z(i) * 0.8 - 0.4, 0, 7); g.fill(); }
    const adern = [[[0.02, 0], [0.05, 0.18], [0.015, 0.34], [0.05, 0.6], [0.02, 0.8]], [[0.5, 0], [0.47, 0.12], [0.53, 0.24], [0.49, 0.36]], [[0.98, 0], [0.955, 0.13], [0.99, 0.28], [0.96, 0.46]], [[0.15, 1], [0.24, 0.93], [0.36, 0.96], [0.47, 0.9], [0.6, 0.97], [0.66, 1]]]; g.lineCap = g.lineJoin = "round"; for (const [q, c] of [[20, "rgba(255,110,40,.13)"], [9, "#6b1f22"], [4.4, "#e8622a"], [1.6, "#ffd27a"]]) { g.strokeStyle = c; g.lineWidth = q; for (const A of adern) { g.beginPath(); A.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](w * x, h * y)); g.stroke(); } }
    g.save(); g.translate(w * 0.51, h * 0.8); g.rotate(0.12); g.fillStyle = "#1a0a14"; g.beginPath(); g.ellipse(0, 0, 22, 28, 0, 0, 7); g.fill(); g.fillStyle = "#8c3447"; g.beginPath(); g.ellipse(0, 0, 19, 25, 0, 0, 7); g.fill(); g.fillStyle = "#b34a53"; g.beginPath(); g.ellipse(-3, -5, 13, 17, 0, 0, 7); g.fill(); g.fillStyle = "rgba(60,14,34,.45)"; for (const [x, y] of [[-6, -10], [6, -6], [-2, 2], [9, 7], [-10, 8], [2, 14]]) { g.beginPath(); g.arc(x, y, 4.4, 0.2, 2.94); g.fill(); } g.restore();
    for (let i = 0; i < 22; i++) { const l = i < 13, x = w * (l ? 0.03 + z(i * 3) * 0.13 : 0.45 + z(i * 3) * 0.13), y = h * (l ? 0.9 + z(i * 5) * 0.08 : 0.89 + z(i * 5) * 0.07); oval(g, x, y + 1.6, 7, 3.6, z(i) - 0.5, "#6b3a1c"); oval(g, x, y, 6.6, 3.3, z(i) - 0.5, z(i * 7) > 0.5 ? "#d8a544" : "#b9802f"); }
  },
  /* Samurai-Tempel: geharkter Kiesgarten von oben, runde Steine, ein Kirschzweig */
  samurai(g, w, h) {
    fuell(g, w, h, "#3d3058", "#33284c", "#281f3e"); const S = [[0.09, 0.87, 25], [0.515, 0.86, 21], [0.5, 0.17, 17], [0.965, 0.3, 15]]; g.strokeStyle = "rgba(176,156,214,.13)"; g.lineWidth = 3; for (let y = 9; y < h + 20; y += 13) { g.beginPath(); for (let x = -8; x <= w + 8; x += 8) { let e = y; for (const [a, b, r] of S) { const dx = x - w * a, dy = y - h * b, q = Math.exp(-(dx * dx) / (r * r * 3.4)); if (Math.abs(dy) < r * 2.6) e += (dy < 0 ? -1 : 1) * q * r * (1 - Math.abs(dy) / (r * 2.6)); } g[x < 0 ? "moveTo" : "lineTo"](x, e + Math.sin(x * 0.02 + y * 0.01) * 3); } g.stroke(); }
    for (const [a, b, r] of S) { const x = w * a, y = h * b; oval(g, x + 3, y + 5, r * 1.16, r * 0.8, 0, "rgba(14,8,28,.4)"); oval(g, x, y, r * 1.12, r * 0.78, -0.1, "#575070"); oval(g, x - r * 0.18, y - r * 0.18, r * 0.78, r * 0.42, -0.15, "#6f678a"); oval(g, x + r * 0.5, y + r * 0.34, r * 0.36, r * 0.16, 0.2, "#4c6b57"); }
    g.lineCap = "round"; g.strokeStyle = "#241631"; for (const [q, A] of [[7, [0, 0.05, 0.08, 0.04, 0.19, 0.13]], [4.4, [0.09, 0.055, 0.12, 0.13, 0.11, 0.2]], [3.4, [0.14, 0.085, 0.2, 0.05, 0.24, 0.045]]]) { g.lineWidth = q; g.beginPath(); g.moveTo(w * A[0], h * A[1]); g.quadraticCurveTo(w * A[2], h * A[3], w * A[4], h * A[5]); g.stroke(); }
    const bluete = (x, y, r, a) => { for (let i = 0; i < 5; i++) { const q = a + i * 1.257; oval(g, x + Math.cos(q) * r * 0.62, y + Math.sin(q) * r * 0.62, r * 0.6, r * 0.42, q, "#d98aa8"); } circ(g, x, y, r * 0.3, "#8f3f68"); }; for (const [x, y, r] of [[0.03, 0.03, 9], [0.08, 0.075, 10], [0.115, 0.2, 8], [0.12, 0.13, 7], [0.19, 0.13, 9], [0.24, 0.045, 8], [0.16, 0.05, 7]]) bluete(w * x, h * y, r, x * 40);
    for (let i = 0; i < 20; i++) { g.save(); g.translate(z(i * 3) * w, z(i * 7) * h); g.rotate(z(i) * 6); oval(g, 0, 0, 4.6, 2.6, 0, "rgba(226,150,178,.5)"); g.restore(); }
  },
  /* El Dorado: Mosaik am Meeresgrund, Sonnenscheibe in der Mitte, Sand und Münzen darüber */
  gold(g, w, h) {
    fuell(g, w, h, "#0f5a6b", "#0c465e", "#082f49"); const q = 26; for (let y = 0; y < h; y += q) for (let x = (Math.floor(y / q) % 2) * -13; x < w; x += q) { const a = z(x * 0.7 + y * 1.3); g.fillStyle = a > 0.86 ? "rgba(224,165,60,.2)" : a > 0.5 ? "rgba(90,210,205,.07)" : "rgba(3,20,36,.13)"; g.fillRect(x + 1.5, y + 1.5, q - 3, q - 3); }
    const m = w * 0.5, k = h * 0.44, r = Math.min(w, h) * 0.3; g.globalAlpha = 0.2; g.fillStyle = "#e0a53c"; g.beginPath(); for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24, d = i % 2 ? r * 1.02 : r * 1.34; g.lineTo(m + Math.cos(a) * d, k + Math.sin(a) * d); } g.fill(); g.globalAlpha = 0.5; circ(g, m, k, r * 0.94, "#0d4c60"); g.globalAlpha = 0.26; for (const [a, b] of [[0.88, 5], [0.62, 3], [0.3, 4]]) { g.strokeStyle = "#ffd872"; g.lineWidth = b; g.beginPath(); g.arc(m, k, r * a, 0, 7); g.stroke(); } for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; circ(g, m + Math.cos(a) * r * 0.75, k + Math.sin(a) * r * 0.75, r * 0.045, i % 2 ? "#3fd0c0" : "#ffd872"); } g.globalAlpha = 1;
    g.fillStyle = "#b98f56"; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.9); g.quadraticCurveTo(w * 0.16, h * 0.86, w * 0.34, h * 0.95); g.quadraticCurveTo(w * 0.6, h * 1.02, w * 0.8, h * 0.96); g.quadraticCurveTo(w * 0.92, h * 0.92, w, h * 0.95); g.lineTo(w, h); g.fill(); g.fillStyle = "#d3ab6d"; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.94); g.quadraticCurveTo(w * 0.14, h * 0.9, w * 0.27, h); g.fill();
    for (const [x, y, s] of [[0.05, 0.9, 8], [0.12, 0.93, 7], [0.19, 0.905, 6], [0.085, 0.955, 8], [0.95, 0.955, 7], [0.89, 0.97, 6]]) { oval(g, w * x + 1, h * y + 2.4, s, s * 0.66, 0, "rgba(40,22,10,.5)"); oval(g, w * x, h * y, s, s * 0.66, 0, "#e0a53c"); oval(g, w * x, h * y - 1, s * 0.66, s * 0.38, 0, "#ffe08a"); }
    for (const [x, y, s, c] of [[0.035, 0.075, 15, "#e0705a"], [0.955, 0.1, 12, "#e8a24c"]]) { g.save(); g.translate(w * x + 8, h * y); g.rotate(x * 5); g.fillStyle = c; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, d = i % 2 ? s * 0.48 : s; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = c; g.closePath(); g.stroke(); g.fill(); for (let i = 0; i < 5; i++) circ(g, Math.cos(i * 1.257) * s * 0.55, Math.sin(i * 1.257) * s * 0.55, 1.4, "rgba(255,240,210,.8)"); g.restore(); }
    for (let i = 0; i < 16; i++) { const x = z(i * 3 + 5) * w, y = z(i * 7 + 2) * h * 0.86, s = 2 + z(i) * 4; g.strokeStyle = "rgba(190,250,255,.35)"; g.lineWidth = 1.4; g.beginPath(); g.arc(x, y, s, 0, 7); g.stroke(); circ(g, x - s * 0.3, y - s * 0.3, s * 0.22, "rgba(240,255,255,.6)"); }
  },
  /* Rennen: Hier unten wohnt der Wurm */
  rennen(g, w, h) {
    fuell(g, w, h, "#2b3568", "#212a58", "#171d42"); schicht(g, w, h, h * 0.34, 6, "#252e60", 1.5); schicht(g, w, h, h * 0.72, 7, "#1b2350", 3.8);
    for (let i = 0; i < 30; i++) oval(g, z(i) * w, z(i * 3) * h, 4 + z(i * 5) * 9, 3 + z(i * 7) * 4, z(i) * 0.8, i % 2 ? "rgba(130,146,214,.2)" : "rgba(8,12,38,.26)");
    const gang = () => { g.beginPath(); g.moveTo(-20, h * 0.18); g.bezierCurveTo(w * 0.24, h * 0.02, w * 0.38, h * 0.2, w * 0.47, h * 0.42); g.bezierCurveTo(w * 0.56, h * 0.7, w * 0.5, h * 0.96, w * 0.1, h * 0.9); g.stroke(); g.beginPath(); g.moveTo(w * 0.48, h * 0.44); g.bezierCurveTo(w * 0.6, h * 0.12, w * 0.84, h * 0.02, w + 20, h * 0.12); g.stroke(); }; g.lineCap = "round"; for (const [q, c] of [[36, "#323e76"], [28, "#10142f"]]) { g.lineWidth = q; g.strokeStyle = c; gang(); }
    // Wurm schaut aus dem Gang
    g.save(); g.translate(w * 0.488, h * 0.34); g.lineWidth = 21; g.strokeStyle = "#6f2f72"; const leib = () => { g.beginPath(); g.moveTo(w * 0.03, h * 0.28); g.quadraticCurveTo(w * 0.035, h * 0.12, 0, 0); g.stroke(); }; leib(); g.lineWidth = 16; g.strokeStyle = "#a1509b"; leib(); g.strokeStyle = "#7d3a7c"; g.lineWidth = 2.4; for (const q of [0.07, 0.12, 0.17]) { g.beginPath(); g.moveTo(w * 0.03 * q / 0.17 - 8, h * q + 2); g.quadraticCurveTo(w * 0.03 * q / 0.17, h * q + 6, w * 0.03 * q / 0.17 + 8, h * q - 1); g.stroke(); } for (const [x, r] of [[-5, 5.4], [5, 4.8]]) { circ(g, x, -3, r, "#e8e2f0"); circ(g, x + 1, -2, r * 0.46, "#17202b"); } g.restore();
  },
};

/* An das Element hängen: zeichnet sofort und bei jeder Größenänderung. Rückgabe = aufräumen */
export function starteFeld(canvas, id) {
  const malen = () => {
    const r = canvas.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height); if (w < 40 || h < 40) return;
    const d = Math.min(2, devicePixelRatio || 1); canvas.width = w * d; canvas.height = h * d; const g = canvas.getContext("2d"); g.scale(d, d); g.lineJoin = "round"; (MALEN[id] || MALEN.bad)(g, w, h);
    const s = g.createLinearGradient(0, 0, 0, 20); s.addColorStop(0, "rgba(10,8,30,.42)"); s.addColorStop(1, "rgba(10,8,30,0)"); g.fillStyle = s; g.fillRect(0, 0, w, 20);      // Kante: hier endet das Spielfeld
  };
  const ro = new ResizeObserver(malen); ro.observe(canvas); return () => { ro.disconnect(); canvas.width = canvas.height = 0; };
}
