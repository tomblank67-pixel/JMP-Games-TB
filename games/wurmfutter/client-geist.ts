// @ts-nocheck – Zeichen-Code (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { blatt, hauch, z } from "./client-orte";
import { SIM } from "./logic";

/*
 * Geisterschiff im Nachtsturm. Himmel und Schiff liegen einmal vorgezeichnet da, bewegt sind nur Meer,
 * Laternen, Regen und die Riesenwelle. K = Zugriff auf die Bühne wie in client-orte.ts.
 */
const { circ, oval, clamp } = FIGUR;
const T = "#071417", GLUT = "120,255,190";
export function geisterschiff(K) {
  let fern = null, schiff = null, lampen = [], augen = [], blitz = 0;
  const S0 = 300, B = 40;                                      // hier beginnt der Rumpf / Wasserlinie
  const gross = () => K.W > 2000;
  const masten = () => (gross() ? [[695, -430], [965, -400], [1250, -470], [1535, -400], [1805, -430]] : [[612, -400], [850, -470], [1088, -400]]);
  const rahen = () => K.MAP.plats.filter((p) => p.x0 > S0 + 100 && p.x1 < K.W - S0 - 100);
  /* Woran bleibt Farbe hängen? Reling, Kajüten und Segel, nicht am Himmel */
  const innen = (x, y) => x > S0 + 10 && x < K.W - S0 - 10 && (y > -52 || (x < S0 + 170 || x > K.W - S0 - 170) && y > -106 || rahen().some((p) => p.y < -200 && x > p.x0 + 14 && x < p.x1 - 14 && y > p.y + 14 && y < p.y + 84));

  function bauFern() {
    fern = blatt(1700, 1100, 0.8); const { g, w, h } = fern, sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, "#050b14"); sky.addColorStop(0.5, "#0d2530"); sky.addColorStop(0.82, "#1f5a58"); sky.addColorStop(1, "#3b8a78"); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const mx = 850, my = 560; hauch(g, mx, my, 440, 400, 0, "150,255,205", 0.42); circ(g, mx, my, 122, "#dcf7dd"); for (const [x, y, q] of [[-40, -30, 22], [34, 24, 30], [-20, 54, 15], [60, -46, 12], [-76, 22, 10]]) circ(g, mx + x, my + y, q, "#b7dfc4");
    // Sturmwolken: Haufen aus Kreisen, oben dunkel, zum Mond hin mit hellem Rand
    for (let i = 0; i < 26; i++) { const x = z(i * 3.7) * w, y = 60 + z(i * 5.1) * 560, q = 46 + z(i * 7) * 66, nah = Math.max(0, 1 - Math.hypot(x - mx, y - my) / 480); if (nah > 0.72) continue; for (const [d, c] of [[-4, `rgba(120,200,180,${(0.1 + nah * 0.4).toFixed(2)})`], [0, i % 2 ? "rgba(9,22,31,.93)" : "rgba(13,31,41,.93)"]]) { g.fillStyle = c; g.beginPath(); for (let k = 0; k < 6; k++) { const a = x + (k - 2.5) * q * 0.72, r = q * (0.5 + z(i * 9 + k) * 0.42); g.moveTo(a + r, y + d); g.ellipse(a, y + d - r * 0.18, r, r * 0.56, 0, 0, 7); } g.fill(); } }
    g.fillStyle = "rgba(9,22,31,.9)"; g.beginPath(); g.ellipse(mx - 92, my + 52, 150, 21, -0.05, 0, 7); g.ellipse(mx + 66, my - 40, 120, 14, 0.04, 0, 7); g.fill();
    // zweites Schiff am Horizont
    g.save(); g.translate(1230, 905); g.scale(0.82, 0.82); g.fillStyle = "#123a40"; g.beginPath(); g.moveTo(-120, -20); g.quadraticCurveTo(-60, 0, 80, -6); g.lineTo(134, -32); g.lineTo(108, 34); g.lineTo(-92, 34); g.fill(); for (const [x, e] of [[-62, 150], [2, 184], [62, 140]]) { g.fillRect(x - 3, -e, 6, e); g.beginPath(); g.moveTo(x - 32, -e + 14); g.quadraticCurveTo(x + 9, -e + 50, x - 27, -e + 86); g.lineTo(x - 8, -e + 76); g.lineTo(x + 6, -e + 92); g.lineTo(x + 29, -e + 80); g.quadraticCurveTo(x + 44, -e + 48, x + 32, -e + 14); g.fill(); } hauch(g, -84, -8, 30, 24, 0, GLUT, 0.8); hauch(g, 96, -22, 30, 24, 0, GLUT, 0.8); g.restore();
  }
  /* Zerfetztes Segel unter einer Rah */
  function segel(g, x0, x1, y, h, n) {
    const w = x1 - x0, q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, "#4b7470"); q.addColorStop(0.6, "#35585a"); q.addColorStop(1, "#21414a"); const N = 8;
    const umriss = () => { g.beginPath(); g.moveTo(x0 + 6, y); g.quadraticCurveTo(x0 + w * 0.03 - 9, y + h * 0.5, x0 + w * 0.07, y + h * (0.8 + z(n) * 0.2)); for (let i = 1; i <= N; i++) { const a = x0 + w * (0.07 + 0.86 * i / N), e = y + h * (i % 2 ? 0.62 + z(n + i) * 0.2 : 0.86 + z(n * 3 + i) * 0.22); g.lineTo(a, e); } g.quadraticCurveTo(x1 - w * 0.03 + 9, y + h * 0.5, x1 - 6, y); g.closePath(); };
    g.fillStyle = T; g.save(); g.translate(0, 2); umriss(); g.lineWidth = 6; g.lineJoin = "round"; g.strokeStyle = T; g.stroke(); g.restore(); g.save(); umriss(); g.clip(); g.fillStyle = q; g.fillRect(x0 - 20, y, w + 40, h * 1.3);
    g.strokeStyle = "rgba(10,32,38,.34)"; g.lineWidth = 2; g.beginPath(); for (let k = 1; k < 5; k++) { g.moveTo(x0 + w * k / 5, y); g.quadraticCurveTo(x0 + w * k / 5 + (k - 2.5) * 4, y + h * 0.5, x0 + w * k / 5, y + h * 1.2); } g.stroke(); g.fillStyle = "rgba(170,230,205,.16)"; g.beginPath(); g.ellipse(x0 + w * 0.3, y + h * 0.36, w * 0.13, h * 0.4, 0.1, 0, 7); g.fill(); g.restore();
    for (let k = 0; k < 4; k++) { const x = x0 + w * (0.18 + 0.66 * z(n * 5 + k)), e = y + h * (0.2 + 0.42 * z(n * 7 + k)), r = 5 + z(n + k * 3) * 8; g.fillStyle = "#12313a"; g.beginPath(); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28, s = r * (0.65 + z(n + k + i) * 0.7); g.lineTo(x + Math.cos(a) * s, e + Math.sin(a) * s * 1.35); } g.fill(); }
  }
  /* Knochenmann am Steuerrad, Hut mit Feder */
  function steuermann(g, x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, 1); const K1 = "#a9cdb6", K2 = "#5f8a7e";
    g.fillStyle = "#1a3a40"; g.beginPath(); g.moveTo(-26, 0); g.quadraticCurveTo(-21, -46, -13, -61); g.lineTo(13, -61); g.quadraticCurveTo(19, -34, 20, 0); g.lineTo(9, -7); g.lineTo(1, 0); g.lineTo(-9, -8); g.fill(); g.fillStyle = "#6b2433"; g.fillRect(-16, -34, 33, 7); g.strokeStyle = K2; g.lineWidth = 2.4; for (const e of [-55, -48, -41]) { g.beginPath(); g.moveTo(-6, e); g.lineTo(10, e); g.stroke(); }
    circ(g, 3, -74, 12.5, K1); g.fillStyle = K1; g.fillRect(-2, -68, 13, 9); oval(g, 0, -75, 3.4, 4, 0, T); oval(g, 9, -75, 3.2, 4, 0, T); g.fillStyle = T; g.fillRect(2, -62, 1.5, 4); g.fillRect(6, -62, 1.5, 4); g.fillStyle = "#122c33"; g.beginPath(); g.moveTo(-19, -82); g.quadraticCurveTo(2, -90, 25, -82); g.quadraticCurveTo(16, -104, 2, -98); g.quadraticCurveTo(-10, -106, -19, -82); g.fill(); g.strokeStyle = "#8d3346"; g.lineWidth = 4; g.lineCap = "round"; g.beginPath(); g.moveTo(-10, -92); g.quadraticCurveTo(-26, -112, -34, -98); g.stroke();
    g.strokeStyle = "#1a3a40"; g.lineWidth = 8; g.beginPath(); g.moveTo(8, -54); g.quadraticCurveTo(20, -44, 32, -48); g.stroke(); circ(g, 34, -49, 4.4, K1);
    g.translate(44, -36); g.strokeStyle = T; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 19, 0, 7); g.stroke(); g.strokeStyle = "#6e5a45"; g.lineWidth = 5; g.stroke(); g.lineWidth = 3.4; for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 28, Math.sin(a) * 28); g.stroke(); } circ(g, 0, 0, 5, "#a08763"); g.fillStyle = "#3c2f2a"; g.fillRect(-4, 20, 8, 17); g.restore(); augen.push([x, y - 75], [x + 9 * s, y - 75]);
  }
  /* Kajüte unter einem Achterdeck: Bretterwand, Fenster mit grünem Licht */
  function kajuete(g, p, tief, n) {
    const { x0, x1, y } = p, w = x1 - x0; g.fillStyle = "#17313a"; g.fillRect(x0, y, w, tief - y); g.fillStyle = "#1f414a"; for (let e = y + 14, i = 0; e < tief - 4; e += 17, i++) g.fillRect(x0 + 3, e + 2, w - 6, 13); g.fillStyle = "rgba(6,18,22,.5)"; for (let i = 0; i < w / 26; i++) g.fillRect(x0 + z(n + i) * w, y + 16 + Math.floor(z(n * 3 + i) * (tief - y - 20) / 17) * 17, 2, 13);
    g.fillStyle = "#2f5960"; for (const x of [x0, x1 - 10]) g.fillRect(x, y, 10, tief - y); const c = Math.max(1, Math.round((w - 60) / 62));
    for (let i = 0; i < c; i++) { const x = x0 + w * (i + 1) / (c + 1), e = (y + tief) / 2 + 9; hauch(g, x, e, 58, 50, 0, GLUT, 0.5); g.fillStyle = T; g.beginPath(); g.roundRect(x - 18, e - 25, 36, 43, [18, 18, 3, 3]); g.fill(); g.fillStyle = "#8ff0c0"; g.beginPath(); g.roundRect(x - 14, e - 21, 28, 35, [14, 14, 2, 2]); g.fill(); g.fillStyle = "#d8ffe2"; g.beginPath(); g.ellipse(x, e, 8, 12, 0, 0, 7); g.fill(); g.strokeStyle = T; g.lineWidth = 3; g.beginPath(); g.moveTo(x, e - 21); g.lineTo(x, e + 14); g.moveTo(x - 14, e - 4); g.lineTo(x + 14, e - 4); g.stroke(); }
  }
  function bauSchiff() {
    const W = K.W, S = gross() ? 1.25 : 1.6, M = masten(), R = rahen(); schiff = blatt(W + 120, 800, S); const { g } = schiff; g.translate(60, 790); lampen = []; augen = []; g.lineCap = "round";
    // Wanten: Strickleitern vom Deck zu den Mastspitzen
    g.strokeStyle = "#0c2228"; for (const [x, t] of M) for (const s of [-1, 1]) { const u = x + s * (gross() ? 108 : 122); g.lineWidth = 3; for (const q of [0, 26]) { g.beginPath(); g.moveTo(u - s * q, 0); g.lineTo(x + s * 5, t + 78); g.stroke(); } g.lineWidth = 2; for (let k = 1; k < 13; k++) { const e = k / 15, a = u + (x + s * 5 - u) * e, b = u - s * 26 + (x + s * 5 - u + s * 26) * e, h = (t + 78) * e; g.beginPath(); g.moveTo(a, h); g.lineTo(b, h); g.stroke(); } }
    // Taue zwischen den Masten und zu Bug und Heck
    g.lineWidth = 2.4; const K0 = [[S0 + 14, -40], ...M.map(([x, t]) => [x, t + 20]), [W - S0 - 14, -40]]; for (let i = 1; i < K0.length; i++) { const [a, b] = K0[i - 1], [c, d] = K0[i]; g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c) / 2, Math.max(b, d) + 6, c, d); g.stroke(); }
    for (const [x, t] of M) { for (const [q, c] of [[13, T], [10, "#2b4a4c"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - q, 0); g.lineTo(x - q * 0.55, t); g.lineTo(x + q * 0.55, t); g.lineTo(x + q, 0); g.fill(); } g.fillStyle = "#4b7571"; g.beginPath(); g.moveTo(x - 9, 0); g.lineTo(x - 5, t); g.lineTo(x - 2, t); g.lineTo(x - 4, 0); g.fill(); g.fillStyle = "#14292e"; for (let e = -34; e > t + 30; e -= 74) g.fillRect(x - 11, e, 22, 7); }
    R.forEach((p, i) => { if (p.y < -200 && p.y > -300) segel(g, p.x0 + 8, p.x1 - 8, p.y + 8, 92, i * 3 + 2); });
    M.forEach(([x, t], i) => { if (!R.some((p) => p.y < -300 && x > p.x0 && x < p.x1)) segel(g, x - 58, x + 58, t + 14, 86, i * 5 + 40); });
    // Mastkörbe hängen unter ihrer Plattform
    for (const p of R) if (p.y < -300) { const m = (p.x0 + p.x1) / 2, w = p.x1 - p.x0; g.fillStyle = T; g.beginPath(); g.moveTo(p.x0 + 2, p.y); g.lineTo(p.x1 - 2, p.y); g.lineTo(m + w * 0.3, p.y + 40); g.lineTo(m - w * 0.3, p.y + 40); g.fill(); g.fillStyle = "#2f5254"; g.beginPath(); g.moveTo(p.x0 + 6, p.y); g.lineTo(p.x1 - 6, p.y); g.lineTo(m + w * 0.27, p.y + 36); g.lineTo(m - w * 0.27, p.y + 36); g.fill(); g.strokeStyle = "#14292e"; g.lineWidth = 2.4; g.beginPath(); for (let k = 1; k < 7; k++) { g.moveTo(p.x0 + w * k / 7, p.y); g.lineTo(m + (k / 7 - 0.5) * w * 0.56, p.y + 36); } g.stroke(); }
    // Reling mit Kanonen dahinter
    g.fillStyle = "#0b1d22"; g.fillRect(S0, -38, W - 2 * S0, 38); g.fillStyle = "#1b3a41"; g.fillRect(S0, -46, W - 2 * S0, 9); g.fillStyle = "#3a6664"; g.fillRect(S0, -46, W - 2 * S0, 3); for (let x = S0 + 20; x < W - S0 - 10; x += 42) { g.fillStyle = "#1b3a41"; g.fillRect(x - 5, -38, 10, 38); g.fillStyle = "#2f5558"; g.fillRect(x - 5, -38, 3, 38); }
    K.MAP.plats.filter((p) => !R.includes(p)).sort((a, b) => a.y - b.y).forEach((p, i) => kajuete(g, p, p.y < -150 ? -108 : 0, i * 11 + 3));
    const oben = K.MAP.plats.filter((p) => !R.includes(p)).sort((a, b) => a.y - b.y)[0]; steuermann(g, oben.x0 + 46, oben.y, 1);
    // Laternen: an den Masten und an den Kajüten
    for (const [x] of M) lampen.push([x + (x < W / 2 ? 19 : -19), -72]); for (const p of K.MAP.plats) if (!R.includes(p)) lampen.push([p.x0 < W / 2 ? p.x1 + 12 : p.x0 - 12, p.y + 26]);
  }
  /* Eine Meeresschicht: Oberkante aus zwei Wellen */
  function see(g, l, r, y, hub, c, time, tempo, n, tief) { g.fillStyle = c; g.beginPath(); g.moveTo(l, tief); for (let x = Math.floor(l / 24) * 24; x <= r + 24; x += 24) g.lineTo(x, y + Math.sin(x * 0.011 + time * tempo + n) * hub + Math.sin(x * 0.027 - time * tempo * 0.7 + n) * hub * 0.45); g.lineTo(r + 24, tief); g.fill(); }
  function back(g, v, time) {
    if (!fern) { bauFern(); bauSchiff(); } const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, o = v.x - W / 2, b = v.y + v.h;
    const f = Math.max(1, (v.w + 40) / 1300, (v.h + 40) / 1000), y0 = -960 * f + 24 + b * 0.12; g.fillStyle = "#050b14"; g.fillRect(l, v.y, v.w, v.h); g.drawImage(fern.c, W / 2 + o * 0.86 - fern.w * f / 2, y0, fern.w * f, fern.h * f);
    if (blitz > 0) { g.fillStyle = `rgba(200,255,235,${(blitz > 0.7 || blitz < 0.45 ? blitz * 0.3 : 0.04).toFixed(3)})`; g.fillRect(l, v.y, v.w, v.h); const n = Math.floor(o * 0.01) + 3; g.strokeStyle = `rgba(225,255,240,${blitz.toFixed(2)})`; g.lineWidth = 4 * blitz; g.beginPath(); let x = v.x + v.w * 0.22, y = v.y; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (z(n + k * 3) - 0.55) * 60; y += (-130 - v.y) / 8; g.lineTo(x, y); } g.stroke(); blitz = Math.max(0, blitz - 0.03); }
    see(g, l, r, -92, 9, "#1c5555", time, 0.5, 1 + o * 0.004, b + 20); see(g, l, r, -56, 12, "#17464b", time, 0.7, 3 + o * 0.002, b + 20); see(g, l, r, -14, 13, "#113840", time, 0.95, 5, b + 20);
    g.drawImage(schiff.c, -60, -790, schiff.w, schiff.h);
    for (const [x, y] of augen) if (x > l - 9 && x < r + 9) { const a = 0.55 + 0.4 * Math.sin(time * 1.7); circ(g, x, y, 5.5, `rgba(${GLUT},${(a * 0.4).toFixed(2)})`); circ(g, x, y, 2, "#dcffe9"); }
    for (const [x, y] of lampen) if (x > l - 90 && x < r + 90) { const s = Math.sin(time * 1.4 + x * 0.02) * 0.16; g.save(); g.translate(x, y - 18); g.rotate(s); hauch(g, 0, 22, 66, 66, 0, GLUT, 0.5 + 0.06 * Math.sin(time * 9 + x)); g.strokeStyle = T; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 9); g.stroke(); g.fillStyle = T; g.beginPath(); g.roundRect(-9, 8, 18, 25, 5); g.fill(); g.fillStyle = "#7df0b6"; g.fillRect(-6, 13, 12, 15); oval(g, 0, 21, 3.4, 6, 0, "#efffef"); g.restore(); }
    K.wand(g, v);
  }
  function rah(g, p) {
    const w = p.x1 - p.x0, eng = p.y < -300; g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 8, p.y - 4, w + 16, 21, 9); g.fill(); g.fillStyle = "#6d5a48"; g.beginPath(); g.roundRect(p.x0 - 5, p.y - 2, w + 10, 16, 7); g.fill(); g.fillStyle = "#4c4039"; g.beginPath(); g.roundRect(p.x0 - 3, p.y + 7, w + 6, 6, 4); g.fill();
    g.fillStyle = "#c9e6c4"; g.beginPath(); g.roundRect(p.x0 - 5, p.y - 4, w + 10, 5, 2.5); g.fill(); g.strokeStyle = "#d8cfa6"; g.lineWidth = 2.6; if (!eng) for (let x = p.x0 + 16; x < p.x1 - 8; x += 40) { g.beginPath(); for (const q of [0, 5]) { g.moveTo(x + q, p.y + 1); g.lineTo(x + q - 2, p.y + 13); } g.stroke(); }
  }
  /* Beiboot: außen spitz, innen Bänke. Man steht auf der Höhe des Bootsrands */
  function boot(g, a, b, s) {
    const m = (a + b) / 2; g.save(); g.translate(m, 0); g.scale(s, 1); const h = (b - a) / 2; const form = (d) => { g.beginPath(); g.moveTo(-h - 6 - d, -9 - d); g.quadraticCurveTo(-h * 0.86 - d, 38 + d, -h * 0.5, 58 + d); g.lineTo(h * 0.72, 58 + d); g.quadraticCurveTo(h + 4 + d, 40, h + 2 + d, -4 - d); g.lineTo(-h * 0.8, -3 - d); g.closePath(); g.fill(); };
    g.fillStyle = T; form(3); g.fillStyle = "#6b4d3c"; form(0); g.strokeStyle = "#4a352c"; g.lineWidth = 3; for (const e of [14, 28]) { g.beginPath(); g.moveTo(-h * 0.92, e - 2); g.quadraticCurveTo(0, e + 9, h * 0.98, e - 1); g.stroke(); } g.fillStyle = "#a5764f"; g.beginPath(); g.moveTo(-h - 6, -9); g.quadraticCurveTo(-h * 0.86, -1, -h * 0.7, -3); g.lineTo(h + 2, -3); g.lineTo(h + 1, 6); g.lineTo(-h * 0.8, 7); g.closePath(); g.fill(); g.fillStyle = "#e6d2a2"; g.fillRect(-h * 0.84, -4, h * 1.86, 4);
    g.strokeStyle = "#8c7a55"; g.lineWidth = 5; g.beginPath(); g.moveTo(-h * 0.2, 3); g.lineTo(-h * 0.62, 66); g.stroke(); circ(g, -h * 0.2, 5, 4.5, "#d8cfa6"); g.restore();
  }
  function deck(g, v, time, tk = 0) {
    const Z = SIM.WOGE, W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, e = W - S0; see(g, l, r, 24, 7, "#0d2d35", time, 1.1, 2, b + 20);
    for (const [a, c, s] of [[48, 232, 1], [W - 232, W - 48, -1]]) if (c > l - 20 && a < r + 20) { g.strokeStyle = "#8c8262"; g.lineWidth = 3; const q = s > 0 ? S0 + 4 : e - 4, i = s > 0 ? c - 6 : a + 6; g.beginPath(); g.moveTo(i, 2); g.quadraticCurveTo((i + q) / 2, 26, q, 6); g.stroke(); boot(g, a, c, s); }
    // Rumpf: dunkle Planken, Kanonenluken, Muscheln an der Wasserlinie
    g.fillStyle = T; g.beginPath(); g.moveTo(S0 - 4, -5); g.lineTo(e + 4, -5); g.quadraticCurveTo(e - 6, 60, e - 34, b + 30); g.lineTo(S0 + 34, b + 30); g.quadraticCurveTo(S0 + 6, 60, S0 - 4, -5); g.fill();
    g.save(); g.beginPath(); g.moveTo(S0, -3); g.lineTo(e, -3); g.quadraticCurveTo(e - 10, 60, e - 38, b + 30); g.lineTo(S0 + 38, b + 30); g.quadraticCurveTo(S0 + 10, 60, S0, -3); g.clip();
    g.fillStyle = "#243c40"; g.fillRect(Math.max(l, S0), -4, Math.min(r, e) - Math.max(l, S0), b + 24); for (let k = 0; k < 4; k++) { const y = 17 + k * 21; g.fillStyle = k % 2 ? "#2b484a" : "#304f50"; g.fillRect(S0, y, e - S0, 18); g.fillStyle = "rgba(6,18,22,.55)"; for (let x = Math.floor(Math.max(l, S0) / 130) * 130 + (k % 2) * 65; x < Math.min(r, e); x += 130) g.fillRect(x, y, 3, 18); }
    g.fillStyle = "#87714f"; g.fillRect(S0, -4, e - S0, 18); g.fillStyle = "#d9d2a4"; g.fillRect(S0, -4, e - S0, 5); g.fillStyle = "#5d4d3a"; for (let x = Math.floor(Math.max(l, S0) / 58) * 58; x < Math.min(r, e); x += 58) g.fillRect(x, 1, 3, 13); g.restore();
    for (const p of K.MAP.solids) { const w = p.x1 - p.x0, h = -p.y, m = (p.x0 + p.x1) / 2; if (p.x1 < l || p.x0 > r) continue; g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 2, p.y - 2, w + 4, h + 3, 4); g.fill(); g.fillStyle = "#7a5b41"; g.beginPath(); g.roundRect(p.x0 + 1, p.y + 1, w - 2, h - 2, 3); g.fill(); g.fillStyle = "#5e4433"; for (const q of [0.27, 0.5, 0.73]) g.fillRect(p.x0 + 2, p.y + h * q, w - 4, 2.4); g.fillStyle = "#a17c55"; g.fillRect(p.x0 + 1, p.y + 1, 9, h - 2); g.fillRect(p.x1 - 10, p.y + 1, 9, h - 2); g.fillStyle = "#e2d3a0"; g.fillRect(p.x0, p.y, w, 5); circ(g, m, p.y + 23, 8.5, "#d5e8d2"); g.fillStyle = "#d5e8d2"; g.fillRect(m - 5, p.y + 28, 10, 7); circ(g, m - 3.2, p.y + 23, 2.4, "#3a2b22"); circ(g, m + 3.2, p.y + 23, 2.4, "#3a2b22"); }
    for (const p of K.MAP.plats) if (p.x1 > l - 20 && p.x0 < r + 20) rah(g, p);
    glocke(g, time, tk % Z.per > Z.per - Z.warn); K.boden(g, v);
  }
  function front(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h; see(g, l, r, B, 5, "rgba(42,120,112,.95)", time, 1.5, 0, b + 20); see(g, l, r, B + 5, 5, "#10414a", time, 1.5, 0, b + 20); see(g, l, r, B + 34, 7, "#0b303a", time, 1.2, 4, b + 20);
    g.strokeStyle = "rgba(150,240,205,.25)"; g.lineWidth = 2; g.lineCap = "round"; for (let k = Math.floor(l / 90); k * 90 < r; k++) { const x = k * 90 + z(k) * 60 + Math.sin(time + k) * 9, y = B + 18 + z(k * 3) * 44; g.beginPath(); g.moveTo(x - 13, y); g.quadraticCurveTo(x, y - 5, x + 13, y); g.stroke(); }
    // Regen, schräg und dünn
    g.strokeStyle = "rgba(190,235,225,.2)"; g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i < 46; i++) { const q = (z(i * 3.3) + time * (1.5 + z(i) * 0.5)) % 1, x = l + ((z(i * 7.1) * v.w * 1.3 - q * v.h * 0.24) % (v.w * 1.1) + v.w * 1.1) % (v.w * 1.1), y = v.y + q * v.h; g.moveTo(x, y); g.lineTo(x - 7, y + 29); } g.stroke();
  }
  /* Schiffsglocke auf dem rechten Achterdeck, schwingt beim Läuten */
  function glocke(g, time, an) {
    const p = K.MAP.plats[1], x = (p.x0 + p.x1) / 2, y = p.y, a = an ? Math.sin(time * 17) * 0.55 : Math.sin(time * 1.3) * 0.05; g.lineCap = g.lineJoin = "round"; for (const [c, q] of [[T, 11], ["#5d4a3c", 6]]) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); g.moveTo(x - 24, y); g.lineTo(x - 24, y - 76); g.lineTo(x + 24, y - 76); g.lineTo(x + 24, y); g.stroke(); }
    if (an) hauch(g, x, y - 50, 74, 74, 0, "255,214,110", 0.55); g.save(); g.translate(x, y - 74); g.rotate(a); const form = () => { g.beginPath(); g.moveTo(-6, 5); g.quadraticCurveTo(-13, 10, -13, 27); g.lineTo(-19, 38); g.lineTo(19, 38); g.lineTo(13, 27); g.quadraticCurveTo(13, 10, 6, 5); g.closePath(); }; circ(g, Math.sin(time * 17 - 1) * (an ? 7 : 0), 41, 5.5, T); form(); g.strokeStyle = T; g.lineWidth = 5; g.stroke(); g.fillStyle = an ? "#ffd25e" : "#c79a45"; g.fill(); g.fillStyle = "rgba(255,248,205,.6)"; g.beginPath(); g.ellipse(-6, 21, 2.6, 10, 0.12, 0, 7); g.fill(); g.fillStyle = "rgba(90,52,20,.5)"; g.fillRect(-15, 29, 30, 2.4); g.restore();
  }
  /* Die Riesenwelle. tk = Zeit in Schritten mit Nachkommastelle. Beim Läuten türmt sie sich schon draußen auf.
     vorn = zweiter Durchgang über den Figuren: dünner Wasserschleier und Schaum, damit man sich darin noch sieht */
  function woge(g, v, time, tk, vorn) {
    const Z = SIM.WOGE, W = K.W, p = tk % Z.per, q = SIM.woge(tk, W); let d, x, k = 1; if (q) { d = q.d; x = q.x; } else if (p > Z.per - Z.warn) { const e = 1 - (Z.per - p) / Z.warn; d = Math.floor(tk / Z.per) % 2 ? -1 : 1; x = d > 0 ? -120 - (1 - e) * 150 : W + 120 + (1 - e) * 150; k = 0.35 + 0.65 * e; } else return;
    if (x < v.x - v.w / 2 - 460 || x > v.x + v.w / 2 + 460) return;
    g.save(); g.translate(x, 0); g.scale(d, k); const s = Math.sin(time * 9) * 3, H = 100 + s;
    const koerper = () => { g.beginPath(); g.moveTo(-430, B + 8); g.quadraticCurveTo(-210, B - 6, -128, -H * 0.62); g.quadraticCurveTo(-82, -H - 8, -14, -H); g.quadraticCurveTo(30, -H + 6, 34, -H * 0.62); g.quadraticCurveTo(18, -H * 0.78, 2, -H * 0.6); g.quadraticCurveTo(-22, -H * 0.3, 14, B + 8); g.closePath(); };
    const q1 = g.createLinearGradient(0, -H, 0, B); q1.addColorStop(0, "rgba(120,232,206,.94)"); q1.addColorStop(0.45, "rgba(40,140,138,.86)"); q1.addColorStop(1, "rgba(14,76,88,.9)"); koerper(); if (vorn) g.globalAlpha = 0.34; else { g.lineJoin = "round"; g.strokeStyle = T; g.lineWidth = 5; g.stroke(); } g.fillStyle = q1; g.fill(); g.globalAlpha = 1;
    if (!vorn) { g.restore(); return; }
    g.save(); koerper(); g.clip(); g.strokeStyle = "rgba(200,255,236,.4)"; g.lineWidth = 4; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(-250 + i * 46, B + 8); g.quadraticCurveTo(-120 + i * 24, -H * 0.4, -60 + i * 16, -H * (0.86 - i * 0.05)); g.stroke(); } g.restore();
    // Schaumkrone und Gischt
    g.fillStyle = "#eafff5"; g.beginPath(); for (let i = 0; i < 13; i++) { const u = i / 12, a = -104 + u * 138, e = -H * (0.86 + 0.18 * Math.sin(u * 3.1)) + (u > 0.85 ? (u - 0.85) * 210 : 0), R = 7 + 5 * z(i * 3 + Math.floor(time * 11)); g.moveTo(a + R, e); g.arc(a, e, R, 0, 7); } g.fill(); for (let i = 0; i < 16; i++) { const t = (time * 2.2 + z(i * 5)) % 1; g.globalAlpha = 1 - t; circ(g, 16 + t * 66 * z(i * 3) - 40 * z(i), -H * (0.96 - 0.5 * z(i * 9)) - Math.sin(t * 3.14) * 34 + t * 60, 2 + z(i * 2) * 4, "#eafff5"); } g.globalAlpha = 1;
    g.fillStyle = "#eafff5"; for (let i = 0; i < 9; i++) { const a = 14 + z(i * 7 + Math.floor(time * 12)) * 26 - i * 9; circ(g, a, -4 - z(i * 3 + Math.floor(time * 12)) * 13, 7 + z(i) * 7, "rgba(234,255,245,.9)"); } g.restore();
  }
  return { back, deck, front, woge, innen, blitz: () => { blitz = 1; }, frei() { for (const b of [fern, schiff]) if (b) b.c.width = 0; fern = schiff = null; } };
}
