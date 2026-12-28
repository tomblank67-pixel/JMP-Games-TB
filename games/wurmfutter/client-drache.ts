// @ts-nocheck – Zeichen-Code (Farben = Bildinhalt)
import { FIGUR } from "./client-figur";
import { blatt, hauch, z } from "./client-orte";
import { SIM } from "./logic";

/*
 * Drachenhöhle: Der Drache liegt hinter dem Goldberg und schläft. Mit jedem Kill wird er unruhiger, dann hebt er
 * den Kopf auf die Höhe der Etage, die gleich brennt. Höhle und Drachenleib sind vorgezeichnet, der Kopf ist lebendig.
 */
const { circ, oval, clamp } = FIGUR;
const T = "#1a0a14", GLUT = "255,140,50";
const HOCH = [-168, -226, -330], RUHE = -172;                 // Kopfhöhe je Etage
const BAND = [[8, -96], [-104, -200], [-210, -322]];        // Feuerband je Etage: Unterkante, Oberkante
export function drachenhoehle(K) {
  let fern = null, leib = null, kopf = { y: RUHE, auf: 0, maul: 0 };
  const lava = () => K.MAP.pits;
  const innen = (x, y) => y > -150 && lava().every(([a, b]) => x < a - 14 || x > b + 14);

  function zapfen(g, x, y, b, h, c, c2) { g.fillStyle = c; g.beginPath(); g.moveTo(x - b, y); g.quadraticCurveTo(x - b * 0.4, y + h * 0.35, x, y + h); g.quadraticCurveTo(x + b * 0.45, y + h * 0.3, x + b, y); g.fill(); g.fillStyle = c2; g.beginPath(); g.moveTo(x + b * 0.2, y); g.quadraticCurveTo(x + b * 0.2, y + h * 0.4, x, y + h); g.quadraticCurveTo(x + b * 0.45, y + h * 0.3, x + b, y); g.fill(); }
  function bauFern() {
    fern = blatt(1700, 1000, 0.8); const { g, w, h } = fern, q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, "#160a1c"); q.addColorStop(0.5, "#34152c"); q.addColorStop(0.8, "#6b2a2e"); q.addColorStop(1, "#a8462c"); g.fillStyle = q; g.fillRect(0, 0, w, h);
    hauch(g, w / 2, h * 0.92, 900, 420, 0, "255,130,50", 0.55); hauch(g, w * 0.5, h * 0.5, 520, 320, 0, "210,80,70", 0.32);
    // Felssäulen in zwei Tiefen
    for (const [n, c, c2, s] of [[9, "#421b33", "#55233a", 1], [7, "#2b1128", "#3a1830", 1.35]]) for (let i = 0; i < n; i++) { const x = (i + 0.2 + z(i * 3 + n) * 0.7) * w / n, b = (30 + z(i * 5 + n) * 34) * s; if (Math.abs(x - w / 2) < 250 * (s > 1 ? 1.3 : 1)) continue; g.fillStyle = c; g.beginPath(); g.moveTo(x - b * 1.7, 0); g.quadraticCurveTo(x - b * 0.6, h * 0.34, x - b * 0.62, h * 0.6); g.quadraticCurveTo(x - b * 0.7, h * 0.86, x - b * 1.7, h); g.lineTo(x + b * 1.7, h); g.quadraticCurveTo(x + b * 0.7, h * 0.86, x + b * 0.62, h * 0.6); g.quadraticCurveTo(x + b * 0.6, h * 0.34, x + b * 1.7, 0); g.fill(); g.fillStyle = c2; g.beginPath(); g.moveTo(x + b * 0.2, 0); g.quadraticCurveTo(x + b * 0.1, h * 0.5, x + b * 0.2, h); g.lineTo(x + b * 1.7, h); g.quadraticCurveTo(x + b * 0.7, h * 0.86, x + b * 0.62, h * 0.6); g.quadraticCurveTo(x + b * 0.6, h * 0.34, x + b * 1.7, 0); g.fill(); }
    for (let i = 0; i < 34; i++) { const x = z(i * 3.3) * w, t = z(i * 7) * 130; zapfen(g, x, -4, 16 + z(i) * 24, 70 + t + (Math.abs(x - w / 2) > 380 ? 90 : 0), "#1f0d20", "#2d1229"); }
    // Lavafall an beiden Seiten
    for (const [x, b, y0] of [[250, 17, 300], [1440, 21, 240]]) { hauch(g, x, h * 0.66, 170, 380, 0, GLUT, 0.5); g.fillStyle = "#ff7a2c"; g.beginPath(); g.moveTo(x - b * 0.5, y0); g.quadraticCurveTo(x - b, h * 0.6, x - b * 1.3, h); g.lineTo(x + b * 1.3, h); g.quadraticCurveTo(x + b, h * 0.6, x + b * 0.5, y0); g.quadraticCurveTo(x, y0 - 12, x - b * 0.5, y0); g.fill(); g.fillStyle = "#ffd066"; g.beginPath(); g.moveTo(x - b * 0.15, y0 + 14); g.lineTo(x - b * 0.5, h); g.lineTo(x + b * 0.4, h); g.lineTo(x + b * 0.2, y0 + 14); g.fill(); }
  }
  const D1 = "#6e2740", D2 = "#8c3447", D3 = "#4a1a33", BAUCH = "#d98a4e", HORN = "#e8cf9d";
  function fluegel(g, s) {
    g.save(); g.scale(s, 1); const P = [[70, -170], [230, -400], [410, -330], [520, -190], [560, -30]]; g.lineJoin = "round"; g.beginPath(); g.moveTo(...P[0]); g.quadraticCurveTo(130, -330, ...P[1]); g.quadraticCurveTo(330, -400, ...P[2]); g.quadraticCurveTo(480, -300, ...P[3]); g.quadraticCurveTo(560, -130, ...P[4]); g.quadraticCurveTo(470, -110, 420, -10); g.quadraticCurveTo(360, -90, 270, 0); g.quadraticCurveTo(190, -70, 60, -20); g.closePath(); g.strokeStyle = T; g.lineWidth = 8; g.stroke(); const q = g.createLinearGradient(0, -400, 0, 0); q.addColorStop(0, "#7c2b3f"); q.addColorStop(1, "#46172e"); g.fillStyle = q; g.fill();
    g.lineCap = "round"; for (const [c, b] of [[T, 17], [D2, 10]]) { g.strokeStyle = c; g.lineWidth = b; g.beginPath(); for (const [x, y, a, e] of [[420, -10, 330, -180], [270, 0, 250, -170], [560, -30, 430, -210]]) { g.moveTo(230, -400); g.quadraticCurveTo(a, e - 60, x, y); } g.moveTo(...P[0]); g.quadraticCurveTo(130, -330, ...P[1]); g.stroke(); } zapfen(g, 230, -398, 11, -44, HORN, "#bf9f70"); g.restore();
  }
  function bauLeib() {
    leib = blatt(1300, 640, 1.1); const { g } = leib; g.translate(650, 610); fluegel(g, -1); fluegel(g, 1);
    // Rücken mit Zacken, dahinter eingerollter Schwanz
    for (const [c, b] of [[T, 74], [D3, 64], [D1, 44]]) { g.strokeStyle = c; g.lineWidth = b; g.lineCap = "round"; g.beginPath(); g.moveTo(-190, -40); g.bezierCurveTo(-420, -110, -560, -60, -590, 10); g.stroke(); } for (let i = 0; i < 6; i++) zapfen(g, -250 - i * 54, -92 + Math.abs(i - 2) * 5 + i * 4, 13, -34 + i * 2, HORN, "#bf9f70");
    g.fillStyle = T; g.beginPath(); g.ellipse(0, -20, 300, 188, 0, 0, 7); g.fill(); g.fillStyle = D3; g.beginPath(); g.ellipse(0, -18, 292, 180, 0, 0, 7); g.fill(); g.fillStyle = D1; g.beginPath(); g.ellipse(0, -44, 250, 146, 0, 0, 7); g.fill();
    g.fillStyle = "rgba(26,10,20,.28)"; for (let r = 0; r < 6; r++) for (let i = -8; i < 9; i++) { const x = i * 32 + (r % 2) * 16, y = -166 + r * 28; if ((x / 250) ** 2 + ((y + 44) / 146) ** 2 > 0.9) continue; g.beginPath(); g.arc(x, y, 13, 0.2, 2.94); g.lineTo(x, y + 4); g.fill(); }
    for (let i = -4; i < 5; i++) if (i) zapfen(g, i * 52, -194 + Math.abs(i) ** 1.75 * 7, 17, -46 + Math.abs(i) * 5, HORN, "#bf9f70");
  }
  /* Hals und Kopf von vorn. auf = Augen 0…1, maul = 0…1, glut = 0…1 */
  function drache(g, x, y, time, auf, maul, glut, unruhe, blick = 0) {
    const atem = Math.sin(time * 1.5) * 3, fuss = -60; g.save(); g.translate(x, 0); g.lineCap = "round";
    if (y < -90) for (const [c, b] of [[T, 128], [D3, 116], [D1, 92]]) { g.strokeStyle = c; g.lineWidth = b; g.beginPath(); g.moveTo(0, fuss); g.quadraticCurveTo(Math.sin(time * 1.1) * 16, (fuss + y) / 2, 0, y); g.stroke(); }
    if (y < -90) { g.fillStyle = BAUCH; for (let e = fuss - 6; e > y + 40; e -= 17) { g.beginPath(); g.roundRect(-27, e - 13, 54, 13, 6); g.fill(); } }
    g.translate(0, y + atem); g.scale(1.22, 1.22); if (unruhe) g.rotate(Math.sin(time * 23) * 0.012 * unruhe); if (glut) hauch(g, 0, 40, 300, 240, 0, GLUT, 0.75 * glut);
    // Hörner und Backenstacheln
    for (const s of [-1, 1]) { g.save(); g.scale(s, 1); for (const [c, d] of [[T, 4], [HORN, 0]]) { g.fillStyle = g.strokeStyle = c; g.lineWidth = d * 2; g.lineJoin = "round"; const f = (h) => { h(); g.fill(); if (d) g.stroke(); }; f(() => { g.beginPath(); g.moveTo(34, -62); g.bezierCurveTo(60, -118, 116, -122, 150, -168); g.bezierCurveTo(158, -104, 118, -58, 76, -42); g.closePath(); }); f(() => { g.beginPath(); g.moveTo(88, -14); g.lineTo(140, -30); g.lineTo(94, 14); g.closePath(); }); f(() => { g.beginPath(); g.moveTo(84, 20); g.lineTo(126, 26); g.lineTo(76, 44); g.closePath(); }); } g.strokeStyle = "rgba(120,74,48,.55)"; g.lineWidth = 3.4; for (const q of [0.25, 0.45, 0.65]) { g.beginPath(); g.moveTo(44 + q * 84, -76 - q * 70); g.lineTo(82 + q * 62, -52 - q * 66); g.stroke(); } g.restore(); }
    // Unterkiefer und Rachen
    const o = maul * 54; if (maul > 0.02) { g.fillStyle = T; g.beginPath(); g.moveTo(-66, 34); g.quadraticCurveTo(-62, 76 + o, 0, 84 + o); g.quadraticCurveTo(62, 76 + o, 66, 34); g.fill(); g.fillStyle = D2; g.beginPath(); g.moveTo(-59, 40); g.quadraticCurveTo(-54, 70 + o, 0, 77 + o); g.quadraticCurveTo(54, 70 + o, 59, 40); g.fill(); g.fillStyle = "#3c0b14"; g.beginPath(); g.moveTo(-49, 34); g.quadraticCurveTo(-44, 54 + o, 0, 60 + o); g.quadraticCurveTo(44, 54 + o, 49, 34); g.fill(); if (glut) { const q = g.createRadialGradient(0, 40 + o * 0.35, 2, 0, 40 + o * 0.35, 54); q.addColorStop(0, `rgba(255,250,200,${glut})`); q.addColorStop(0.4, `rgba(255,186,60,${glut})`); q.addColorStop(1, `rgba(255,90,30,${glut * 0.5})`); g.fillStyle = q; g.beginPath(); g.ellipse(0, 38 + o * 0.42, 45, 12 + o * 0.44, 0, 0, 7); g.fill(); } g.fillStyle = "#fff3d8"; for (const e of [-36, -20, 20, 36]) { g.beginPath(); g.moveTo(e - 6, 56 + o - Math.abs(e) * 0.36); g.lineTo(e, 38 + o - Math.abs(e) * 0.36); g.lineTo(e + 6, 56 + o - Math.abs(e) * 0.36); g.fill(); } }
    // Schädel und Schnauze
    const schaedel = () => { g.beginPath(); g.moveTo(0, -84); g.quadraticCurveTo(62, -84, 84, -40); g.quadraticCurveTo(102, -4, 78, 26); g.quadraticCurveTo(70, 58, 34, 60); g.lineTo(-34, 60); g.quadraticCurveTo(-70, 58, -78, 26); g.quadraticCurveTo(-102, -4, -84, -40); g.quadraticCurveTo(-62, -84, 0, -84); g.closePath(); }; schaedel(); g.strokeStyle = T; g.lineWidth = 9; g.lineJoin = "round"; g.stroke(); const q = g.createLinearGradient(0, -84, 0, 60); q.addColorStop(0, "#9c3b4c"); q.addColorStop(1, "#6f2740"); g.fillStyle = q; g.fill();
    g.fillStyle = "#b34a53"; g.beginPath(); g.moveTo(0, -78); g.quadraticCurveTo(24, -40, 30, -2); g.quadraticCurveTo(52, 14, 48, 42); g.quadraticCurveTo(26, 54, 0, 54); g.quadraticCurveTo(-26, 54, -48, 42); g.quadraticCurveTo(-52, 14, -30, -2); g.quadraticCurveTo(-24, -40, 0, -78); g.fill(); g.fillStyle = "rgba(60,14,34,.32)"; for (const e of [-58, -42, -26, -10]) { g.beginPath(); g.moveTo(-14 - (e + 58) * 0.12, e); g.quadraticCurveTo(0, e + 12, 14 + (e + 58) * 0.12, e); g.quadraticCurveTo(0, e + 5, -14 - (e + 58) * 0.12, e); g.fill(); }
    for (const s of [-1, 1]) { g.fillStyle = T; g.beginPath(); g.ellipse(s * 20, 22, 8.5, 6, s * -0.5, 0, 7); g.fill(); if (glut) circ(g, s * 20, 23, 4, `rgba(255,170,60,${glut})`); g.fillStyle = "#fff3d8"; for (const e of [30, 46]) { g.beginPath(); g.moveTo(s * (e - 6), 52 - (e - 30) * 0.3); g.lineTo(s * e, 70 - (e - 30) * 0.5); g.lineTo(s * (e + 6), 51 - (e - 30) * 0.3); g.fill(); } }
    // Augen: geschlossen nur ein Bogen, offen gelb mit Schlitz
    for (const s of [-1, 1]) { g.save(); g.translate(s * 52, -18); g.scale(s, 1); g.rotate(0.3 * -1); if (auf > 0.06) { hauch(g, 0, 0, 40, 34, 0, "255,210,70", 0.5 * auf); g.fillStyle = T; g.beginPath(); g.ellipse(0, 0, 23, 3 + 13 * auf, 0, 0, 7); g.fill(); g.fillStyle = "#ffd23e"; g.beginPath(); g.ellipse(0, 0, 19, 1 + 11 * auf, 0, 0, 7); g.fill(); g.fillStyle = "#ff8a2a"; g.beginPath(); g.ellipse(0, blick * 4, 9, 7 * auf, 0, 0, 7); g.fill(); g.fillStyle = T; g.beginPath(); g.ellipse(0, blick * 3, 3.4, 11 * auf, 0.3, 0, 7); g.fill(); circ(g, -6, -4 * auf, 2.4 * auf, "#fff"); } else { g.strokeStyle = T; g.lineWidth = 5; g.beginPath(); g.moveTo(-20, -2); g.quadraticCurveTo(0, 11, 20, -2); g.stroke(); } g.fillStyle = D3; g.beginPath(); g.moveTo(-28, -12 + 3 * (1 - auf)); g.quadraticCurveTo(2, -26, 30, -16); g.lineTo(22, -5); g.quadraticCurveTo(0, -14, -28, -12 + 3 * (1 - auf)); g.fill(); g.restore(); }
    // Schnauben: je unruhiger, desto mehr Rauch
    if (!glut) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const t = (time * (0.35 + unruhe * 0.5) + i / 3 + (s > 0 ? 0.16 : 0)) % 1; circ(g, s * (24 + t * 40), 28 - t * 34, 4 + t * 13, `rgba(226,200,196,${((0.12 + unruhe * 0.3) * (1 - t)).toFixed(3)})`); }
    if (auf < 0.05 && unruhe < 0.5) { g.fillStyle = "rgba(255,235,210,.75)"; g.textAlign = "center"; for (let i = 0; i < 3; i++) { const t = (time * 0.3 + i / 3) % 1; g.globalAlpha = Math.sin(t * 3.14) * 0.8; g.font = `${16 + t * 16}px 'Wurm Lilita', Impact, sans-serif`; g.fillText("Z", 14 + t * 34 + Math.sin(t * 7) * 8, -92 - t * 74); } g.globalAlpha = 1; }
    g.restore();
  }
  function back(g, v, time) {
    if (!fern) { bauFern(); bauLeib(); } const W = K.W, w = K.welt, d = w && w.dr, l = v.x - v.w / 2, r = v.x + v.w / 2, o = v.x - W / 2, b = v.y + v.h, D = SIM.DRACHE;
    const f = Math.max(1, (v.w + 60) / 1300, (v.h + 40) / 940); g.fillStyle = "#160a1c"; g.fillRect(l, v.y, v.w, v.h); g.drawImage(fern.c, W / 2 + o * 0.82 - fern.w * f / 2, 60 - fern.h * f + b * 0.1, fern.w * f, fern.h * f);
    const x = W / 2 + o * 0.62, y0 = 12; g.drawImage(leib.c, x - 650, y0 - 610 + Math.sin(time * 1.5) * 2, 1300, 640);
    const n = d ? d.n / (w.f.length === 2 ? D.duell : D.viele) : 0, wach = d && d.t > 0, glut = d && d.z >= 0 ? clamp((d.t - D.wach) / D.glut, 0.15, 1) : 0, brennt = d && d.t >= D.wach + D.glut, ziel = d && d.z >= 0 ? HOCH[d.z] : wach ? -250 : RUHE;
    kopf.y += (ziel - kopf.y) * 0.09; kopf.auf += ((wach ? 1 : n > 0.75 ? 0.22 + 0.12 * Math.sin(time * 3) : 0) - kopf.auf) * 0.14; kopf.maul += ((brennt ? 1 : glut ? 0.35 + 0.4 * glut : 0) - kopf.maul) * 0.16; drache(g, x, kopf.y, time, kopf.auf, kopf.maul, glut, wach ? 1 : n * 0.8, d && d.z >= 0 ? 1 - d.z : 0);
    // Goldhaufen davor, damit er im Schatz liegt
    haufen(g, l, r, W, o); K.wand(g, v);
  }
  function haufen(g, l, r, W, o) {
    const x = W / 2 + o * 0.5, B = 640; for (const [c, h, n, s] of [["#7a3f22", 74, 1, 1], ["#a8622a", 52, 4, 0.94]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - B * s, 12); for (let i = 0; i <= 24; i++) { const u = i / 24, e = Math.sin(u * 3.14) ** 0.6 * h * (0.72 + 0.28 * z(i + n * 9)) - Math.exp(-(((u - 0.5) * 7) ** 2)) * h * 0.55; g.lineTo(x - B * s + u * B * 2 * s, 10 - Math.max(0, e)); } g.lineTo(x + B * s, 14); g.fill(); }
    for (let i = 0; i < 70; i++) { const u = z(i * 3.7), e = x - B * 0.88 + u * B * 1.76; if (e < l || e > r) continue; const h = Math.sin(u * 3.14) ** 0.6 * 34 * z(i * 7) + 4; oval(g, e, 6 - h, 7, 4, 0.2, i % 3 ? "#c98a35" : "#e6b552"); }
  }
  /* Fester Fels mit goldenem Rand: Boden, Simse */
  function fels(g, p, l, r, W) {
    const a = p.x0 ? p.x0 - 5 : l - 5, e = p.x1 < W ? p.x1 + 5 : r + 5, n = Math.max(3, Math.round((e - a) / 34)); g.fillStyle = T; const f = (d) => { g.beginPath(); g.moveTo(a - d, p.y - 4 - d); g.lineTo(e + d, p.y - 4 - d); g.lineTo(e + d - 2, p.y + 12); for (let i = n; i >= 0; i--) { const x = a + (e - a) * i / n; g.lineTo(x, p.y + 15 + d + (i % 2 ? 22 + z(p.x0 + i * 3) * 20 : z(p.y + i) * 6) * Math.min(1, 0.45 + Math.min(i, n - i) * 0.3)); } g.closePath(); g.fill(); }; f(3); g.fillStyle = "#4b2438"; f(0);
    g.fillStyle = "#6a3446"; g.fillRect(a, p.y - 3, e - a, 12); g.fillStyle = "#ffbd6b"; g.fillRect(a, p.y - 4, e - a, 4.5); g.fillStyle = "rgba(255,120,50,.35)"; for (let i = 1; i < n; i += 2) { const x = a + (e - a) * i / n; g.beginPath(); g.moveTo(x - 3, p.y + 12); g.lineTo(x + 3, p.y + 12); g.lineTo(x, p.y + 26); g.fill(); }
    for (let i = 0; i < (e - a) / 46; i++) { const x = Math.max(a + 12, p.x0) + z(p.x0 * 0.3 + i * 5) * (Math.min(e, p.x1) - Math.max(a, p.x0) - 24); oval(g, x, p.y - 5, 6, 2.8, 0, "#c98a35"); oval(g, x - 0.6, p.y - 6.4, 5.4, 2.4, 0, "#ffd968"); }
  }
  /* Der Goldberg: zwei Stufen, oben eben zum Stehen, seitlich voller Münzen */
  function berg(g, p, n) {
    const w = p.x1 - p.x0, u = n ? -50 : 0; g.fillStyle = T; g.beginPath(); g.roundRect(p.x0 - 3, p.y - 3, w + 6, u - p.y + 3, [12, 12, 0, 0]); g.fill(); const q = g.createLinearGradient(0, p.y, 0, u); q.addColorStop(0, "#ffcf55"); q.addColorStop(1, "#b9722a"); g.fillStyle = q; g.beginPath(); g.roundRect(p.x0, p.y, w, u - p.y, [10, 10, 0, 0]); g.fill();
    g.save(); g.beginPath(); g.roundRect(p.x0, p.y, w, u - p.y, [10, 10, 0, 0]); g.clip(); for (let r = 0; r < 4; r++) for (let i = 0; i < w / 17; i++) { const x = p.x0 + i * 17 + (r % 2) * 8 + z(i * 3 + r) * 5, y = p.y + 12 + r * 12 + z(i + r * 7) * 4; oval(g, x, y + 1.6, 9.4, 5.6, z(i + r) - 0.5, "#8f5320"); oval(g, x, y, 9, 5.2, z(i + r) - 0.5, z(i * 5 + r) > 0.6 ? "#ffe07c" : "#eeb040"); if (z(i * 7 + r * 3) > 0.93) { const c = ["#46d5c0", "#ff5d73", "#8f7bff"][(i + r) % 3]; g.fillStyle = T; g.beginPath(); g.moveTo(x, y - 10); g.lineTo(x + 9, y - 2); g.lineTo(x, y + 9); g.lineTo(x - 9, y - 2); g.fill(); g.fillStyle = c; g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 6.5, y - 1.6); g.lineTo(x, y + 6); g.lineTo(x - 6.5, y - 1.6); g.fill(); } } g.restore(); g.fillStyle = "#fff0ae"; g.fillRect(p.x0 + 6, p.y, w - 12, 3.6);
  }
  function deck(g, v, time) {
    const W = K.W, l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h, k = [0, ...lava().flat().sort((p, q) => p - q), W]; g.fillStyle = "#2a1026"; g.fillRect(l, 0, v.w, b + 20);
    for (const [a, e] of lava()) { if (e < l - 60 || a > r + 60) continue; hauch(g, (a + e) / 2, 6, 120, 96, 0, GLUT, 0.5 + 0.06 * Math.sin(time * 3 + a)); g.fillStyle = "#ff7a2c"; g.fillRect(a, 24, e - a, b); }
    for (let i = 0; i < k.length; i += 2) {
      const a = i ? k[i] : l - 5, e = k[i + 1] < W ? k[i + 1] : r + 5; if (e < l || a > r) continue; g.fillStyle = "#43203a"; g.fillRect(a, 0, e - a, b + 20); for (let q = 0; q < 4; q++) for (let x = Math.floor(Math.max(a, l) / 86) * 86 + (q % 2) * 43; x < Math.min(e, r); x += 86) { const n = x * 0.13 + q * 9, x0 = Math.max(a + 3, x + 3), x1 = Math.min(e - 3, x + 82); if (x1 - x0 < 12) continue; g.fillStyle = z(n) > 0.55 ? "#54293f" : "#4b2439"; g.beginPath(); g.roundRect(x0, 15 + q * 30 + z(n + 1) * 4, x1 - x0, 24, 9); g.fill(); }
      g.fillStyle = "#75394a"; g.fillRect(a, -4, e - a, 17); g.fillStyle = "#ffbd6b"; g.fillRect(a, -4, e - a, 5); for (const [x, an] of [[a, i], [e - 6, k[i + 1] < W]]) if (an) { g.fillStyle = "#ff9a45"; g.fillRect(x, -4, 6, 60); } for (let x = Math.ceil(Math.max(a, l) / 52) * 52; x < Math.min(e, r) - 8; x += 52) { const n = z(x); if (n > 0.5) { oval(g, x + n * 24, 2, 6, 2.8, 0, "#c98a35"); oval(g, x + n * 24, 0.6, 5.4, 2.4, 0, "#ffd968"); } }
    }
    for (const p of K.MAP.plats) if (p.x1 > l - 20 && p.x0 < r + 20) fels(g, p, l, r, W);
    K.MAP.solids.forEach((p, i) => { if (p.x1 > l && p.x0 < r) berg(g, p, i); }); K.boden(g, v);
  }
  function front(g, v, time) {
    const l = v.x - v.w / 2, r = v.x + v.w / 2, b = v.y + v.h; for (const [a, e] of lava()) { if (e < l || a > r) continue; g.save(); g.beginPath(); g.rect(a, 0, e - a, b + 20); g.clip(); const y = (x) => 30 + Math.sin(x * 0.07 + time * 2) * 3; for (const [c, d] of [["#ffe08a", -3], ["#ff8a30", 1], ["#e2501f", 24], ["#a92f1c", 52]]) { g.fillStyle = c; g.beginPath(); g.moveTo(a, b + 20); for (let x = a; x <= e + 6; x += 6) g.lineTo(x, y(x + d * 3) + d); g.lineTo(e, b + 20); g.fill(); } for (let i = 0; i < 3; i++) { const t = (time * 0.6 + i / 3 + z(a + i)) % 1; circ(g, a + 14 + z(i * 3 + a) * (e - a - 28), 34, 9 * Math.sin(t * 3.14), "#ffd066"); } g.restore(); }
    for (let i = 0; i < 24; i++) { const t = (time * (0.09 + z(i) * 0.1) + z(i * 3)) % 1, x = l + z(i * 7) * v.w + Math.sin(time + i * 2) * 18; g.globalAlpha = Math.sin(t * 3.14) * 0.8; circ(g, x, b - t * v.h, 1.2 + z(i * 5) * 1.7, i % 3 ? "#ffb04d" : "#ffe08a"); } g.globalAlpha = 1;
  }
  /* Warnung und Feuer auf der ganzen Etage. vorn = über den Figuren, dünner */
  function feuer(g, v, time, d, vorn) {
    if (!d || d.z < 0) return; const D = SIM.DRACHE, l = v.x - v.w / 2 - 10, r = v.x + v.w / 2 + 10, [u, o] = BAND[d.z], t = d.t - D.wach - D.glut, h = u - o;
    if (t < 0) { if (vorn) return; const k = clamp((d.t - D.wach) / D.glut, 0, 1), p = 0.5 + 0.5 * Math.sin(time * (7 + k * 13)), q = g.createLinearGradient(0, o, 0, u); q.addColorStop(0, "rgba(255,90,30,0)"); q.addColorStop(0.5, `rgba(255,110,30,${(0.12 + 0.2 * k + 0.1 * p).toFixed(3)})`); q.addColorStop(1, `rgba(255,170,50,${(0.24 + 0.3 * k + 0.14 * p).toFixed(3)})`); g.fillStyle = q; g.fillRect(l, o, r - l, h); g.fillStyle = `rgba(255,226,120,${(0.5 + 0.5 * p).toFixed(2)})`; for (let x = Math.floor(l / 46) * 46 - (time * 60) % 46; x < r; x += 46) { g.beginPath(); g.moveTo(x, u - 7); g.lineTo(x + 26, u - 7); g.lineTo(x + 20, u - 1); g.lineTo(x - 6, u - 1); g.fill(); } return; }
    const an = Math.min(1, t / 5), aus = clamp((D.feuer - t) / 10, 0, 1), k = an * aus; g.globalAlpha = vorn ? 0.5 * k : k; if (!vorn) { const q = g.createLinearGradient(0, o - 90, 0, u + 70); q.addColorStop(0, "rgba(255,120,30,0)"); q.addColorStop(0.5, "rgba(255,140,40,.55)"); q.addColorStop(1, "rgba(255,120,30,0)"); g.fillStyle = q; g.fillRect(l, o - 90, r - l, h + 160); }
    // Strahl aus dem Maul bis zur Etage
    if (!vorn) { const x = K.W / 2 + (v.x - K.W / 2) * 0.62, y = kopf.y + 88; hauch(g, x, y, 210, 150, 0, "255,220,120", 0.9); for (const [c, w] of [["#ff6a1f", 1], ["#ffb52e", 0.66], ["#fff0a6", 0.34]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - 38 * w, y - 14); g.quadraticCurveTo(x - 80 * w, (y + u) / 2, x - (200 + Math.sin(time * 21) * 20) * w, u); g.lineTo(x + (200 + Math.cos(time * 19) * 20) * w, u); g.quadraticCurveTo(x + 80 * w, (y + u) / 2, x + 38 * w, y - 14); g.fill(); } }
    for (const [c, e, n] of vorn ? [["#ffb52e", 0.62, 3]] : [["#c4321a", 1.3, 0], ["#ff6a1f", 1.12, 1], ["#ffb52e", 0.82, 2], ["#fff0a6", 0.44, 3]]) { g.fillStyle = c; g.beginPath(); g.moveTo(l, u + 6); for (let x = Math.floor(l / 26) * 26, i = 0; x < r + 26; x += 26, i++) { const a = Math.floor(x / 26) + n * 31, f = z(a + Math.floor(time * 17 + z(a) * 5) * 7), y = u - h * e * (0.62 + 0.42 * f) * (0.4 + 0.6 * an); g.quadraticCurveTo(x - 4, u - h * e * 0.3, x + 9 + Math.sin(time * 9 + a) * 6, y); g.quadraticCurveTo(x + 14, u - h * e * 0.42, x + 26, u - h * e * 0.3); } for (let x = r + 20; x > l - 20; x -= 20) { const f = z(Math.floor(x / 20) + n * 17 + Math.floor(time * 14) * 3); g.lineTo(x, u + 2 + (d.z ? (26 - n * 7) * f : 4)); } g.fill(); } g.globalAlpha = 1;
  }
  return { back, deck, front, feuer, innen, reset() { kopf = { y: RUHE, auf: 0, maul: 0 }; }, frei() { for (const b of [fern, leib]) if (b) b.c.width = 0; fern = leib = null; } };
}
