// @ts-nocheck – Zeichen-Code aus dem Prototyp (Farben = Bildinhalt)
/*
 * Die Knetmännchen: Haltung → weiche Federn → Zeichnung.
 * Es gibt keine Einzelbilder. Jede Haltung ist nur ein Ziel, dem Hände, Füße und Kopf
 * mit etwas Nachschwung folgen. Dadurch geht alles fließend ineinander über.
 */
export const FIGUR = (() => {
  const COL = [
    { base: "#ff5470", shade: "#c92f58", light: "#ff94a2", splat: "#ff3f63", deep: "#b81f49" },
    { base: "#ffc61f", shade: "#dd8a0a", light: "#ffe685", splat: "#ffbf12", deep: "#cf7c05" },
    { base: "#4d8dff", shade: "#2a5bd0", light: "#a3c6ff", splat: "#3f7dff", deep: "#2349b0" },
    { base: "#8fdc3c", shade: "#569f1c", light: "#ccf594", splat: "#83d62c", deep: "#478a14" },
    { base: "#c86bff", shade: "#8b3cc9", light: "#e5b8ff", splat: "#bf58ff", deep: "#7a2cb8" },
    { base: "#ff9040", shade: "#cf5c12", light: "#ffc397", splat: "#ff8230", deep: "#b84c0a" },
  ];
  const T0 = { arm: 8.4, leg: 9.4, hand: 6.4, foot: [9.4, 4.7], pants: ["#1767d8", "#15a06f", "#ffb02e", "#e0457b", "#2f3e9e", "#2b7f86"] };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const P = (x, y) => ({ x, y, vx: 0, vy: 0 });

  // Feder: k = Härte, d = Dämpfung (1 = kein Nachschwingen)
  function spring(p, tx, ty, k, d, dt) {
    const w = Math.sqrt(k), n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) {
      p.vx += ((tx - p.x) * k - 2 * d * w * p.vx) * h; p.vy += ((ty - p.y) * k - 2 * d * w * p.vy) * h;
      p.x += p.vx * h; p.y += p.vy * h;
    }
  }

  function create(i, ci = i) {          // ci = Farbe
    return {
      i, ci, c0: COL[ci], stains: [], life: -1,
      hip: P(0, -34), chest: P(2, -58), head: P(5, -76), hF: P(22, -41), hB: P(-15, -60), fF: P(13, 0), fB: P(-13, 0),
      sw: P(0, 0), sq: P(1, 1), rot: P(0, 0), kipp: P(0, 0), face: 1, gait: 0, cyc: 0, x: 0, y: 0, lx: null, blink: 2, mood: "ruhig", sword: 1, hw: P(0, 0),
    };
  }

  const LUFT = { lunge: 1, punch: 1, draw: 1, swirl: 1, cast: 1, blast: 1, thrown: 1, aim: 1 };      // wie in logic.ts
  const BOHRT = 9, fwd = (f) => f.vx * f.face;

  /* Zielhaltung in Blickrichtung (x nach vorn, y nach oben negativ) */
  function pose(m, f, H, time) {
    const h = -H, run = Math.min(1, Math.abs(f.vx) / 5), fwd = f.vx * f.face;
    const br = Math.sin(time * 3.1 + m.i * 2) * 0.9;
    const T = {
      hip: [0, -33 + br * 0.5], chest: [2, -57 + br], hF: [21, h], hB: [-17, -61 + br], fF: [14, 0], fB: [-13, 0],
      sw: 0, rot: 0, k: 620, d: 0.8, step: true,
    };
    if (f.wpn === "bogen") { T.hF = [20, -45 + br]; T.hB = [4, -47 - br]; T.sw = -0.12; }
    else if (f.wpn === "lasso") { T.hF = [18, -40 + br]; T.hB = [-10, -48 - br]; }
    else if (f.wpn === "stoss" && f.sword) { T.hF = f.cd > 5 ? [19, -31] : [22, -48 + br]; T.hB = f.cd > 5 ? [6, -30] : [13, -39 - br]; }
    else if (f.cd > 5 && f.sword) { T.hF = [23, -27]; T.sw = 0.5; T.chest = [7, -54]; }      // Klinge unten = kann gerade nicht zustechen
    const running = f.st === "free" && f.ground && Math.abs(f.vx) > 3.3 && fwd > 0;
    if (running) {
      const s = Math.sin(m.cyc * Math.PI * 2);
      T.hip = [2, -35 + Math.abs(s) * 3]; T.chest = [11, -57 + Math.abs(s) * 3];
      T.hF = [17 - s * 9, -45 + s * 4]; T.hB = [-7 + s * 15, -46 - s * 5]; T.sw = -0.55 - s * 0.12;
      if (!f.sword) T.hF = [10 - s * 18, -50 + s * 6];
    }
    if (!f.sword && !running) { T.hF = [18, -52 + br]; T.hB = [9, -47 - br]; }
    if (f.st === "spawn") { T.hip = [0, -36]; T.chest = [0, -60]; T.hF = [19 + br * 3, -92]; T.hB = [-19 - br * 3, -90]; T.fF = [13, -6]; T.fB = [-13, -3]; T.sw = -1.4; T.step = false; T.k = 300; }
    else if (!f.ground && f.st === "free") {
      const up = clamp(-f.vy / 9, -1, 1);
      T.hip = [0, -37]; T.chest = [5, -61]; T.fF = [15, -13 - up * 7]; T.fB = [-13, -5 + up * 7]; T.hB = [-18, -64 - up * 12]; T.step = false;
      if (!f.sword) T.hF = [18, -60 - up * 10];
      if (f.wpn === "stoss" && f.sword) { T.hF = [15, -34 + up * 6]; T.hB = [-17, -34 + up * 6]; }
      if (f.dash) {                                    // Hände stoßen nach hinten weg, Körper streckt sich in Flugrichtung
        const fx = f.dax ? 1 : 0, fy = f.day; T.k = 2600; T.chest = [6 + fx * 15, fy > 0 ? -50 : -60 + fx * 6]; T.hF = [8 - fx * 36, -48 - fy * 38]; T.hB = [-10 - fx * 28, -46 - fy * 38]; T.fF = [4 - fx * 26, -14 + (fy > 0 ? -16 : 8)]; T.fB = [-6 - fx * 28, -10 + (fy > 0 ? -18 : 6)];
      }
    }
    if (f.st === "lunge") {
      const out = f.t < 3 ? -0.35 : f.t < 12 ? 1 : 1 - (f.t - 12) / 9;
      T.hip = [10 * Math.max(0, out), -33 + 9 * Math.max(0, out)]; T.chest = [4 + 16 * out, -56 + 7 * Math.max(0, out)];
      T.hF = [21 + 29 * out, h]; T.hB = [-17 - 12 * out, -56 + 6 * out]; T.fF = [14 + 19 * Math.max(0, out), 0]; T.fB = [-13 - 13 * Math.max(0, out), 0];
      T.k = f.t < 12 ? 2600 : 700; T.d = 0.75;
    } else if (f.st === "draw") { const p = clamp(f.t / 20, 0, 1); T.hF = [31, h - 3]; T.hB = [16 - 24 * p, h - 5]; T.chest = [-2 - 3 * p, -57]; T.hip = [-2, -32]; T.fF = [19, 0]; T.fB = [-16, 0]; T.k = 1500; }
    else if (f.st === "swirl") { const a = f.t * 0.5; T.hF = [6 + Math.cos(a) * 5, -101 + Math.sin(a) * 2.5]; T.hB = [-19, -50]; T.chest = [-2, -59]; T.k = 1600; }
    else if (f.st === "cast") { const o = f.t < 13; T.hF = o ? [41, -58] : [24, -50]; T.hB = [-24, -50]; T.chest = o ? [15, -53] : [2, -56]; T.hip = [6, -31]; T.fF = [27, 0]; T.fB = [-19, 0]; T.k = 2200; }
    else if (f.st === "swing") {                       // Seil packen → über den Kopf → runterschmettern
      if (f.t < 10) { T.hF = [27, -52]; T.hB = [19, -47]; T.chest = [-8, -53]; T.hip = [-5, -27]; }
      else if (f.t < 34) { T.hF = [9, -99]; T.hB = [-3, -98]; T.chest = [-2, -61]; T.hip = [0, -36]; }
      else { T.hF = [35, -21]; T.hB = [28, -17]; T.chest = [21, -43]; T.hip = [5, -26]; T.head = 1; }
      T.fF = [20, 0]; T.fB = [-20, 0]; T.k = 1700;
    } else if (f.st === "bound") { T.hF = [7, -41]; T.hB = [-7, -43]; T.fF = [4, 0]; T.fB = [-4, 0]; T.hip = [0, -34]; T.chest = [0, -57]; T.step = false; T.k = 2400; T.rot = f.t < 10 ? Math.sin(f.t * 1.7) * 0.12 : -(f.t - 9) * 0.145; }
    else if (f.st === "blast") {                       // aufladen → beide Handflächen raus
      const a = f.t < 9, b = f.t < 18;
      T.hF = a ? [4, -50] : b ? [42, -49] : [27, -46]; T.hB = a ? [-4, -40] : b ? [38, -38] : [21, -38]; T.chest = a ? [-9, -54] : b ? [13, -53] : [3, -56]; T.hip = a ? [-6, -28] : [2, -30]; T.fF = [21, 0]; T.fB = [-23, 0]; T.k = a ? 1300 : 3000; T.d = 0.72;
    } else if (f.st === "flung") { T.hip = [0, -36]; T.chest = [-13, -55]; T.hF = [31, -62]; T.hB = [25, -40]; T.fF = [32, -20]; T.fB = [25, -6]; T.step = false; T.k = 1700; T.rot = f.ground ? -0.1 : -0.42; }
    else if (f.st === "aim") { T.hF = [-15, h - 6]; T.hB = [24, -58]; T.chest = [-5, -57]; T.hip = [-3, -32]; T.fF = [17, 0]; T.k = 900; }
    else if (f.st === "thrown") { T.hF = [40, h + 4]; T.hB = [-20, -48]; T.chest = [14, -54]; T.hip = [6, -30]; T.fF = [24, 0]; T.k = 2200; }
    else if (f.st === "punch") {
      const out = f.t < 3 ? -0.5 : f.t < 9 ? 1 : 0.2;
      T.hF = [18 + 30 * out, -53]; T.hB = [2 - 8 * out, -47]; T.chest = [3 + 11 * out, -55]; T.fF = [14 + 9 * Math.max(0, out), 0]; T.k = 2400;
    } else if (f.st === "kick") {
      T.step = false; T.k = 2200;
      if (f.t < 5) { T.hip = [-4, -38]; T.chest = [2, -58]; T.fF = [10, -24]; T.fB = [2, -22]; T.hF = [8, -66]; T.hB = [-20, -70]; T.sw = -1.4; }
      else if (f.steep) { T.hip = [0, -34]; T.chest = [-15, -52]; T.fF = [30, -4]; T.fB = [2, -24]; T.hF = [0, -72]; T.hB = [-34, -66]; T.sw = -1.3; }
      else { T.hip = [0, -36]; T.chest = [-22, -46]; T.fF = [40, -33]; T.fB = [10, -21]; T.hF = [-12, -66]; T.hB = [-47, -46]; T.sw = -2.5; }
    } else if (f.st === "block") { T.hip = [-3, -29]; T.chest = [-2, -52]; T.hF = [22, -30]; T.hB = [15, -58]; T.fF = [17, 0]; T.fB = [-17, 0]; T.sw = -1.62; T.k = 2600; T.d = 0.7; }
    else if (f.st === "break") { const q = Math.sin(f.t * 0.42); T.hip = [-3 + q * 3, -31]; T.chest = [-7 + q * 8, -53]; T.hF = [18 + q * 5, -70 - q * 8]; T.hB = [-28 + q * 5, -66 + q * 8]; T.fF = [15, 0]; T.fB = [-18, 0]; T.sw = -1 + q * 0.6; T.k = 700; T.d = 0.5; }
    else if (f.st === "win") { const q = Math.abs(Math.sin(f.t * 0.16)); T.hip = [0, -33 - q * 8]; T.chest = [1, -58 - q * 9]; T.hF = [18, -96 - q * 8]; T.hB = [-18, -94 - q * 8]; T.sw = -1.5; T.k = 900; }
    else if (f.st === "land") { T.hip = [0, -23]; T.chest = [5, -45]; T.hF = [20, -36]; T.hB = [-20, -44]; T.fF = [18, 0]; T.fB = [-18, 0]; T.k = 1200; }
    else if (f.st === "roll") { T.hip = [-3, -13]; T.chest = [5, -21]; T.hF = [11, -9]; T.hB = [6, -6]; T.fF = [7, -5]; T.fB = [-3, -3]; T.sw = 2.2; T.step = false; T.k = 1900; T.d = 1; }
    else if (f.st === "stun") { T.hip = [-4, -32]; T.chest = [-13, -54]; T.hF = [4, -84]; T.hB = [-26, -52]; T.fF = [16, 0]; T.fB = [-17, 0]; T.sw = -1.5; T.k = 1500; T.d = 0.55; }
    else if (f.st === "down") {
      const up = clamp((f.t - 44) / 16, 0, 1);
      T.rot = -1.42 * (1 - up); T.hF = [15, -72]; T.hB = [-13, -78]; T.fF = [9, -3]; T.fB = [-9, -1]; T.step = false; T.k = 900; T.d = 0.6;
    }
    // Waffe in der Luft: Beine angezogen, Arme und Klinge neigen sich zum Ziel
    if (LUFT[f.st]) {
      if (!f.ground) { const up = clamp(-f.vy / 9, -1, 1), v = f.st === "lunge" || f.st === "punch" ? 1 : 0; T.hip = [T.hip[0] * 0.5, -37]; T.fF = [17 + v * 7, -14 - up * 5]; T.fB = [-15 - v * 9, -8 + up * 6]; T.step = false; }
      if (f.nk && f.st !== "swirl") { const a = Math.atan(f.nk), c = Math.cos(a), s = Math.sin(a), [mx, my] = T.chest; for (const p of ["hF", "hB"]) { const x = T[p][0] - mx, y = T[p][1] - my; T[p] = [mx + x * c - y * s, my + x * s + y * c]; } T.sw += a; }
    }
    T.nk = LUFT[f.st] ? Math.atan(f.nk) : 0;
    T.running = running;
    return T;
  }

  function animate(m, f, foe, H, dt, x, y, time, frozen) {
    if (m.life !== f.life) { Object.assign(m, create(m.i, m.ci)); m.life = f.life; m.hair = pick(m.wish, f.life * 5 + m.i * 3 + (m.seed || 0)); }
    if (m.lx === null) m.lx = x;
    const moved = clamp((x - m.lx) * f.face, -20, 20); m.lx = x; m.x = x; m.y = y;
    const adt = frozen ? dt * 0.12 : dt;
    m.face += clamp(f.face - m.face, -dt * 24, dt * 24);
    const speed = Math.abs(f.vx), run = clamp((speed - 2) / 3, 0, 1);
    const T = pose(m, f, H, time); m.nk = T.nk;
    const k = T.k, d = T.d;
    const stride = lerp(8, 21, run);
    if (T.step) {
      m.gait += ((speed > 0.5 && f.st === "free" ? 1 : 0) - m.gait) * Math.min(1, adt * 16);
      m.cyc = (m.cyc + moved / (stride * 4) + 1) % 1;
      const foot = (c, rest) => {           // halbe Zeit fest am Boden, halbe Zeit durchschwingen
        c = (c + 1) % 1;
        const gx = c < 0.5 ? stride - c * 4 * stride : -stride + (c - 0.5) * 4 * stride;
        const gy = c < 0.5 ? 0 : -Math.sin((c - 0.5) * 2 * Math.PI) * lerp(5, 19, run);
        return [lerp(rest[0], gx * (T.running ? 1 : 0.8) + (T.running ? 0 : rest[0] * 0.75), m.gait), lerp(rest[1], gy, m.gait)];
      };
      if (f.st === "free") { T.fF = foot(m.cyc, T.fF); T.fB = foot(m.cyc + 0.5, T.fB); }
    }
    const fk = m.gait > 0.4 && f.st === "free" ? 5200 : k * 1.6;
    spring(m.hip, T.hip[0], T.hip[1], k, d, adt);
    spring(m.chest, T.chest[0], T.chest[1], k * 0.9, d, adt);
    spring(m.hF, T.hF[0], T.hF[1], k * 1.6, 0.9, adt);
    spring(m.hB, T.hB[0], T.hB[1], k * 0.5, 0.55, adt);
    spring(m.fF, T.fF[0], T.fF[1], fk, 1, adt); spring(m.fB, T.fB[0], T.fB[1], fk, 1, adt);
    const bx = m.chest.x - m.hip.x, by = m.chest.y - m.hip.y, bl = Math.hypot(bx, by) || 1;
    const tuck = f.st === "roll" ? 9 : 19;
    spring(m.head, m.chest.x + bx / bl * tuck * 0.7 + 3, m.chest.y + by / bl * tuck, 560, 0.42, adt);
    spring(m.sw, T.sw, 0, k * 1.4, 0.8, adt);
    spring(m.rot, T.rot, 0, 320, 0.7, adt);
    if (f.st === "roll") m.rot.x = (f.t / 24) * Math.PI * 2, m.rolled = true;
    else if (m.rolled) { m.rot.x = 0; m.rot.vx = 0; m.rolled = false; }
    const stretch = f.ground ? 1 : 1 + clamp(Math.abs(f.vy) - 3, 0, 9) * 0.013;
    spring(m.sq, 2 - stretch, stretch, 520, 0.36, adt);
    spring(m.hw, clamp(-moved * 1.5 - m.head.vx * 0.012, -10, 10), clamp(-(f.ground ? 0 : f.vy) * 0.9 - m.head.vy * 0.012, -10, 10), 330, 0.3, adt);   // Haare schwingen nach
    m.blink -= dt; if (m.blink < -0.12) m.blink = 1.5 + Math.random() * 3;
    // Gesicht
    const dist = Math.abs(foe.x - f.x), foeUp = foe.st !== "dead" && foe.st !== "spawn";
    m.mood = f.st === "break" ? "wirr" : f.st === "bound" || f.st === "flung" ? "schreck" : f.st === "down" || f.st === "stun" ? "schreck"
      : foeUp && foe.st === "lunge" && dist < 130 ? "schreck"
      : foeUp && foe.st === "aim" ? "schreck"
      : f.st === "swing" || f.dash ? "irre" : f.st === "blast" || f.st === "draw" || f.st === "swirl" || f.st === "cast" || f.st === "block" || f.st === "lunge" || f.st === "kick" || f.st === "punch" ? "wut"
      : f.st === "spawn" || f.st === "win" ? "juhu"
      : !foeUp || T.running ? "irre" : "ruhig";
    m.look = clamp((foe.x - f.x) * f.face / 60, -1, 1); m.lookY = clamp((foe.y - f.y) / 120, -1, 1);
    m.fx = f.fx; m.fxT = f.fxT; m.time = time; m.ground = f.ground; if (f.fx === "gnom") spring(m.kipp, f.st === "bohr" ? (f.t < BOHRT ? 0.95 : 1.5 + clamp(f.vy * 0.07, -0.3, 0.4)) : clamp(fwd(f) * 0.035, -0.1, 0.28), 0, 900, 0.75, adt);
    m.sword = f.sword ? 1 : 0; m.wpn = f.wpn; m.st = f.st; m.ft = f.t; m.cd = f.cd; m.dash = f.dash;
  }

  /* ---------- Zeichnen ---------- */
  function limb(g, a, b, len, bend, w, c, light) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    const s = Math.sqrt(Math.max(0, (len * len - d * d) / 4)) * 1.35 * bend;
    const mx = (a.x + b.x) / 2 - dy / d * s, my = (a.y + b.y) / 2 + dx / d * s;
    g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = c; g.lineWidth = w;
    g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(mx, my, b.x, b.y); g.stroke();
    if (light) {
      g.strokeStyle = light; g.lineWidth = w * 0.24;
      g.beginPath(); g.moveTo(a.x - 1.4, a.y - 1.6); g.quadraticCurveTo(mx - 1.4, my - 1.6, b.x - 1.4, b.y - 1.6); g.stroke();
    }
    return [mx, my];
  }
  const circ = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const oval = (g, x, y, rx, ry, a, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 7); g.fill(); };

  function sword(g, x, y, a, len = 34) {
    g.save(); g.translate(x, y); g.rotate(a);
    g.lineCap = "round";
    g.strokeStyle = "#17353d"; g.lineWidth = 6; g.beginPath(); g.moveTo(2, 0); g.lineTo(len - 1, 0); g.stroke();
    g.strokeStyle = "#ffffff"; g.lineWidth = 3.2; g.beginPath(); g.moveTo(2, 0); g.lineTo(len, 0); g.stroke();
    g.strokeStyle = "#17353d"; g.lineWidth = 5; g.beginPath(); g.arc(2, 0, 6.5, -1.25, 1.25); g.stroke();
    g.strokeStyle = "#ff8a1f"; g.lineWidth = 2.6; g.beginPath(); g.arc(2, 0, 6.5, -1.25, 1.25); g.stroke();
    g.restore();
  }

  /* ---------- Bogen und Lasso ---------- */
  const ROPE = "#f3d9a0", ROPED = "#8a5a2a";
  function bow(g, x, y, a, pull, nock) {
    g.save(); g.translate(x, y); g.rotate(a); g.lineCap = g.lineJoin = "round";
    g.strokeStyle = "#fff"; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-7, -25); g.lineTo(-7 - pull, 0); g.lineTo(-7, 25); g.stroke();
    for (const [c, w] of [["#17353d", 8], ["#a8562a", 4.6]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(-7, -25); g.quadraticCurveTo(13, -15, 5, 0); g.quadraticCurveTo(13, 15, -7, 25); g.stroke(); }
    g.strokeStyle = "#ffb066"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-4, -22); g.quadraticCurveTo(11, -14, 4, -4); g.stroke();
    if (nock) arrow(g, 30 - pull, 0, 0);
    g.restore();
  }
  function arrow(g, x, y, a) {          // x, y = Spitze
    g.save(); g.translate(x, y); g.rotate(a); g.lineCap = "round";
    g.strokeStyle = "#17353d"; g.lineWidth = 5.4; g.beginPath(); g.moveTo(-38, 0); g.lineTo(-6, 0); g.stroke();
    g.strokeStyle = "#ffe0a8"; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-38, 0); g.lineTo(-6, 0); g.stroke();
    g.fillStyle = "#17353d"; g.beginPath(); g.moveTo(4, 0); g.lineTo(-11, -7); g.lineTo(-11, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.moveTo(1, 0); g.lineTo(-9, -4.4); g.lineTo(-9, 4.4); g.fill();
    for (const s of [-1, 1]) { g.fillStyle = "#ff5a3a"; g.beginPath(); g.moveTo(-28, 0); g.lineTo(-34, s * 6.5); g.lineTo(-43, s * 6.5); g.lineTo(-38, 0); g.fill(); }
    g.restore();
  }
  function rope(g, pts, w = 3) { for (const [c, q] of [[ROPED, w + 2.6], [ROPE, w]]) { g.strokeStyle = c; g.lineWidth = q; g.lineCap = g.lineJoin = "round"; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); } }
  const loop = (g, x, y, rx, ry, a = 0, w = 3) => rope(g, Array.from({ length: 21 }, (_, i) => { const t = i / 20 * Math.PI * 2, u = Math.cos(t) * rx, v = Math.sin(t) * ry; return [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]; }), w);
  const coil = (g, x, y) => { for (const [dx, r] of [[-2, 11], [1.5, 12.5], [4, 10.5]]) loop(g, x + dx, y + r - 2, r * 0.62, r, 0.12, 2.2); };
  /* Stoß-Handschuh: dicke Manschette, leuchtende Handfläche. glow 0…1 = Ladung */
  function glove(g, x, y, a, glow, dark) {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = INK; g.beginPath(); g.roundRect(-15, -7.5, 13, 15, 4); g.fill(); g.fillStyle = dark ? "#4a3a9c" : "#6d55e0"; g.beginPath(); g.roundRect(-13.4, -6, 10, 12, 3); g.fill(); g.fillStyle = "#ffc61f"; g.fillRect(-10, -6, 2.6, 12);
    circ(g, 0, 0, 9, INK); circ(g, 0, 0, 7.5, dark ? "#4a3a9c" : "#7d66f0");
    if (glow > 0) { g.globalAlpha = 0.35 * glow; circ(g, 3, 0, 10 + glow * 9, "#8ff6ff"); g.globalAlpha = 1; }
    oval(g, 3.4, 0, 3.4, 5, 0, INK); oval(g, 3.8, 0, 2.5 + glow, 3.9 + glow, 0, glow > 0.05 ? "#eaffff" : "#59d8f0"); g.restore();
  }
  function gear(g, m, J, a) {
    const { x, y } = J.hF;
    if (m.wpn === "stoss") return;                    // sitzt auf den Händen, siehe draw()
    if (m.wpn === "bogen") { const dr = m.st === "draw"; bow(g, x, y, dr ? m.nk : a, dr ? clamp(x - J.hB.x - 9, 0, 32) : 0, dr || (!m.cd && m.st === "free")); }
    else if (m.wpn === "lasso") {
      if (m.st === "swirl") { const t = m.ft * 0.5, ex = x + Math.cos(t) * 12, ey = y - 15 + Math.sin(t) * 3; rope(g, [[x, y], [ex, ey]], 3); loop(g, x + Math.cos(t) * 15, y - 17, 35, 9.5 + Math.sin(t) * 2, Math.sin(t) * 0.12); }
      else if (m.st !== "cast" && m.st !== "swing") coil(g, x, y);
    } else sword(g, x, y, a);
  }

  function mouth(g, mood, dead) {
    if (mood === "schreck" || dead) { oval(g, 7, 8.4, 3.6, 4.6, 0, "#5a1230"); oval(g, 7, 10.6, 2.4, 1.8, 0, "#ff8fa0"); }
    else if (mood === "irre" || mood === "juhu") {
      g.fillStyle = "#5a1230"; g.beginPath(); g.moveTo(-2, 4.5); g.quadraticCurveTo(8, 7, 14, 3); g.quadraticCurveTo(12, 14.5, 4, 13); g.quadraticCurveTo(-2, 11, -2, 4.5); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.moveTo(0, 5); g.quadraticCurveTo(8, 7, 13, 3.8); g.lineTo(12, 6.6); g.quadraticCurveTo(7, 9, 0.8, 7.8); g.fill();
    } else if (mood === "wut") { g.fillStyle = "#fff"; g.beginPath(); g.roundRect(1, 5.4, 11, 5, 2); g.fill(); g.strokeStyle = "#5a1230"; g.lineWidth = 1.5; g.stroke(); g.beginPath(); g.moveTo(1, 8); g.lineTo(12, 8); g.stroke(); }
    else if (mood === "wirr") { g.strokeStyle = "#5a1230"; g.lineWidth = 2.2; g.lineCap = "round"; g.beginPath(); g.moveTo(0, 9); g.quadraticCurveTo(3, 5, 6, 9); g.quadraticCurveTo(9, 12, 12, 8); g.stroke(); }
    else { g.strokeStyle = "#5a1230"; g.lineWidth = 2; g.lineCap = "round"; g.beginPath(); g.moveTo(3, 8); g.quadraticCurveTo(8, 6.6, 12, 8.2); g.stroke(); }
  }
  function eyesDraw(g, m, noEyes, list) {
    const { mood, dead } = m, px = (m.look || 0) * 2, py = (m.lookY || 0) * 2;
    const big = mood === "schreck" || dead ? 1.24 : mood === "irre" || mood === "juhu" ? 1.1 : 1, one = list.length === 1;
    const shut = m.blink < 0 && !dead && mood !== "schreck";
    list.forEach(([x, y, r], i) => {
      if (noEyes) return circ(g, x, y, r * 0.74, "#5a1230");
      circ(g, x, y, r * big + 1, "rgba(60,10,40,.28)"); circ(g, x, y, r * big, "#fff");
      if (shut) { circ(g, x, y, r * big + 0.4, m.c.base); g.strokeStyle = m.c.deep; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - r, y + 1); g.lineTo(x + r, y + 1); g.stroke(); return; }
      if (mood === "wirr") { g.strokeStyle = "#17202b"; g.lineWidth = r * 0.24; g.beginPath(); for (let a = 0; a < 11; a += 0.5) g.lineTo(x + Math.cos(a) * a * r * 0.075, y + Math.sin(a) * a * r * 0.075); g.stroke(); return; }
      circ(g, x + px * r / 5.6, y + py * r / 5.6, r * (mood === "schreck" ? 0.3 : mood === "irre" ? (i ? 0.38 : 0.55) : 0.46), "#17202b");
      circ(g, x + px * r / 5.6 - r * 0.16, y + py * r / 5.6 - r * 0.18, r * 0.13, "#fff");
      if (mood === "wut" || mood === "ruhig") {     // schweres Lid statt gemaltem Strich
        const t = mood === "wut" ? 0.42 : 0.12, tilt = mood === "wut" ? (one ? 0.3 : i ? -0.12 : 0.42) : 0.08;
        g.save(); g.beginPath(); g.arc(x, y, r * big + 0.6, 0, 7); g.clip(); g.translate(x, y); g.rotate(tilt);
        g.fillStyle = m.c.base; g.fillRect(-r * 2, -r * 2.2, r * 4, r * (1.35 + t)); g.fillStyle = m.c.deep; g.fillRect(-r * 2, -r * (0.85 - t), r * 4, 1.7); g.restore();
      }
    });
  }
  // Fingerabdrücke in der Knete
  const print = (g, x, y, a, c) => { g.save(); g.translate(x, y); g.rotate(a); g.strokeStyle = c; g.lineWidth = 0.9; g.globalAlpha = 0.55; for (const q of [2, 3.9, 5.8]) { g.beginPath(); g.arc(0, 0, q, -2.5, 0.2); g.stroke(); } g.globalAlpha = 1; g.restore(); };

  /* ---------- Frisuren ---------- wx, wy = Nachschwung der Haarspitzen */
  const HAIR = ["glatze", "iro", "afro", "locken", "cap", "hoerner", "vokuhila"];
  const pick = (wish, n) => (HAIR.includes(wish) ? wish : HAIR[((n % HAIR.length) + HAIR.length) % HAIR.length]);
  const INK = "#17353d";
  const shape = (g, col, fn, line = 3) => { g.beginPath(); fn(); g.closePath(); g.lineJoin = "round"; if (line) { g.strokeStyle = INK; g.lineWidth = line; g.stroke(); } g.fillStyle = col; g.fill(); };
  const curls = (g, list, r, col, hi, wx, wy) => {
    for (const [x, y, q = 1] of list) circ(g, x + wx * (-y / 34), y + wy * (-y / 40), r * q + 1.5, INK);
    for (const [x, y, q = 1] of list) circ(g, x + wx * (-y / 34), y + wy * (-y / 40), r * q, col);
    g.strokeStyle = hi; g.lineWidth = 1.5; g.lineCap = "round";
    for (const [x, y, q = 1] of list) { g.beginPath(); g.arc(x + wx * (-y / 34), y + wy * (-y / 40), r * q * 0.52, 2.6, 5.4); g.stroke(); }
  };
  const AFRO = Array.from({ length: 13 }, (_, i) => { const a = 2.35 + i * 0.335; return [-3 + Math.cos(a) * 18, -8 + Math.sin(a) * 18.5]; });
  function hairBack(g, m) {
    const { x: wx, y: wy } = m.hw;
    if (m.hair === "afro") { curls(g, AFRO, 7.6, "#3a2130", "#7a4a55", wx, wy); circ(g, -3 + wx * 0.25, -9 + wy * 0.2, 19, "#3a2130"); }
    else if (m.hair === "vokuhila") shape(g, "#b5622a", () => { g.moveTo(-6, -12); g.quadraticCurveTo(-19, -8, -17, 6); g.quadraticCurveTo(-19 + wx * 0.4, 15 + wy * 0.3, -26 + wx, 22 + wy); g.lineTo(-19 + wx * 0.9, 21 + wy); g.lineTo(-18 + wx * 0.9, 27 + wy); g.lineTo(-11 + wx * 0.7, 21 + wy * 0.8); g.lineTo(-7 + wx * 0.6, 24 + wy * 0.8); g.quadraticCurveTo(-3, 10, -3, 0); });
    else if (m.hair === "hoerner") shape(g, "#a3142f", () => { g.moveTo(3, -11); g.quadraticCurveTo(5, -22, 13 + wx * 0.1, -25); g.quadraticCurveTo(12, -17, 11, -8); });
  }
  function hairFront(g, m) {
    const { x: wx, y: wy } = m.hw, c = m.c;
    if (m.hair === "iro") {
      const tip = [[-17, -13], [-14, -25], [-7, -33], [2, -36], [10, -31]];
      shape(g, "#2fd66b", () => { g.moveTo(-14, -2); tip.forEach(([x, y], i) => { g.lineTo(x + wx * (0.35 - y / 60), y + wy * 0.5); if (i < 4) g.lineTo((x + tip[i + 1][0]) / 2 + 1.5 + wx * 0.3, (y + tip[i + 1][1]) / 2 + 8 + wy * 0.2); }); g.lineTo(9.5, -9.5); g.quadraticCurveTo(-3, -16, -14, -2); });
      g.strokeStyle = "#b6ffc9"; g.lineWidth = 2; g.lineCap = "round"; for (const [x, y] of tip.slice(1, 4)) { g.beginPath(); g.moveTo(x * 0.75 + 1, y * 0.62); g.lineTo(x + wx * 0.6 + 1, y + 6 + wy * 0.4); g.stroke(); }
    } else if (m.hair === "afro") {
      shape(g, "#3a2130", () => { g.moveTo(-15, 2); g.quadraticCurveTo(-18, -18, 0, -19); g.quadraticCurveTo(12, -18, 12, -10.5); g.quadraticCurveTo(2, -13, -5, -8); g.quadraticCurveTo(-9, -4, -9, 4); }, 0);
      g.strokeStyle = "#ff8a1f"; g.lineWidth = 3; g.lineCap = "round"; g.save(); g.translate(-11 + wx * 0.5, -22 + wy * 0.4); g.rotate(-0.5); g.beginPath(); g.moveTo(-5, -5); g.lineTo(6, -5); g.stroke(); g.lineWidth = 1.7; for (const k of [-4, -1, 2, 5]) { g.beginPath(); g.moveTo(k, -5); g.lineTo(k, 5); g.stroke(); } g.restore();       // Kamm steckt drin
    } else if (m.hair === "locken") {
      // Taper Fade: Seiten laufen nach unten aus, oben Locken, die in die Stirn fallen
      g.save(); g.beginPath(); g.ellipse(0, 0, 13.8, 14.6, 0, 0, 7); g.clip(); for (const [y, q] of [[-9, 0.85], [-5, 0.55], [-1.5, 0.3], [2, 0.14]]) { g.globalAlpha = q; g.fillStyle = "#2b1a24"; g.fillRect(-15, y - 4, 10.5, 4); } g.globalAlpha = 1; g.restore();
      curls(g, [[-11, -11], [-6, -16.5, 1.05], [0, -19, 1.1], [6, -17.5, 1.05], [-4, -11.5], [2, -13], [8, -12.5], [13, -12.5, 0.85], [14, -8, 0.62]], 5.2, "#2b1a24", "#81505a", wx * 0.7, wy * 0.6);
    } else if (m.hair === "cap") cap(g);
    else if (m.hair === "hoerner") {
      shape(g, "#e0263f", () => { g.moveTo(-11, -8); g.quadraticCurveTo(-13, -22, -4 + wx * 0.1, -28); g.quadraticCurveTo(-5, -19, -1, -12.5); g.quadraticCurveTo(-6, -11, -11, -8); });
      g.strokeStyle = "#ff93a0"; g.lineWidth = 2; g.lineCap = "round"; g.beginPath(); g.moveTo(-8.6, -12); g.quadraticCurveTo(-9, -19, -5.6, -23); g.stroke();
    } else if (m.hair === "vokuhila") {
      shape(g, "#d98236", () => { g.moveTo(-15, 5); g.quadraticCurveTo(-19, -14, -4, -19 + wy * 0.2); g.quadraticCurveTo(9, -22 + wy * 0.3, 14 + wx * 0.2, -12); g.lineTo(9, -12.5); g.lineTo(7, -8.5); g.lineTo(3, -12); g.lineTo(-1, -8.5); g.quadraticCurveTo(-7, -7, -8, 2); });
      g.strokeStyle = "#ffc07a"; g.lineWidth = 1.8; g.lineCap = "round"; g.beginPath(); g.moveTo(-12, -8); g.quadraticCurveTo(-8, -15, 2, -17); g.stroke();
    }
  }
  /* Protz-Cap: eigenes Muster, kein echtes Logo */
  function cap(g) {
    shape(g, "#7a4b2a", () => { g.moveTo(5, -11); g.quadraticCurveTo(19, -14, 25, -7.5); g.quadraticCurveTo(16, -8.5, 5, -6.5); });
    shape(g, "#e9cf9a", () => { g.moveTo(-14.5, -5); g.quadraticCurveTo(-16, -21, 0, -21.5); g.quadraticCurveTo(13, -20, 13, -8.5); g.quadraticCurveTo(0, -11.5, -14.5, -5); });
    g.fillStyle = "#a8743c"; for (const [x, y] of [[-10, -11], [-6, -16.5], [-3.5, -11.5], [9, -12.5]]) { g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x + 1.7, y); g.lineTo(x, y + 2); g.lineTo(x - 1.7, y); g.fill(); }
    g.fillStyle = "#ffc61f"; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(-0.5, -12); g.lineTo(-1.4, -18); g.lineTo(1, -15.6); g.lineTo(3, -19); g.lineTo(5, -15.6); g.lineTo(7.4, -18); g.lineTo(6.5, -12); g.closePath(); g.fill(); g.stroke(); circ(g, -1, -22, 1.8, "#7a4b2a");
  }

  function headDraw(g, m, x, y, a, o = {}) {
    const c = m.c;
    g.save(); g.translate(x, y); g.rotate(a); hairBack(g, m);
      oval(g, 0, 0, 13.8, 14.6, 0, c.shade); oval(g, 0.8, -1.2, 12.8, 13.3, 0, c.base); oval(g, -4.5, -8.5, 4.4, 2.8, -0.6, c.light);
      oval(g, -8.8, 1.5, 3, 3.8, 0, c.shade); print(g, -5, 8, 0.6, c.shade);
      hairFront(g, m); mouth(g, m.mood, m.dead); eyesDraw(g, m, o.noEyes, [[2.4, -3, 6], [11.6, -3, 5.3]]);
    g.restore();
  }

  function torso(g, m, J, o) {
    const c = m.c, { hip, chest, head } = J;
    const a = Math.atan2(chest.y - hip.y, chest.x - hip.x) + Math.PI / 2, l = Math.hypot(chest.x - hip.x, chest.y - hip.y);
    const stains = () => { for (const q of m.stains) oval(g, q.x, -q.y * l, q.r, q.r * 0.8, q.a, q.c); };
    g.save(); g.translate(hip.x, hip.y); g.rotate(a);
    const blob = (q, col) => {
      g.fillStyle = col; g.beginPath(); g.moveTo(-9 + q, -l - 5 + q); g.bezierCurveTo(-4, -l - 12 + q, 8, -l - 11 + q, 10 - q, -l - 1);
      g.bezierCurveTo(12 - q, -l * 0.6, 16 - q, -8, 13.5 - q, 2); g.bezierCurveTo(10 - q, 12 - q, -9 + q, 12 - q, -12.5 + q, 2); g.bezierCurveTo(-14 + q, -8, -11 + q, -l * 0.6, -9 + q, -l - 5 + q); g.fill();
    };
    blob(0, c.shade); g.save(); g.translate(0.8, -0.8); blob(1.6, c.base); g.restore();
    oval(g, -4.5, -l + 1, 2.4, 6, 0.15, c.light); print(g, 3, -l * 0.55, 1, c.shade); stains();
    g.fillStyle = m.pants; g.beginPath(); g.moveTo(-13, -5); g.quadraticCurveTo(0, -1, 14, -5); g.quadraticCurveTo(16, 6, 9, 10); g.quadraticCurveTo(0, 13, -9, 10); g.quadraticCurveTo(-15, 6, -13, -5); g.fill();
    g.strokeStyle = "#fff"; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-12.5, -3.4); g.quadraticCurveTo(0, 0.6, 13.6, -3.4); g.stroke();
    g.restore();
  }

  /* J = Gelenke. Wird für lebende Figuren und schlaffe Körper benutzt. */
  function draw(g, m, J, o = {}) {
    const c = m.c, t = T0, bd = o.bend || 1; m.pants = m.hose || t.pants[m.ci];
    const sh = { x: J.chest.x - 1, y: J.chest.y + 1 }, back = { x: sh.x - 5, y: sh.y };
    const legF = { x: J.hip.x + 4, y: J.hip.y + 4 }, legB = { x: J.hip.x - 5, y: J.hip.y + 4 };
    const foot = (p, col) => { g.save(); g.translate(p.x, p.y); g.rotate(o.footA || 0); oval(g, 3, 1 - t.foot[1], t.foot[0], t.foot[1], 0, c.shade); if (col !== c.shade) oval(g, 3.4, 0.2 - t.foot[1], t.foot[0] - 1.4, t.foot[1] - 1.2, 0, col); g.restore(); };
    limb(g, back, J.hB, 40, 0.8 * bd, t.arm - 0.8, c.shade); circ(g, J.hB.x, J.hB.y, t.hand - 0.8, c.shade);
    const gl = o.sw && m.wpn === "stoss", load = m.st === "blast" ? (m.ft < 9 ? m.ft / 9 : Math.max(0, 1 - (m.ft - 9) / 12)) : m.dash ? 1 : 0, turn = (h, s) => (m.st === "blast" ? m.nk : Math.atan2(h.y - s.y, h.x - s.x));
    if (gl) glove(g, J.hB.x, J.hB.y, turn(J.hB, back), load, true);
    limb(g, legB, { x: J.fB.x, y: J.fB.y - 5 }, 42, -0.9 * bd, t.leg - 0.6, c.shade); foot(J.fB, c.shade);
    const legTo = { x: J.fF.x, y: J.fF.y - 5 };
    torso(g, m, J, o);
    limb(g, legF, legTo, 42, -0.9 * bd, t.leg + 2.2, c.shade); limb(g, legF, legTo, 42, -0.9 * bd, t.leg, c.base, c.light); foot(J.fF, c.base);
    limb(g, legF, { x: lerp(legF.x, J.fF.x, 0.3) + 1.5, y: lerp(legF.y, J.fF.y, 0.3) }, 10, 0, 11.5, m.pants);
    headDraw(g, m, J.head.x, J.head.y, o.headA || 0, o);
    if (o.sw) gear(g, m, J, o.sw.a);
    limb(g, sh, J.hF, 42, 0.95 * bd, t.arm + 2.6, c.shade); limb(g, sh, J.hF, 42, 0.95 * bd, t.arm, c.base, c.light);
    circ(g, J.hF.x, J.hF.y, t.hand, c.shade); circ(g, J.hF.x - 0.4, J.hF.y - 0.6, t.hand - 1, c.base); oval(g, J.hF.x - t.hand * 0.3, J.hF.y - t.hand * 0.4, t.hand * 0.3, t.hand * 0.2, -0.6, c.light);
    if (gl) glove(g, J.hF.x, J.hF.y, turn(J.hF, sh), load);
  }

  /*
   * Gnom: klein, langer Kopf, der oben spitz zuläuft (kein Hut!). Der Kopf ist der Bohrer:
   * Beim Angriff kippt der ganze Körper nach vorn, und die Rillen drehen sich.
   */
  function gnomDraw(g, m) {
    const c = m.c, bohrt = m.st === "bohr", flug = bohrt && m.ft >= BOHRT, s = Math.sin(m.cyc * Math.PI * 2) * m.gait, dreh = bohrt ? m.time * (flug ? 5.5 : 3) : 0, w = Math.sin(m.time * 3.4 + m.i) * 0.8, a = m.kipp.x, hoch = flug ? -9 : bohrt ? -5 : 0;
    // Füße
    if (!flug) for (const [x, q, col] of [[-6, -s, c.shade], [6, s, c.base]]) { const fx = x + q * 9, fy = Math.min(0, -Math.max(0, m.ground === false ? 5 : Math.cos(m.cyc * 6.283 + (q === s ? 0 : 3.14)) * 5 * m.gait)); limb(g, { x: x * 0.6, y: -13 }, { x: fx, y: fy - 4 }, 12, 0, 7, c.shade); oval(g, fx + 2.6, fy - 3.6, 8, 4.2, 0, c.deep); oval(g, fx + 2.8, fy - 4.2, 6.6, 3.2, 0, col); }
    g.save(); g.translate(0, -15 + hoch + w * 0.3); g.rotate(a);
    if (flug) { for (const q of [-1, 1]) { const y = 21 + Math.sin(m.time * 26 + q) * 3; limb(g, { x: q * 5, y: 5 }, { x: q * 6, y }, 16, 0, 6.5, c.shade); oval(g, q * 6, y + 2, 4.6, 7, 0, c.base); } }
    if (flug) for (let k = 0; k < 3; k++) { const y = -58 + ((dreh * 26 + k * 22) % 66), r = 9 + (y + 58) * 0.42; g.globalAlpha = 0.85 - (y + 58) / 90; g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.ellipse(0, y, r + 7, 5 + r * 0.16, 0, 0.2, 2.9); g.stroke(); } g.globalAlpha = 1;      // Windringe
    // Hand hinten, Körper, Hand vorn
    const hv = bohrt ? [-13, 9] : [-15 - s * 5, -1 + w], hn = bohrt ? [13, 9] : [16 + s * 5, -1 - w]; limb(g, { x: -7, y: -7 }, { x: hv[0], y: hv[1] }, 14, 0.6, 5.6, c.shade); circ(g, hv[0], hv[1], 4.8, c.shade);
    oval(g, 0, 0, 13, 13.5, 0, c.deep); oval(g, 0.4, -0.6, 11.8, 12.2, 0, c.base); g.fillStyle = "#5b3a26"; g.beginPath(); g.moveTo(-12, 3); g.quadraticCurveTo(0, 8, 12.6, 3); g.lineTo(12, 7.4); g.quadraticCurveTo(0, 12.4, -11.4, 7.4); g.fill(); g.fillStyle = "#ffd257"; g.beginPath(); g.roundRect(0, 4.6, 7, 6, 1.6); g.fill();
    // Kopf: unten rund, nach oben ein gedrehter Kegel mit leicht krummer Spitze
    const kx = bohrt ? 0 : -m.hw.x * 0.5 - 3, ky = -61 - (bohrt ? 3 : m.hw.y * 0.3), L = [-15, -18], R = [15.4, -18];
    for (const q of [-1, 1]) { g.fillStyle = q < 0 ? c.deep : c.shade; g.beginPath(); g.moveTo(q * 11, -25); g.quadraticCurveTo(q * 25, -34 + w, q * 31, -27 + w); g.quadraticCurveTo(q * 22, -17, q * 12, -15); g.fill(); }      // Ohren
    const kegel = (d) => { g.beginPath(); g.moveTo(L[0] - d, L[1]); g.bezierCurveTo(-18 - d, -37, -8 - d, -40, kx - 1.2 - d * 0.5, ky - d * 1.6); g.quadraticCurveTo(kx, ky - 3 - d * 1.8, kx + 1.2 + d * 0.5, ky - d * 1.6); g.bezierCurveTo(9 + d, -40, 18.4 + d, -37, R[0] + d, R[1]); g.bezierCurveTo(16 + d, -4 + d, -15 - d, -4 + d, L[0] - d, L[1]); g.fill(); };
    g.fillStyle = c.deep; kegel(1.8); g.fillStyle = c.base; kegel(0); g.save(); kegelPfad(); g.clip();
    for (let k = 0; k < 4; k++) { const q = ((k + (dreh % 1) + 1) % 4) / 4, y = -37 - q * 25, r = 10 * (1 - q) + 3; g.strokeStyle = c.shade; g.lineWidth = 3.4 * Math.min(1, q * 5 + 0.25) * (1 - q * 0.45); g.beginPath(); g.moveTo(-r - 3 + kx * q, y + 3.5); g.quadraticCurveTo(kx * q, y + 9.5 - q * 4, r + 3 + kx * q, y - 3.5); g.stroke(); }
    g.strokeStyle = c.light; g.lineWidth = 2; g.beginPath(); g.moveTo(-10.5, -22); g.quadraticCurveTo(-11, -34, -4.6, -40); g.stroke(); g.restore();
    function kegelPfad() { g.beginPath(); g.moveTo(L[0], L[1]); g.bezierCurveTo(-18, -37, -8, -40, kx - 1.2, ky); g.lineTo(kx + 1.2, ky); g.bezierCurveTo(9, -40, 18.4, -37, R[0], R[1]); g.closePath(); }
    // Bart, Nase, leuchtende Augen
    g.fillStyle = "#cfe9dc"; g.beginPath(); g.moveTo(-8, -15); g.quadraticCurveTo(4, -11, 16, -15.5); g.quadraticCurveTo(15, -4, 11, 0); g.lineTo(9, -4); g.quadraticCurveTo(7, 4, 4 + w, 7); g.lineTo(2, -2); g.quadraticCurveTo(-2, 2, -4, 3); g.quadraticCurveTo(-9, -6, -8, -14); g.fill(); g.strokeStyle = "#8fb8aa"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(4, -9); g.lineTo(4, 0); g.moveTo(9, -10); g.lineTo(8.6, -4); g.moveTo(-1.6, -9.6); g.lineTo(-2, -2.6); g.stroke();
    if (bohrt || m.mood === "wut" || m.mood === "irre") { g.fillStyle = "#4a0f35"; g.beginPath(); g.ellipse(5.4, -11, 5, 2.6, 0, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.moveTo(2, -12.6); g.lineTo(4.4, -12.9); g.lineTo(3.2, -10); g.moveTo(6.6, -12.9); g.lineTo(9, -12.6); g.lineTo(7.8, -10); g.fill(); }
    const zu = m.blink < 0; for (const [x, r] of [[0.4, 5.2], [11, 4.6]]) { circ(g, x, -25, r + 1.2, "rgba(23,32,43,.75)"); if (zu) { circ(g, x, -25, r, c.shade); continue; } circ(g, x, -25, r, "#eaffb0"); circ(g, x + (m.look || 0) * 1.5 + 0.4, -25 + (m.lookY || 0), 1.8, "#17202b"); }
    if (!zu && (bohrt || m.mood === "wut")) for (const [x, r, q] of [[0.4, 5.2, 0.42], [11, 4.6, -0.42]]) { g.save(); g.beginPath(); g.arc(x, -25, r + 1.5, 0, 7); g.clip(); g.translate(x, -25); g.rotate(q); g.fillStyle = c.base; g.fillRect(-9, -11, 18, 9.4); g.fillStyle = c.deep; g.fillRect(-9, -2.4, 18, 1.5); g.restore(); }
    oval(g, 7, -17.6, 5, 4.2, 0, c.shade); oval(g, 6.3, -18.6, 2.8, 2, -0.4, c.light);
    limb(g, { x: 8, y: -6 }, { x: hn[0], y: hn[1] }, 14, 0.6, 6, c.shade); circ(g, hn[0], hn[1], 5.2, c.shade); circ(g, hn[0] - 0.4, hn[1] - 0.6, 4.2, c.base);
    g.restore();
    if (m.st === "bound") for (const y of [-12, -18, -24]) rope(g, [[-14, y + 2], [0, y + 4], [15, y]], 3);
  }

  function drawLive(g, m) {
    m.c = COL[m.ci];
    g.save(); g.translate(m.x, m.y);
    const fx = Math.abs(m.face) < 0.5 ? 0.5 * (m.face < 0 ? -1 : 1) : m.face;
    g.scale(fx * m.sq.x, m.sq.y);
    if (m.rot.x) { g.translate(0, -15); g.rotate(m.rot.x); g.translate(0, 15); }
    if (m.fx === "gnom") { gnomDraw(g, m); return g.restore(); }
    const lean = Math.atan2(m.chest.x - m.hip.x, m.hip.y - m.chest.y);
    draw(g, m, m, { headA: lean * 0.45 + clamp(m.head.vx * 0.0012, -0.3, 0.3), sw: m.sword && m.st !== "bound" ? { a: m.sw.x } : null });
    if (m.st === "bound") for (const y of [-35, -42, -49]) rope(g, [[m.hip.x - 15, y + 2], [m.hip.x, y + 5], [m.hip.x + 16, y]], 3.4);
    g.restore();
  }

  /* ---------- Schlaffe Körper (Seil-Physik) ---------- */
  const LINKS = [["hip", "chest", 24], ["chest", "head", 20], ["chest", "hF", 38], ["chest", "hB", 36], ["hip", "fF", 36], ["hip", "fB", 36]];
  function ragdoll(m, f, how, dir) {
    m.c = COL[m.ci];
    const r = { m: Object.assign({}, m, { dead: true, mood: "schreck", stains: m.stains.slice() }), dir: f.face, how, t: 0, rest: 0, p: {}, headOff: how === "fist" };
    const push = { stab: [5.6, -4.6], throw: [8.2, -3.6], kick: [10.5, -5.4], fist: [3.4, -3], arrow: [8.6, -3.4], bohr: [8.8, -7.2], slam: [2.4, -7.5], crash: [-3.6, -4.8], water: [0, -1] }[how];
    for (const n of ["hip", "chest", "head", "hF", "hB", "fF", "fB"]) {
      const flat = how === "slam";                      // liegt schon, wenn er aufschlägt
      const x = flat ? m.x + dir * (-m[n].y - 42) : m.x + m.face * m[n].x, y = flat ? m.y - 9 - Math.abs(m[n].x) * 0.4 : Math.min(m.y + m[n].y, how === "water" ? 999 : m.y - 1);
      const up = -m[n].y / 80, j = () => (Math.random() - 0.5) * 2.4;
      const vx = dir * push[0] * (how === "kick" ? 0.7 + up * 0.7 : how === "stab" || how === "throw" || how === "arrow" ? 0.5 + up * 0.55 : 1) + f.vx * 0.25 + j(), vy = push[1] * (0.6 + up * 0.5) + j();
      r.p[n] = { x, y, ox: x - vx, oy: y - vy };
    }
    if (r.headOff) { const h = r.p.head; h.ox = h.x - dir * 5.5; h.oy = h.y + 10.5; r.spin = 0; }
    return r;
  }
  function ragStep(r, MAP, hitFloor, leicht) {
    r.t++;
    if (leicht) { r.klein = clamp((r.t - (r.how === "water" ? 20 : 170)) / (r.how === "water" ? 130 : 50), 0, 1); if (r.klein >= 1) { r.weg = true; return true; } }      // schwerelos: treibt langsam davon
    let e = 0;
    const floor = (x, py) => {
      let y = MAP.pits.some(([a, b]) => x > a && x < b) ? (leicht ? 999 : 46) : 0; if (leicht && r.how === "water") return 999;
      for (const p of [...MAP.plats, ...MAP.solids]) { const o = p.r ? p.y + (x - (p.x0 + p.x1) / 2) ** 2 / (2 * p.r) : p.y; if (!p.mv && x > p.x0 && x < p.x1 && py <= o + 3) y = Math.min(y, o); }
      return y;
    };
    for (const n in r.p) {
      const p = r.p[n], pad = n === "head" ? 13 : n === "hip" ? 10 : n === "chest" ? 9 : 3;
      const zieh = leicht ? (r.how === "water" ? 1 : 0.982) : 0.993; let vx = (p.x - p.ox) * zieh, vy = (p.y - p.oy) * zieh;
      e += Math.abs(vx) + Math.abs(vy);
      const py = p.y; p.ox = p.x; p.oy = p.y; p.x += vx; p.y += vy + (leicht ? (r.how === "water" ? 0.004 : 0.022) : 0.42);
      const fl = floor(p.x, py + pad);
      if (p.y > fl - pad) {
        if (vy > 3 && hitFloor) hitFloor(p.x, fl, vy, n);
        p.y = fl - pad; p.oy = p.y + vy * (n === "head" ? 0.5 : 0.25); p.ox = p.x - vx * (n === "head" && r.headOff ? 0.93 : 0.72);
      }
      if (p.x < 14 || p.x > MAP.w - 14) { p.x = clamp(p.x, 14, MAP.w - 14); p.ox = p.x + vx * 0.4; }
    }
    for (let i = 0; i < 6; i++) for (const [a, b, len] of LINKS) {
      if (r.headOff && b === "head") continue;
      const p = r.p[a], q = r.p[b], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
      const soft = b === "chest" || b === "head";
      if (!soft && d < len) continue;               // Arme und Beine sind Schnüre
      const k = (d - len) / d / 2; p.x += dx * k; p.y += dy * k; q.x -= dx * k; q.y -= dy * k;
    }
    if (r.headOff) r.spin += (r.p.head.x - r.p.head.ox) * 0.07;
    r.rest = e < 3.4 ? r.rest + 1 : 0;
    return r.rest > 14 || r.t > 230;
  }
  function ragDraw(g, r) {
    const J = {}, d = r.dir, o = r.p.hip;
    for (const n in r.p) J[n] = { x: (r.p[n].x - o.x) * d, y: r.p[n].y - o.y };
    g.save(); g.translate(o.x, o.y); g.scale(d, 1); if (r.klein) g.scale(1 - r.klein * 0.92, 1 - r.klein * 0.92); if (r.klein && r.how === "water") g.rotate(r.t * 0.02);
    const a = r.headOff ? r.spin * d : Math.atan2(J.head.x - J.chest.x, J.chest.y - J.head.y);
    const f = Math.atan2(J.fF.x - J.hip.x, -(J.fF.y - J.hip.y)) + Math.PI;
    draw(g, r.m, J, { headA: a, noHead: r.headOff, noEyes: r.how !== "water", footA: -clamp(((f + Math.PI) % (Math.PI * 2)) - Math.PI, -1.5, 1.5) });
    g.restore();
  }
  /* Nur der Kopf (Pfeil am Bildrand, wenn der Gegner nicht im Bild ist) */
  function face(g, i, x, y, k, hair, mood = "wut") { const m = create(i); m.hair = hair; m.c = COL[i]; m.mood = mood; g.save(); g.translate(x, y); g.scale(k, k); headDraw(g, m, -1, 0, 0); g.restore(); }
  return { COL, HAIR, face, cap, glove, create, animate, drawLive, bow, arrow, rope, loop, coil, ragdoll, ragStep, ragDraw, sword, circ, oval, clamp, lerp, spring, P };
})();
