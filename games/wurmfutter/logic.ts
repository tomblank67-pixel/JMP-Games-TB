// @ts-nocheck – eng geschriebene Kampf-Regeln aus dem Prototyp
/*
 * Kampf-Regeln (rein: kein DOM, keine Uhr, kein Math.random).
 * Läuft fest mit 60 Schritten pro Sekunde. Der Zustand ist ein einfaches Objekt,
 * damit er sich für den Online-Modus kopieren und neu durchrechnen lässt (client-netz.ts).
 * Alle Handys rechnen dasselbe: nur + - * / und Vergleiche, kein Math.sin/hypot/pow (je nach Browser anders gerundet).
 * Einzige Ausnahme ist bot(): Der läuft nur auf dem Handy, das den Takt vorgibt, die anderen bekommen seine Tasten.
 * Koordinaten: Boden = 0, nach oben negativ. Figur ist rund 78 hoch.
 *
 * Kern: Stich tötet · Block hält den Stich · Flugkick bricht den Block · Stich fängt den Flugkick ab
 * Waffen: Degen (nah), Bogen (fern: drüber springen oder drunter rollen), Lasso (nur ganz am Ende der Reichweite, Block wehrt ab),
 *         Stoß-Handschuhe (Schockwelle schleudert weg, tödlich gegen Hindernisse und in Löcher; Dash in der Luft)
 * Zu zweit oder zu viert. team[i] sagt, wer zu wem gehört: gleiche Nummer = Partner. Partner haut man nur um, man tötet sie nicht.
 */
export const SIM = (() => {
  const L = 1, R = 2, U = 4, D = 8, A = 16, J = 32, B = 64;
  /* plats: von unten durchspringbar · solids: feste Hindernisse · mv: fährt hin und her · ball: Abrissbirne */
  const mirror = (list, w) => list.flatMap((p) => Array.isArray(p) ? [p, [w - p[1], w - p[0]]] : p.x !== undefined ? [p, { ...p, x: w - p.x }] : [p, { ...p, x0: w - p.x1, x1: w - p.x0 }]);
  const planet = (x, y, r, b) => ({ x0: x - b, x1: x + b, y, r });      // oben rund: b = halbe Breite zum Stehen
  const MAPS = {
    bad: {
      id: "bad", w: 1700, start: [560, 735], pits: [[795, 895]], wet: [[500, 690], [1010, 1120]], solids: [{ x0: 418, x1: 466, y: -52 }, { x0: 1150, x1: 1198, y: -52 }],
      plats: [{ x0: 230, x1: 390, y: -64 }, { x0: 1240, x1: 1420, y: -54, spring: 1 }],
    },
    bau: {
      id: "bau", w: 1560, start: [470, 640], pits: [[718, 802]], wet: [],
      solids: [{ x0: 1230, x1: 1350, y: -64 }, { x0: 235, x1: 320, y: -46 }],
      plats: [
        { x0: 90, x1: 420, y: -110 }, { x0: 540, x1: 690, y: -110 }, { x0: 900, x1: 1200, y: -110 },
        { x0: 290, x1: 600, y: -220 }, { x0: 1060, x1: 1400, y: -220 }, { x0: 130, x1: 330, y: -330 },
        { x0: 705, x1: 815, y: -140, mv: [0, 135, 420] }, { x0: 640, x1: 800, y: -330, mv: [225, 0, 560] },
      ],
      ball: { x: 1060, y: -590, len: 530, r: 27, amp: 0.5, per: 300 },
    },
    // Die großen Fassungen für vier: breiter, eine Etage mehr, mehrere Wege
    bad4: {
      id: "bad", w: 2600, start: [560, 2040, 1130, 1470], pits: mirror([[760, 860]], 2600), wet: [[545, 665], [1240, 1360], [1935, 2055]],
      solids: mirror([{ x0: 400, x1: 448, y: -52 }], 2600),
      plats: [...mirror([{ x0: 150, x1: 330, y: -64 }, { x0: 905, x1: 1075, y: -54, spring: 1 }, { x0: 620, x1: 960, y: -222 }], 2600), { x0: 1160, x1: 1440, y: -112 }, { x0: 1205, x1: 1395, y: -224 }, { x0: 1235, x1: 1365, y: -336 }],
    },
    bau4: {
      id: "bau", w: 2440, start: [300, 2140, 960, 1480], pits: mirror([[718, 802]], 2440), wet: [],
      solids: mirror([{ x0: 235, x1: 320, y: -46 }], 2440),
      plats: [
        ...mirror([{ x0: 90, x1: 420, y: -110 }, { x0: 540, x1: 690, y: -110 }, { x0: 290, x1: 600, y: -220 }, { x0: 130, x1: 330, y: -330 }, { x0: 870, x1: 1100, y: -176 }], 2440),
        { x0: 1080, x1: 1360, y: -286 }, { x0: 705, x1: 815, y: -140, mv: [0, 135, 420] }, { x0: 1625, x1: 1735, y: -140, mv: [0, -135, 420] }, { x0: 660, x1: 820, y: -330, mv: [170, 0, 560] }, { x0: 1620, x1: 1780, y: -330, mv: [-170, 0, 560] },
      ],
      ball: { x: 1220, y: -640, len: 580, r: 27, amp: 0.3, per: 300 },
    },
    // Weltraum: eine große Station in der Mitte (offen = links und rechts nur Leere), kleine Planeten (r = Radius, oben rund) führen
    // nach oben zur Aussichtsplattform. Alle Abstände gehen auch ohne die geringe Schwerkraft (g).
    all: {
      id: "all", w: 2000, g: 0.6, top: -460, offen: true, start: [780, 1220], pits: [[-200, 480], [1520, 2200]], wet: [], solids: [{ x0: 972, x1: 1028, y: -50 }],
      plats: [
        ...mirror([{ x0: 590, x1: 770, y: -115 }, planet(335, -62, 88, 58), planet(150, -170, 72, 47), planet(375, -282, 62, 41), planet(625, -345, 70, 46)], 2000),
        { x0: 770, x1: 1230, y: -230, dach: 1 }, { x0: 940, x1: 1060, y: -345, mv: [150, 0, 620] }, { x0: 790, x1: 1210, y: -460 },
      ],
    },
    all4: {
      id: "all", w: 2800, g: 0.6, top: -575, offen: true, start: [760, 2040, 1180, 1620], pits: [[-200, 610], [2190, 3000]], wet: [], solids: mirror([{ x0: 1010, x1: 1066, y: -50 }], 2800),
      plats: [
        ...mirror([{ x0: 730, x1: 930, y: -115 }, { x0: 960, x1: 1240, y: -230, dach: 1 }, planet(450, -62, 92, 60), planet(235, -172, 78, 51), planet(465, -284, 66, 43), planet(740, -304, 60, 42), planet(620, -410, 58, 38), planet(945, -400, 66, 43), planet(1090, -490, 54, 36)], 2800),
        { x0: 1300, x1: 1500, y: -115 }, { x0: 1340, x1: 1460, y: -345, mv: [150, 0, 620] }, { x0: 1170, x1: 1630, y: -460 },
      ],
    },
    // Hexenwald: keine Löcher. In der Mitte steht der Zauberpilz (zauber), rundherum Äste und Baumpilze
    wald: {
      id: "wald", w: 1700, top: -345, start: [560, 1140], pits: [], wet: [],
      solids: mirror([{ x0: 420, x1: 476, y: -50 }], 1700),
      plats: [
        { ...planet(850, -60, 130, 60), zauber: 1 },
        ...mirror([{ x0: 90, x1: 320, y: -112 }, { x0: 530, x1: 680, y: -118 }, { x0: 290, x1: 470, y: -228 }, { x0: 520, x1: 690, y: -345 }], 1700), { x0: 730, x1: 970, y: -236 },
      ],
    },
    wald4: {
      id: "wald", w: 2500, top: -350, start: [560, 1940, 1010, 1490], pits: [], wet: [],
      solids: mirror([{ x0: 700, x1: 756, y: -50 }], 2500),
      plats: [
        { ...planet(1250, -60, 130, 60), zauber: 1 },
        ...mirror([{ x0: 80, x1: 320, y: -112 }, { x0: 460, x1: 630, y: -118 }, { x0: 860, x1: 1040, y: -118 }, { x0: 250, x1: 440, y: -228 }, { x0: 620, x1: 850, y: -236 }, { x0: 440, x1: 610, y: -345 }, { x0: 900, x1: 1070, y: -350 }], 2500),
        { x0: 1100, x1: 1400, y: -236 },
      ],
    },
    // Kolosseum: offener Sand ohne Löcher, links und rechts je eine Tribüne als Treppe, dazwischen Säulenreste
    kol: {
      id: "kol", w: 1700, top: -300, start: [640, 1060], pits: [], wet: [],
      solids: mirror([{ x0: 560, x1: 606, y: -50 }], 1700),
      plats: [...mirror([{ x0: 0, x1: 330, y: -108 }, { x0: 0, x1: 190, y: -216 }, { x0: 430, x1: 540, y: -150 }], 1700), { x0: 700, x1: 1000, y: -118 }],
    },
    kol4: {
      id: "kol", w: 2500, top: -390, start: [600, 1900, 1090, 1410], pits: [], wet: [],
      solids: mirror([{ x0: 640, x1: 686, y: -50 }, { x0: 1010, x1: 1056, y: -50 }], 2500),
      plats: [
        ...mirror([{ x0: 0, x1: 440, y: -108 }, { x0: 0, x1: 290, y: -216 }, { x0: 0, x1: 150, y: -324 }, { x0: 520, x1: 620, y: -160 }, { x0: 780, x1: 960, y: -112 }, { x0: 860, x1: 990, y: -224 }], 2500),
        { x0: 1080, x1: 1420, y: -140 }, { x0: 1130, x1: 1370, y: -252 },
      ],
    },
    // Schloss: hoch statt breit. Schacht mit Stacheln links, Kronleuchter (luster: y = Unterkante, top = Haken der Kette, r = halbe Breite)
    sch: {
      id: "sch", w: 1400, tief: 44, top: -462, start: [500, 900], pits: [[150, 262]], wet: [],
      solids: [{ x0: 1130, x1: 1196, y: -52 }],
      plats: [
        { x0: 0, x1: 140, y: -112 }, { x0: 300, x1: 520, y: -120 }, { x0: 880, x1: 1080, y: -120 }, { x0: 1240, x1: 1400, y: -112 },
        { x0: 150, x1: 380, y: -236 }, { x0: 1010, x1: 1260, y: -236 }, { x0: 390, x1: 600, y: -350 }, { x0: 800, x1: 1010, y: -350 }, { x0: 590, x1: 810, y: -462 },
      ],
      luster: [{ x: 700, y: -168, top: -452, r: 64 }],
    },
    sch4: {
      id: "sch", w: 2100, tief: 44, top: -462, start: [430, 1670, 860, 1240], pits: [[150, 262]], wet: [],
      solids: [...mirror([{ x0: 716, x1: 782, y: -52 }], 2100), { x0: 1860, x1: 1926, y: -52 }],
      plats: [
        ...mirror([{ x0: 0, x1: 140, y: -112 }, { x0: 300, x1: 500, y: -120 }, { x0: 150, x1: 440, y: -236 }, { x0: 340, x1: 540, y: -350 }, { x0: 720, x1: 880, y: -350 }, { x0: 520, x1: 740, y: -462 }], 2100),
        { x0: 880, x1: 1220, y: -120 }, { x0: 800, x1: 1300, y: -236 }, { x0: 930, x1: 1170, y: -462 },
      ],
      luster: mirror([{ x: 630, y: -168, top: -452, r: 64 }], 2100),
    },
    // Geisterschiff: Deck in der Mitte, links und rechts je ein Beiboot. Ins Wasser fällt man nur in den schmalen Spalten
    // dazwischen und ganz außen. woge = alle 30 s rollt eine Riesenwelle übers Deck, oben in den Masten bleibt man trocken
    geist: {
      id: "geist", w: 1700, top: -345, offen: true, woge: 1, start: [620, 1080], pits: [[-200, 48], [232, 300], [1400, 1468], [1652, 1900]], wet: [],
      solids: mirror([{ x0: 520, x1: 570, y: -48 }], 1700),
      plats: [...mirror([{ x0: 312, x1: 470, y: -108 }, { x0: 600, x1: 765, y: -118 }, { x0: 450, x1: 625, y: -228 }], 1700), { x0: 735, x1: 965, y: -232 }, { x0: 795, x1: 905, y: -345 }],
    },
    geist4: {
      id: "geist", w: 2500, top: -345, offen: true, woge: 1, start: [560, 1940, 1090, 1410], pits: [[-200, 48], [232, 300], [2200, 2268], [2452, 2700]], wet: [],
      solids: mirror([{ x0: 836, x1: 886, y: -48 }], 2500),
      plats: [
        ...mirror([{ x0: 312, x1: 490, y: -108 }, { x0: 312, x1: 420, y: -216 }, { x0: 600, x1: 790, y: -118 }, { x0: 520, x1: 700, y: -230 }, { x0: 640, x1: 750, y: -345 }, { x0: 930, x1: 1100, y: -118 }, { x0: 820, x1: 1000, y: -232 }], 2500),
        { x0: 1160, x1: 1340, y: -118 }, { x0: 1090, x1: 1410, y: -232 }, { x0: 1195, x1: 1305, y: -345 },
      ],
    },
    // Drachenhöhle: Goldberg in der Mitte, Lavaspalten, genau drei Etagen (Boden, Mitte, Oben). drache = nach einigen Kills brennt eine davon
    drache: {
      id: "drache", w: 1700, tief: 44, drache: 1, start: [580, 1120], pits: [[336, 424], [1276, 1364]], wet: [],
      solids: [{ x0: 715, x1: 985, y: -50 }, { x0: 775, x1: 925, y: -100 }],
      plats: [...mirror([{ x0: 0, x1: 235, y: -112 }, { x0: 440, x1: 620, y: -118 }, { x0: 120, x1: 330, y: -226 }, { x0: 535, x1: 715, y: -232 }], 1700)],
    },
    drache4: {
      id: "drache", w: 2500, tief: 44, drache: 1, start: [570, 1930, 1050, 1450], pits: [[336, 424], [2076, 2164], [830, 918], [1582, 1670]], wet: [],
      solids: [{ x0: 1100, x1: 1400, y: -50 }, { x0: 1165, x1: 1335, y: -100 }],
      plats: [
        ...mirror([{ x0: 0, x1: 235, y: -112 }, { x0: 440, x1: 660, y: -118 }, { x0: 890, x1: 1050, y: -118 }, { x0: 120, x1: 340, y: -226 }, { x0: 560, x1: 770, y: -232 }, { x0: 900, x1: 1095, y: -232 }], 2500),
      ],
    },
    // Samurai-Tempel: Haus mit zwei Stockwerken und Dach, außen Teiche und rote Tore. papier = Räume hinter Papierwänden (y = Fußboden)
    samurai: {
      id: "samurai", w: 1640, start: [560, 1080], pits: [[282, 356], [1284, 1358]], wet: [[240, 400], [1240, 1400]],
      solids: [{ x0: 792, x1: 848, y: -48 }],
      plats: [...mirror([{ x0: 60, x1: 250, y: -122 }, { x0: 480, x1: 700, y: -234 }], 1640), { x0: 530, x1: 1110, y: -116 }],
      papier: mirror([{ x0: 612, x1: 762, y: 0 }, { x0: 556, x1: 690, y: -116 }], 1640),
    },
    samurai4: {
      id: "samurai", w: 2460, top: -350, start: [610, 1850, 1130, 1330], pits: [[396, 484], [1976, 2064]], wet: [[350, 530], [1930, 2110]],
      solids: mirror([{ x0: 1002, x1: 1058, y: -48 }], 2460),
      plats: [
        ...mirror([{ x0: 70, x1: 280, y: -122 }, { x0: 600, x1: 1080, y: -116 }, { x0: 540, x1: 1010, y: -234 }], 2460),
        { x0: 1120, x1: 1340, y: -130 }, { x0: 1060, x1: 1400, y: -246 }, { x0: 1130, x1: 1330, y: -350 },
      ],
      papier: [...mirror([{ x0: 700, x1: 890, y: 0 }, { x0: 820, x1: 1000, y: -116 }], 2460), { x0: 1130, x1: 1330, y: 0 }],
    },
    // El Dorado: Goldstadt am Meeresgrund unter einer Luftkuppel. quell = Wasserfontänen (y = Öffnung, o = Balkon darüber)
    gold: {
      id: "gold", w: 1700, top: -350, start: [600, 1100], pits: [[482, 546], [1154, 1218]], wet: [[440, 588], [1112, 1260]],
      solids: [{ x0: 745, x1: 955, y: -48 }],
      plats: [...mirror([{ x0: 70, x1: 258, y: -116 }, { x0: 362, x1: 610, y: -116 }, { x0: 212, x1: 408, y: -234 }, { x0: 640, x1: 772, y: -234 }], 1700), { x0: 762, x1: 938, y: -350 }],
      quell: [{ x: 310, y: 0, o: -234 }, { x: 850, y: -48, o: -350 }, { x: 1390, y: 0, o: -234 }],
    },
    gold4: {
      id: "gold", w: 2500, top: -350, start: [620, 1880, 1010, 1490], pits: [[482, 550], [1950, 2018], [786, 850], [1650, 1714]], wet: [[440, 592], [1908, 2060], [744, 892], [1608, 1756]],
      solids: [{ x0: 1090, x1: 1410, y: -50 }, { x0: 1155, x1: 1345, y: -100 }],
      plats: [
        ...mirror([{ x0: 70, x1: 258, y: -116 }, { x0: 362, x1: 620, y: -116 }, { x0: 860, x1: 1050, y: -118 }, { x0: 212, x1: 408, y: -234 }, { x0: 560, x1: 760, y: -234 }, { x0: 940, x1: 1130, y: -234 }], 2500),
        { x0: 1150, x1: 1350, y: -350 },
      ],
      quell: [{ x: 310, y: 0, o: -234 }, { x: 1250, y: -100, o: -350 }, { x: 2190, y: 0, o: -234 }],
    },
    // Fünf Räume nebeneinander, links und rechts gespiegelt (gleich schwer für beide)
    rennen: {
      id: "rennen", w: 5000, room: 1000, goal: 130, start: [2300, 2700],
      pits: [[2455, 2545], ...mirror([[3585, 3665], [4330, 4410], [4640, 4715]], 5000)],
      wet: mirror([[2600, 2690]], 5000),
      solids: mirror([{ x0: 3190, x1: 3290, y: -44 }, { x0: 3800, x1: 3870, y: -66 }], 5000),
      plats: mirror([
        { x0: 2790, x1: 2920, y: -64 }, { x0: 3400, x1: 3560, y: -104 }, { x0: 3610, x1: 3760, y: -178 },
        { x0: 4130, x1: 4300, y: -100 }, { x0: 4330, x1: 4480, y: -196 }, { x0: 4500, x1: 4620, y: -96 },
      ], 5000),
    },
  };
  let MAP = MAPS.bad, PL = [], PO = [], GF = 1, GU = 0.52, GD = 0.64;            // GF = Schwerkraft der Karte, GU/GD = beim Steigen/Fallen
  // Weiches Hin und Her von -1 bis 1, ohne Math.sin (muss auf jedem Handy exakt gleich rechnen)
  /* Höhe einer Plattform an der Stelle x (Planeten sind oben rund) */
  const top = (p, x) => (p.r ? p.y + (x - (p.x0 + p.x1) / 2) * (x - (p.x0 + p.x1) / 2) / (2 * p.r) : p.y);
  const swing = (t, per) => { let q = (t % per) / per; q = q < 0.5 ? q * 2 : 2 - q * 2; return q * q * (3 - 2 * q) * 2 - 1; };
  const platAt = (p, t) => { if (!p.mv) return p; const k = swing(t, p.mv[2]); return { x0: p.x0 + p.mv[0] * k, x1: p.x1 + p.mv[0] * k, y: p.y + p.mv[1] * k, mv: p.mv, spring: p.spring }; };
  const ballAt = (b, t) => { const a = b.amp * swing(t, b.per), a2 = a * a; return { x: b.x + b.len * a * (1 - a2 / 6 + a2 * a2 / 120), y: b.y + b.len * (1 - a2 / 2 + a2 * a2 / 24) }; };
  function load(w) { MAP = MAPS[w.map]; GF = w.extra !== false && MAP.g || 1; GU = G * GF; GD = FALL * GF; PL = MAP.plats.map((p) => platAt(p, w.tick)); PO = MAP.plats.map((p) => platAt(p, Math.max(0, w.tick - 1))); }

  const H = 43;                                  // eine Degenhöhe für alle
  const G = 0.52, FALL = 0.64, RUN = 5.7, GUARD = 3.2, NEAR = 210;
  const REACH = 84, HIT0 = 6, HIT1 = 14, LUNGE_END = 25, ROLL_END = 24, BREAK_END = 36, DOWN_END = 62;
  const SHIELD = { hit: 50, hold: 0.95, need: 35, rest: 26, gain: 0.95 };   // von 100: 2 Treffer oder rund 1,7 s halten

  /* Pausen nach einem Angriff (60 = 1 s) und alles andere, woran die Balance hängt */
  const CD = { stab: 24, kick: 30, punch: 12, throw: 20, bow: 62, lasso: 14, stoss: 26, miss: 42, bow4: 104 };      // zu viert: miss = Stich ins Leere, bow4 = Bogen. Sonst gewinnt im Gedränge, wer blind drückt
  const BOW = { draw: 11, max: 110, speed: 9, cost: 34 };
  const ROPE = { swirl: 12, max: 110, near: 195, far: 285, out: 9, back: 14, walk: 5, arc0: 9, arc1: 44, r: 150 };
  const KICKBREAK = 16;                          // Flugkick aufs Schild: länger taumeln als nach Stichen
  const SAFE = 28;                               // kurz unverwundbar nach dem Landen, endet beim eigenen Angriff
  const STOSS = { at: 9, speed: 15, range: 195, end: 27, power: 14, lift: 2.4, crash: 5 };       // Welle ab Schritt 9; crash = Mindesttempo für den Aufprall
  /* Zauberpilz: alle 15 s bereit. Wer draufspringt, bekommt 8 s lang eine Wirkung. Reihenfolge = Chancen */
  const PILZ = { pause: 900, start: 300, dauer: 480, hoch: 9.4, art: [["lahm", 0.25], ["traege", 0.25], ["schild", 0.3], ["gnom", 0.2]] };
  /* Gnom: Bohrangriff in leichtem Bogen, etwa so weit wie das Lasso. Dabei unverwundbar, nur ein Schild stoppt ihn. */
  const BOHR = { at: 9, end: 36, speed: 10.8, lift: 4.3, g: 0.32, cd: 90, reach: 32, box: 48 };
  /* Riesenwelle: alle per Schritte, warn = so lange vorher läutet die Glocke. Trifft alles, was tiefer als hoch steht, auf der Länge lang */
  const WOGE = { per: 1800, warn: 180, tempo: 14, hoch: 62, lang: 150, schub: 8 };
  /* Wo ist die Welle? Hängt nur an der Zeit: x = Vorderkante, d = Richtung (abwechselnd). null = Ruhe */
  const woge = (t, W) => { const q = t % WOGE.per, n = Math.floor(t / WOGE.per), x = q * WOGE.tempo - 120; return n && x < W + WOGE.lang + 120 ? { d: n % 2 ? 1 : -1, x: n % 2 ? x : W - x, q } : null; };
  /* Drache: wacht nach so vielen Kills auf (Duell / mehr Leute), dann glüht das Maul (glut) auf einer Etage, dann brennt sie (feuer) */
  const DRACHE = { duell: 5, viele: 9, wach: 50, glut: 130, feuer: 48 };
  const etage = (y) => (y > -78 ? 0 : y > -170 ? 1 : 2);
  /* Wasserfontänen: jede alle 15 s, alle 5 s eine andere. Erst blubbert es (warn), dann trägt das Wasser nach oben (an) */
  const QUELL = { per: 900, warn: 66, an: 150, breit: 31, v: 10.5 };
  /* Was macht Fontäne n gerade? Hängt nur an der Zeit: < 0 = blubbert, ≥ 0 = sprudelt seit so vielen Schritten, null = Ruhe */
  const quelle = (t, n) => { const q = (t + n * 300 + 420) % QUELL.per - QUELL.warn; return q < QUELL.an ? q : null; };
  /* Papierwände: weg = so lange bleibt eine zerrissene Wand offen, hoch = Höhe. w.pa zählt pro Wand herunter, 0 = heil */
  const PAPIER = { weg: 900, hoch: 98 };
  const hinter = (w, x, y) => MAP.papier ? MAP.papier.findIndex((q, n) => w.pa[n] === 0 && x > q.x0 && x < q.x1 && y <= q.y + 1 && y > q.y - PAPIER.hoch) : -1;
  const DASH = { up: 11.6, side: 12.5, hold: 9 };
  const WPN = ["degen", "bogen", "lasso", "stoss"];

  const fighter = (x, face) => ({
    x, y: 0, vx: 0, vy: 0, face, st: "free", t: 0, ground: true, plat: -1, coy: 0, sword: true, away: 0,
    prev: 0, held: 0, bA: 0, bJ: 0, bD: 0, sprung: false, airT: 0, hitDone: false, life: 0, hold: 0,
    sh: 100, shT: 0, shP: 0, tired: false, steep: false, dive: 6.5, kv: 2.2, kicked: false, dj: false, dash: 0, dax: 0, day: 0, bc: 0, base: 0,
    wpn: "degen", cd: 0, cdM: 1, tip: 0, sl: null, safe: 0,
    i: 0, tg: 0, fz: 0, hm: 0, by: -1, byT: 0, soft: false, fx: "", fxT: 0, nk: 0, nat: 0,          // nat: gerade von Welle oder Drache erwischt, dafür bekommt der Gegner nichts geschenkt
  });
  /*
   * mode: "arena" (Punkte bis goal, 0 = endlos) oder "rennen" (Spieler 0 will nach rechts, 1 nach links, nur zu zweit)
   * wpn: eine Waffe pro Figur, die Länge bestimmt die Zahl der Spieler · team: z. B. [0, 0, 1, 1]
   */
  const create = ({ seed = 1, stop = 8, map = "bad", mode = "arena", goal = 0, wpn = ["degen", "degen"], team = null as number[] | null, extra = true } = {}) => {
    if (mode === "rennen") map = "rennen";
    const n = mode === "rennen" ? 2 : wpn.length; if (n > 2 && MAPS[map + "4"]) map += "4";
    const S = MAPS[map].start, mid = MAPS[map].w / 2, w = {
      tick: 0, freeze: 0, stop, seed, map, mode, goal, wpn, extra, team: team || wpn.map((_, i) => i), score: wpn.map(() => 0), prio: -1, room: 2, over: null,
      f: wpn.slice(0, n).map((_, i) => fighter(S[i], n === 2 ? (i ? -1 : 1) : S[i] < mid ? 1 : -1)), swords: [], ev: [],
      pilz: extra && MAPS[map].plats.some((p) => p.zauber) ? PILZ.start : -1,      // Schritte bis zur nächsten Wirkung, 0 = bereit, -1 = gibt es nicht
      dr: extra && MAPS[map].drache ? { n: 0, t: 0, z: -1 } : null,      // Drache: Kills seit dem letzten Feuer, Uhr seit dem Aufwachen, Etage
      pa: extra && MAPS[map].papier ? MAPS[map].papier.map(() => 0) : [],
      lu: extra && MAPS[map].luster ? MAPS[map].luster.map((q) => ({ x: q.x, y: q.y, vy: 0, st: "hang", t: 0, by: -1 })) : [],
    };
    w.f.forEach((f, i) => { f.i = i; f.tg = i ? 0 : 1; f.wpn = pick(w, i); });
    w.f.forEach((f) => { f.tg = focus(w, f).i; });
    return w;
  };
  const foes = (w, i, j) => w.team[i] !== w.team[j];
  const points = (w, i) => w.score.reduce((q, v, k) => q + (w.team[k] === w.team[i] ? v : 0), 0);      // Punkte der ganzen Mannschaft
  /* Wen hat die Figur im Blick? Den nächsten Gegner, bevorzugt in Laufrichtung. Zu zweit immer den anderen. */
  function focus(w, f) {
    if (w.f.length === 2) return w.f[1 - f.i];
    const dir = (f.held & R ? 1 : 0) - (f.held & L ? 1 : 0), zielt = f.st === "draw" || f.st === "swirl" || f.st === "aim"; let best = null, bv = 1e9;
    for (const o of w.f) {
      if (o === f || !foes(w, f.i, o.i)) continue;
      const v = Math.abs(o.x - f.x) + Math.abs(o.y - f.y) * 1.6 + (alive(o) ? 0 : 5000) + (o.i === f.tg ? (zielt ? -400 : -45) : 0) + (dir && (o.x - f.x) * dir < 0 ? (zielt ? 900 : 110) : 0);
      if (v < bv) { bv = v; best = o; }
    }
    return best;
  }
  /* Treffer-Pause. Zu zweit hält die ganze Welt an, zu viert nur die Beteiligten. Sonst würde jeder Kampf am anderen Ende alle ausbremsen. */
  function pause(w, n, ...who) { if (w.f.length === 2) w.freeze = n; else for (const f of who) if (f) f.fz = Math.max(f.fz, n); }
  const blame = (f, by) => { f.by = by; f.byT = 200; };        // wer zuletzt getroffen hat, bekommt den Punkt, wenn es danach schiefgeht
  const pick = (w, i) => (w.wpn[i] === "wechsel" ? WPN[Math.floor(rnd(w) * WPN.length)] : w.wpn[i]);
  const cool = (f, n) => { f.cd = f.cdM = f.fx === "traege" ? Math.round(n * 1.5) + 6 : n; };
  const gnom = (f) => f.fx === "gnom";
  const goalDir = (i) => (i ? -1 : 1);
  const rnd = (w) => { w.seed = (Math.imul(w.seed, 1664525) + 1013904223) >>> 0; return w.seed / 4294967296; };
  const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const pitAt = (x, m = 0) => MAP.pits.find(([a, b]) => x > a - m && x < b + m);
  const inPit = (x) => !!pitAt(x);
  const leer = (p) => !!p && (p[0] <= 0 || p[1] >= MAP.w);                    // Leere am Kartenrand: kein anderes Ufer
  const ufer = (p, x, m) => (p[0] <= 0 ? p[1] + m : p[1] >= MAP.w ? p[0] - m : x < (p[0] + p[1]) / 2 ? p[0] - m : p[1] + m);
  const isWet = (x) => MAP.wet.some(([a, b]) => x > a && x < b);
  const alive = (f) => f.st !== "dead" && f.st !== "spawn" && f.st !== "win";

  /* Tasten merken – auch während der Treffer-Pause, damit nichts verloren geht */
  function sense(f, inp) {
    const p = inp & ~f.prev;
    if (p & A) f.bA = 9;
    if (p & J) f.bJ = 9;
    if (p & D) f.bD = 7;
    f.prev = f.held = inp;
  }
  const go = (f, st) => { f.st = st; f.t = 0; f.hitDone = false; f.hm = 0; };

  function support(x, y, py) {        // worauf steht man? → [Höhe, Plattform-Nr.] oder null
    let hit = null;
    for (let i = 0; i < PL.length; i++) {
      const p = PL[i];
      if (x <= p.x0 || x >= p.x1) continue; const h = p.r ? top(p, x) : p.y;
      if (py <= (p.r ? h + 6 : Math.max(p.y, PO[i].y) + 0.01) && y >= h - 0.01 && (!hit || h < hit[0])) hit = [h, i];
    }
    for (const p of MAP.solids) if (x > p.x0 - 8 && x < p.x1 + 8 && py <= p.y + 0.01 && y >= p.y - 0.01 && (!hit || p.y < hit[0])) hit = [p.y, -2];
    if (!hit && !inPit(x) && py <= 0.01 && y >= -0.01) return [0, -1];
    return hit;
  }

  function dropSword(w, f, vx, vy) {
    if (!f.sword) return;
    f.sword = false;
    w.swords.push({ x: f.x + f.face * 24, y: f.y - H, vx, vy, st: "drop", own: -1, a: 0, t: 0, dir: f.face, wpn: f.wpn });
    while (w.swords.length > 6 + w.f.length) w.swords.splice(Math.max(0, w.swords.findIndex((s) => s.st === "rest")), 1);
  }

  function kill(w, v, how, dir, by = -1) {
    const f = w.f[v], duo = w.f.length === 2;
    if (!alive(f) || w.over || f.st === "bohr" && how !== "water") return;
    if (by < 0) by = duo && !f.nat ? 1 - v : f.byT && f.by !== v && foes(w, v, f.by) ? f.by : -1;
    const k = by < 0 ? null : w.f[by];
    dropSword(w, f, dir * 2.5, -5);
    go(f, "dead"); f.fz = 0;
    if (w.dr && !w.dr.t && how !== "feuer") w.dr.n++;
    if (k) w.score[by]++; else if (!f.bc && !f.nat) w.score[v] = Math.max(0, w.score[v] - 1);          // zu viert: selbst schuld kostet einen Punkt (die Abrissbirne nicht)
    if (w.mode === "rennen") w.prio = k.st === "dead" ? -1 : by;                  // Sieger hat Vorfahrt
    if (duo) w.freeze = how === "water" ? 0 : how === "slam" || how === "luster" ? Math.round(w.stop * 1.7) : w.stop; else if (how !== "water" && how !== "arrow" && how !== "throw" && k) pause(w, w.stop, k);
    if (how === "stab" && k && k.st === "lunge") k.t = LUNGE_END - 6;              // und kann sofort los
    w.ev.push({ k: "kill", how, v, by, x: f.x, y: f.y - (how === "stab" ? H : 45), dir, vx: f.vx });
    if (w.mode === "arena" && w.goal && k && points(w, by) >= w.goal) { w.over = { win: by, t: 0 }; w.ev.push({ k: "over", v: by }); }
  }
  function knock(w, i, dir, power, up, how, by = -1) {
    const f = w.f[i];
    go(f, "down");
    f.vx = dir * power; f.vy = -up; f.ground = false; f.plat = -1;
    f.soft = by >= 0 && !foes(w, i, by); if (by >= 0 && !f.soft) blame(f, by);
    if (how !== "welle") pause(w, how === "fist" ? 5 : 7, f, w.f[by]);
    w.ev.push({ k: "knock", x: f.x, y: f.y - 45, dir, v: i, by, hard: how !== "fist", how });
  }

  /* Angriffe gehen auch in der Luft. nk = Neigung der Waffe (Höhe pro Weg nach vorn): zielt dort leicht nach oben oder unten auf den Gegner.
     Vom Boden aus geht alles waagerecht, nur das Lasso folgt auch von unten einem Springer. */
  const LUFT = { lunge: 1, punch: 1, draw: 1, swirl: 1, cast: 1, blast: 1, thrown: 1, aim: 1 };
  const NEIG = { degen: 0.7, bogen: 0.75, lasso: 0.5, stoss: 0.55 };
  const neig = (f, o) => { const ahead = (o.x - f.x) * f.face, m = NEIG[f.wpn]; return (!f.ground || f.wpn === "lasso" && !o.ground) && alive(o) && ahead > 0 ? clamp((o.y - f.y) / Math.max(50, ahead), -m, m) : 0; };

  /* Leichte Zielhilfe: Der Flugkick sinkt so, dass er einen Gegner vor sich auch trifft, statt über ihn wegzusegeln */
  function aim(f, o) {
    const ahead = (o.x - f.x) * f.face, down = o.y - 46 - f.y;
    return alive(o) && ahead > 30 && ahead < 340 && down > 0 && down < 170 ? clamp(down / Math.max(4, (ahead - 26) / 11.5), 2.2, 7) : 2.2;
  }

  function respawn(w, i) {
    const f = w.f[i], o = focus(w, f), many = w.f.length > 2;
    let x;
    if (many) {                                                            // zu viert: dorthin, wo gerade am wenigsten los ist
      let bv = -1e9;
      for (let k = 0; k < 14; k++) {
        const q = 90 + (MAP.w - 180) * (k + rnd(w)) / 14; if (pitAt(q, 30)) continue;
        let v = rnd(w) * 90; for (const e of w.f) if (e !== f && alive(e)) { const d = Math.abs(e.x - q); if (foes(w, i, e.i)) v += Math.min(0, d - 330) * 3 - Math.max(0, d - 700) * 0.12; }
        if (v > bv) { bv = v; x = q; }
      }
    } else if (w.mode === "rennen" && w.prio === 1 - i) {                        // dem Läufer in den Weg
      const d = goalDir(1 - i), end = d > 0 ? MAP.w - MAP.goal - 40 : MAP.goal + 40;
      x = o.x + d * 340;
      if ((x - end) * d > 0) x = end;
      if ((x - o.x) * d < 150) { f.t = 40; return; }                      // zu nah am Ziel: Läufer kommt durch
    } else if (w.mode === "rennen") {
      const r0 = w.room * MAP.room;
      x = o.st === "dead" ? r0 + (i ? 650 : 350) : clamp(o.x - goalDir(i) * 290, r0 + 60, r0 + MAP.room - 60);
    } else if (o.st === "dead") x = i ? MAP.w * 0.62 : MAP.w * 0.36;
    else {
      const right = MAP.w - o.x, left = o.x;
      x = o.x + (right < 340 ? -1 : left < 340 ? 1 : o.x < MAP.w / 2 ? 1 : -1) * 290;
    }
    const pit = pitAt(x, 25);
    if (pit) x = ufer(pit, x, 45);
    const n = fighter(clamp(x, 60, MAP.w - 60), o.x > x ? 1 : -1);
    n.wpn = pick(w, i);
    n.i = i; n.tg = f.tg; n.prev = f.prev; n.held = f.held; n.life = f.life + 1;
    n.y = many || MAP.top ? Math.min(-430, (MAP.top || 0) - 60) : Math.min(-400, o.y - 330); n.vy = GF < 1 ? 7 : 1; n.ground = false; n.st = "spawn";
    w.f[i] = n;
    w.ev.push({ k: "spawn", v: i, x: n.x });
  }

  function update(w, i) {
    const f = w.f[i], o = focus(w, f), many = w.f.length > 2;
    f.tg = o.i;
    if (f.fz) { f.fz--; return; }
    if (f.byT) f.byT--;
    if (f.fxT && alive(f) && !--f.fxT) f.fxT = f.st === "bohr" ? 1 : wirkt(w, f, "");
    f.t++;
    if (f.st === "win") return;
    if (f.st === "dead") { if (f.t >= (w.mode === "rennen" ? 58 : many ? 54 : 72) && !w.over) respawn(w, i); return; }
    const held = f.held, dir = (held & R ? 1 : 0) - (held & L ? 1 : 0);
    const dx = o.x - f.x, to = sign(dx) || f.face;
    const near = alive(o) && Math.abs(dx) < NEAR && Math.abs(o.y - f.y) < 70;
    const wet = f.ground && f.y === 0 && isWet(f.x);
    const acc = wet ? 0.3 : 1.15, fric = wet ? 0.13 : 0.85;
    const steer = (target, k = 1) => { const a = (target === 0 ? fric : acc) * k; f.vx += clamp(target - f.vx, -a, a); };
    const weiter = (target, k) => { if (f.ground) steer(target, k); else steer(dir ? dir * (f.fx === "lahm" ? 4.6 : 6.5) : 0, dir ? 0.3 : 0.05); };      // in der Luft bleibt der Schwung, der Daumen lenkt weiter
    if (f.bc) f.bc--; if (f.nat) f.nat--;
    if (f.safe) f.safe = f.st === "free" || f.st === "block" || f.st === "roll" ? f.safe - 1 : 0;
    if (f.cd && f.st !== "lunge" && f.st !== "draw" && f.st !== "swirl") f.cd--;
    if (f.st === "bound") { f.vx = f.vy = 0; f.bA = f.bJ = f.bD = 0; return; }
    f.hold = held & A ? f.hold + 1 : 0;
    // Schild erholt sich nur, wenn man loslässt
    if (f.st !== "block" && f.st !== "break") { if (f.shT) f.shT--; else f.sh = Math.min(100, f.sh + SHIELD.gain); if (f.tired && f.sh >= 60) f.tired = false; }

    if (f.st === "free") {
      if (f.ground) {
        let sp = w.prio >= 0 && w.prio !== i ? RUN + 0.5 : RUN;      // Verfolger holt langsam auf
        if (near) {
          if (dir === 0 || dir === to) { f.away = 0; f.face = to; sp = o.st === "down" || o.st === "break" || !o.sword ? 5.2 : GUARD; }
          else if (++f.away < 10) { f.face = to; sp = GUARD + 0.3; }
          else f.face = dir;
        } else { f.away = 0; if (dir) f.face = dir; }
        if (!f.sword) sp *= gnom(f) ? 1.16 : 1.08; if (f.fx === "lahm") sp *= 0.68;
        steer(dir * sp);
      } else if (f.dash) { f.dash--; if (!f.day) f.vy = Math.min(f.vy, -0.52); }      // im Dash trägt der Schub, nicht der Daumen
      else steer(dir * (f.fx === "lahm" ? 4.6 : 6.5), dir ? 0.42 : 0.07);

      const gap = f.y === 0 && dir && MAP.pits.some(([a, b]) => (dir > 0 ? f.x <= a && a - f.x < 145 : f.x >= b && f.x - b < 145));
      if (f.bD && f.ground && dir && Math.abs(f.vx) > 2.6 && !gap) startRoll(dir);
      else if (f.bJ && (f.ground || f.coy)) {
        if (held & D && f.ground && dir && !gap) startRoll(dir);
        else if (held & D && f.ground && f.plat >= 0) { f.y += 3; f.ground = false; f.plat = -1; f.bJ = 0; f.coy = 0; }
        else {
          const sprung = f.plat >= 0 && MAP.plats[f.plat].spring;
          f.vy = sprung ? -15.8 : -11.8; f.sprung = !!sprung;
          if (dir) f.vx = dir * (Math.abs(f.vx) > 4.4 ? 7.2 : 5.6) * (f.fx === "lahm" ? 0.72 : 1);          // mit Anlauf deutlich weiter
          f.ground = false; f.plat = -1; f.coy = 0; f.bJ = 0; f.airT = 0;
          w.ev.push({ k: sprung ? "spring" : "jump", v: i, x: f.x, y: f.y });
        }
      } else if (f.bJ && f.wpn === "stoss" && f.sword && !f.dj && f.airT > 5 && !(f.vy > 3 && !(held & (D | U)) && support(f.x, f.y + 30, f.y))) {
        // Stoß-Handschuhe: zweiter Sprung in Richtung des Daumens (ohne Richtung: nach oben)
        const up = held & U ? -1 : held & D ? 1 : 0;
        f.dax = dir; f.day = up || (dir ? 0 : -1); f.dj = true; f.bJ = 0; f.dash = DASH.hold; f.sprung = true;
        f.vx = f.dax ? f.dax * (f.day ? 8.4 : DASH.side) : f.vx * 0.4;
        f.vy = f.day < 0 ? -(f.dax ? 10 : DASH.up) : f.day > 0 ? 13 : -1.6;
        if (dir) f.face = dir;
        w.ev.push({ k: "dash", v: i, x: f.x, y: f.y - 30, dx: f.dax, dy: f.day });
      } else if (f.bJ && !gnom(f) && !f.kicked && !f.cd && f.airT > 5 && !(f.vy > 3 && !(held & D) && support(f.x, f.y + f.vy * 4 + 10, f.y))) {
        // Flugkick: in der Luft nochmal springen (mit Stoß-Handschuhen nach dem Dash). Nur einer pro Sprung, kurz vor dem Boden zählt der Druck schon als nächster Sprung
        f.bJ = 0; f.kicked = true; f.dash = 0;
        if (dir) f.face = dir; else if (near) f.face = to;
        // Liegt der Gegner vor einem am Boden, geht der Kick von selbst schräg nach unten
        const prey = o.st === "down" && o.y >= f.y - 10 && o.y < f.y + 200 && dx * f.face > -10 && Math.abs(dx) < 230;
        f.kv = aim(f, o);
        go(f, "kick"); f.steep = !!(held & D) || prey; f.dive = prey ? clamp(Math.abs(dx) / Math.max(5, (o.y - f.y) / 11), 1, 11) : 6.5;
        w.ev.push({ k: "swish", v: i });
      } else if (f.bA && !f.cd && gnom(f)) {
        f.bA = 0; if (dir) f.face = dir; else if (near) f.face = to;
        go(f, "bohr"); w.ev.push({ k: "bohr", v: i, x: f.x, y: f.y - 20 });
      } else if (f.bA && !f.cd) {
        // Angriff: am Boden wie in der Luft immer mit der eigenen Waffe
        f.bA = 0; f.dash = 0;
        if (f.ground ? near && f.away < 10 : near && (!dir || dir === to)) f.face = to; else if (!f.ground && dir) f.face = dir;
        // Bogen und Lasso: ganz nah dran bleibt nur die Faust
        const fist = !f.sword || (f.wpn !== "degen" && near && Math.abs(dx) < 56 && Math.abs(o.y - f.y) < 34 && (f.wpn !== "stoss" || o.st === "down"));
        go(f, fist ? "punch" : { degen: "lunge", bogen: "draw", lasso: "swirl", stoss: "blast" }[f.wpn]); f.nk = neig(f, o);
        w.ev.push({ k: fist || f.wpn === "degen" ? "swish" : f.st, v: i });
      } else if (f.hold > 24 && f.sword && f.wpn === "degen" && !f.cd) go(f, "aim");           // Knopf blieb gedrückt → ausholen
      if (!f.ground && !f.sprung && f.vy < -5 && !(held & J)) f.vy = -5;     // kurz tippen = kleiner Sprung
      if (held & B && (f.ground || GF < 1 && f.airT > 6) && f.sword && f.st === "free" && !f.tired && f.sh >= SHIELD.need) { go(f, "block"); if (near) f.face = to; w.ev.push({ k: "raise", v: i }); }
    } else if (f.st === "block") {
      if (f.ground) steer(dir * 1.3); else steer(dir * 5, 0.12); f.shT = SHIELD.rest;      // schwerelos auch im Flug
      if (near) f.face = to;
      if (f.shP) f.shP--; else f.sh -= f.fx === "schild" ? SHIELD.hold * 0.38 : SHIELD.hold;
      if (f.sh <= 0) { f.sh = 0; f.tired = true; go(f, "free"); w.ev.push({ k: "tired", v: i, x: f.x, y: f.y - 60 }); }
      else if (!(held & B) || f.bA || f.bJ || !f.ground && GF === 1) go(f, "free");       // aus der Deckung sofort kontern
    } else if (f.st === "bohr") {                     // ducken, dann mit dem Kopf voran
      if (f.t < BOHR.at) { f.vx *= 0.6; if (!f.ground) f.vy = Math.min(f.vy, 0.6); if (dir && f.t < 6) f.face = dir; }
      else if (f.t === BOHR.at) { f.vx = f.face * BOHR.speed; f.vy = -BOHR.lift; f.ground = false; f.plat = -1; w.ev.push({ k: "bohrflug", v: i, x: f.x, y: f.y - 20 }); }
      else { f.vx = f.face * BOHR.speed; if (f.t > BOHR.end) { go(f, "free"); cool(f, BOHR.cd); f.vx *= 0.5; } }
    } else if (f.st === "break") { steer(0, 0.35); if (f.t > BREAK_END) go(f, "free"); }
    else if (f.st === "kick") {                       // kurz ausholen, dann waagerecht losfliegen
      if (f.t < 5) { f.vx *= 0.75; f.vy = -1; }
      else if (f.t === 5) { f.vx = f.face * (f.steep ? f.dive : 11.5); f.kv = aim(f, o); f.vy = f.steep ? 9 : f.kv; w.ev.push({ k: "fly", v: i }); }
      else if (dir === -f.face && f.t > 9) { go(f, "free"); cool(f, CD.kick); f.vx *= 0.35; f.airT = 0; }      // gegenlenken = Notbremse
      else if (f.t > 38 && (!inPit(f.x) || leer(pitAt(f.x)))) { go(f, "free"); cool(f, CD.kick); }
      if (!f.steep && f.t > 5 && f.vy > 0 && f.y > -34 && f.y < 6 && pitAt(f.x + f.vx) && !leer(pitAt(f.x + f.vx))) f.vy = -0.2;      // der Schwung trägt über Gruben
    } else if (f.st === "lunge") {
      if (f.t <= HIT0) f.nk = neig(f, o);
      if (f.t < 5) weiter(0, 0.6);
      if (f.t === 5) { if (f.ground) f.vx = f.face * 7; else { if (f.vx * f.face < 6.6) f.vx = f.face * 6.6; f.vy = Math.min(f.vy, 1.6); } }      // in der Luft: kurz stehen bleiben und zustoßen
      if (f.t > 9) weiter(0, 0.7);
      if (f.t >= LUNGE_END) { const n = many && !f.hitDone ? CD.miss : CD.stab; go(f, "free"); cool(f, n); }
    } else if (f.st === "draw" || f.st === "swirl") {             // spannen / schwingen: tippen reicht, halten zielt
      const bow = f.st === "draw", ready = bow ? BOW.draw : ROPE.swirl;
      weiter(dir * (bow ? 1.3 : ROPE.walk), 1);
      if (f.ground && f.plat === -1 && f.vx && pitAt(f.x + f.vx * 3)) f.vx = 0;        // beim Zielen läuft niemand ins Loch
      if (near || Math.abs(dx) < 700 && alive(o)) f.face = to; else if (dir) f.face = dir;
      f.nk = neig(f, o);
      if (held & B && f.sh >= SHIELD.need && !f.tired) { go(f, "free"); cool(f, 14); }          // abbrechen und decken
      else if (f.t >= ready && (!(held & A) || f.t > (bow ? BOW.max : ROPE.max))) {
        if (bow) {
          w.swords.push({ x: f.x + f.face * 26, y: f.y - H, vx: f.face * BOW.speed, vy: f.nk * BOW.speed, st: "fly", own: i, a: 0, t: 0, dir: f.face, wpn: "pfeil" });
          go(f, "thrown"); cool(f, many ? (GF < 1 ? 138 : CD.bow4) : CD.bow); if (!f.ground) f.vy = Math.min(f.vy, 1); w.ev.push({ k: "shoot", v: i });
        } else { go(f, "cast"); f.tip = 0; if (!f.ground) f.vy = Math.min(f.vy, 1); w.ev.push({ k: "cast", v: i }); }
      }
    } else if (f.st === "blast") {
      weiter(0, 0.5); if (f.t <= STOSS.at) f.nk = neig(f, o);
      f.tip = Math.min(STOSS.range, Math.max(0, (f.t - STOSS.at) * STOSS.speed));
      for (const p of MAP.solids) if (f.y - H > p.y && f.y - H < 0) { const q = f.face > 0 ? p.x0 - f.x : f.x - p.x1; if (q > 0) f.tip = Math.min(f.tip, q); }
      if (f.t === STOSS.at) { if (f.ground) f.vx = -f.face * 2.4; else { f.vx -= f.face * 4; f.vy = Math.min(f.vy, 1); } w.ev.push({ k: "wave", v: i, x: f.x + f.face * 30, y: f.y - H }); }
      if (f.t >= STOSS.end) { go(f, "free"); cool(f, CD.stoss); }
    } else if (f.st === "flung") {                    // weggeschleudert: keine Kontrolle, bis der Schwung weg ist
      if (f.ground) f.vx -= sign(f.vx) * Math.min(Math.abs(f.vx), wet ? 0.12 : 0.42); else f.vx *= 0.992;
      if (f.t > 14 && Math.abs(f.vx) < 3.4) go(f, "free");
    } else if (f.st === "cast") {
      weiter(0, 1);
      f.tip = f.t <= ROPE.out ? ROPE.far * f.t / ROPE.out : Math.max(0, ROPE.far * (1 - (f.t - ROPE.out) / (ROPE.back - ROPE.out)));
      if (f.t >= ROPE.back) { go(f, "free"); cool(f, CD.lasso); }
    } else if (f.st === "swing") { f.vx = 0; if (!f.ground) f.vy = 0; if (f.t > ROPE.arc1 + 12) { go(f, "free"); cool(f, 10); }
    } else if (f.st === "aim") {
      weiter(dir * 1.6, 1);
      if (near) f.face = to; else if (dir) f.face = dir;
      f.nk = neig(f, o);
      if (!(held & A)) {
        if (f.t >= 5) {
          f.sword = false;
          w.swords.push({ x: f.x + f.face * 26, y: f.y - H, vx: f.face * 13.5, vy: f.nk * 13.5, st: "fly", own: i, a: 0, t: 0, dir: f.face, wpn: "degen" });
          go(f, "thrown"); cool(f, CD.throw); w.ev.push({ k: "throw", v: i });
        } else { go(f, "free"); cool(f, 14); }
      }
    } else if (f.st === "thrown") { weiter(0, 1); if (f.t > 9) go(f, "free"); }
    else if (f.st === "punch") {
      if (f.t === 2 && (f.ground || f.vx * f.face < 4.6)) f.vx = f.face * 4.6;
      if (f.t > 5) weiter(0, 0.7);
      if (f.t >= 16) { go(f, "free"); cool(f, CD.punch); }
    } else if (f.st === "roll") {
      f.vx = f.face * 6.1;
      if (f.t >= ROLL_END) { go(f, "free"); f.away = 0; }
    } else if (f.st === "down") {
      if (f.ground) steer(0, 0.4);
      // Rettung: nach dem ersten Schreck mit Springen wegrollen
      if (f.t > 36 && f.ground && f.bJ) { f.bJ = 0; startRoll(dir || -to); } else if (f.t > DOWN_END) go(f, "free");
    } else if (f.st === "stun") { steer(0, 0.45); if (f.t > 14) go(f, "free"); }
    else if (f.st === "land") { steer(0, 0.7); if (f.t > 7) go(f, "free"); }
    else if (f.st === "spawn") steer(dir * 3, 0.3);

    function startRoll(d) { go(f, "roll"); f.face = d; f.bD = f.bJ = 0; w.ev.push({ k: "roll", v: i }); }

    // Bewegung
    const py = f.y, fly = f.st === "flung" && Math.abs(f.vx) >= STOSS.crash ? sign(f.vx) : 0;
    if (!f.ground) { f.vy = Math.min(f.vy + (f.st === "kick" ? (f.steep ? 0.4 : 0.2 * GF) : f.st === "bohr" ? (f.t < BOHR.at ? 0 : BOHR.g) : f.vy < 0 ? GU : GD), 14); f.y += f.vy; f.airT++; }
    const ox = f.x;
    if (f.ground && f.plat >= 0 && PL[f.plat].mv) { f.x += PL[f.plat].x0 - PO[f.plat].x0; f.y = PL[f.plat].y; }   // mitfahren
    f.x = clamp(f.x + f.vx, 26, MAP.w - 26);
    if (w.mode === "rennen") {        // Türen: offen ist nur die nächste in Laufrichtung dessen, der Vorfahrt hat
      const d = w.prio === i ? -goalDir(i) : goalDir(i), door = d > 0 ? (w.room + 1) * MAP.room - 30 : w.room * MAP.room + 30;
      if ((f.x - door) * d > 0 && (ox - door) * d <= 0) { f.x = door; f.vx = 0; }
    }
    for (const p of MAP.solids) if (f.y > p.y + 6 && f.x > p.x0 - 14 && f.x < p.x1 + 14) { f.x = ox < (p.x0 + p.x1) / 2 ? p.x0 - 14 : p.x1 + 14; f.vx = 0; }
    if (f.st === "bohr" && f.t > BOHR.at && !f.vx) { go(f, "stun"); cool(f, BOHR.cd); f.vx = -f.face * 3; w.ev.push({ k: "clink", x: f.x + f.face * 14, y: f.y - 20 }); }      // an Stumpf oder Fels abgeprallt
    if (fly && !f.vx || fly && !MAP.offen && (f.x <= 26 || f.x >= MAP.w - 26)) {        // gegen Kiste, Wand oder geschlossene Tür geknallt
      w.ev.push({ k: "crash", x: f.x + fly * 14, y: f.y - H, dir: fly }); if (f.soft) { f.soft = false; go(f, "down"); f.vx = -fly * 2; f.vy = -3; f.ground = false; f.plat = -1; w.ev[w.ev.length - 1] = { k: "knock", x: f.x, y: f.y - 45, dir: fly, v: i, by: -1, hard: true }; return; }      // vom Partner geschubst: tut nur weh
      kill(w, i, "crash", fly); return;
    }
    const pit = pitAt(f.x);
    if (pit) {
      const out = f.vx > 0 ? pit[1] - f.x : f.x - pit[0];
      // Beim Zustechen oder Blocken fällt man nicht selbst hinein (geschubst werden geht aber)
      if (f.soft && f.y > -30 && !inPit(ox)) { f.x = ox < pit[0] + 1 ? pit[0] : pit[1]; f.vx = 0; }      // der Partner schubst niemanden ins Loch
      else if (f.ground && f.y === 0 && (f.st === "lunge" || f.st === "punch" || f.st === "block") && !inPit(ox)) { f.x = ox < pit[0] + 1 ? pit[0] : pit[1]; f.vx = 0; }
      // knapp zu kurz gesprungen oder gekickt? Dann rettet die Kante
      else if (!f.ground && (f.st === "free" || f.st === "kick" || LUFT[f.st]) && f.vy > 0 && f.y > 0 && py < 14 && Math.abs(f.vx) > 2 && f.vx * dir >= 0 && out < 24) { f.x = f.vx > 0 ? pit[1] + 1 : pit[0] - 1; f.y = 0; }
      else if (f.y > 4) f.x = clamp(f.x, pit[0] + 12, pit[1] - 12);
    } else if (f.y > 4 && py > 0.01) { const q = pitAt(f.x, 60); if (q) f.x = clamp(f.x, q[0] + 12, q[1] - 12); }      // steckt schon unter der Kante
    const sp = f.st === "spawn" && pitAt(f.x, 20);
    if (sp) { f.x = ufer(sp, f.x, 20); f.vx = 0; }      // nie hinein abspringen
    if (f.ground && f.plat >= 0 && PL[f.plat].r && f.x > PL[f.plat].x0 && f.x < PL[f.plat].x1) f.y = top(PL[f.plat], f.x);      // über die Rundung laufen
    const s = f.vy >= 0 || f.ground ? support(f.x, f.y, Math.min(py, f.y)) : null;
    if (f.ground) {
      if (!s) { f.ground = false; f.plat = -1; f.coy = 7; f.vy = 0; f.airT = 0; }
      else f.plat = s[1];
    } else if (s) {
      w.ev.push({ k: "land", v: i, x: f.x, y: s[0], p: f.vy });
      f.y = s[0]; f.plat = s[1]; f.vy = 0; f.ground = true; f.sprung = false;
      if (f.st === "kick") { go(f, "land"); cool(f, CD.kick); f.vx *= 0.75; }
      if (f.st === "bohr" && f.t > BOHR.at) { go(f, "land"); cool(f, BOHR.cd); f.vx *= 0.6; }
      if (w.pilz === 0 && s[1] >= 0 && MAP.plats[s[1]].zauber && f.st !== "spawn" && f.st !== "bound") {      // auf dem Zauberpilz gelandet
        let q = rnd(w), n = 0; while (n < PILZ.art.length - 1 && q >= PILZ.art[n][1]) q -= PILZ.art[n++][1];
        w.pilz = PILZ.pause; f.fxT = PILZ.dauer; wirkt(w, f, PILZ.art[n][0]); go(f, f.st === "down" || f.st === "flung" ? "down" : "free");
        f.vy = -PILZ.hoch; f.ground = false; f.plat = -1; f.sprung = true; f.airT = 0; f.kicked = false;
        w.ev.push({ k: "pilz", v: i, x: f.x, y: f.y, fx: f.fx });
      }
      if (f.st === "spawn") { go(f, "free"); f.safe = many ? 44 : SAFE; f.face = o.x > f.x ? 1 : -1; }
    }
    if (f.ground) { f.base = f.y; f.kicked = f.dj = false; f.dash = 0; }                         // letzte Standhöhe (für die Kamera)
    if (f.soft && f.st !== "down" && f.st !== "flung") f.soft = false;
    if (f.coy) f.coy--;
    if (f.bA) f.bA--; if (f.bJ) f.bJ--; if (f.bD) f.bD--;
    if (f.y > 78 && w.over) go(f, "dead");
    else if (f.y > (MAP.tief || 78)) { w.ev.push({ k: "splash", x: f.x }); kill(w, i, "water", 0); }
  }

  /* Wirkung an oder aus. Ein Gnom hat weder Waffe noch Schild und bekommt danach seine Waffe zurück. */
  function wirkt(w, f, art) {
    if (gnom(f) && art !== "gnom") f.sword = true;
    if (!art) w.ev.push({ k: "fxende", v: f.i, x: f.x, y: f.y - 40, fx: f.fx });
    f.fx = art;
    if (art === "gnom") { f.sword = false; f.cd = 20; f.cdM = BOHR.cd; }
    if (art === "schild") { f.sh = 100; f.tired = false; f.shT = 0; }
    return 0;
  }

  /* Wo kommt eine Figur in der Luft herunter? Für Kamera und Landemarke. */
  function land(w, i) {
    load(w);
    const f = w.f[i], kick = f.st === "kick" && f.t >= 5;
    let { x, y, vx, vy } = f;
    if (f.st === "kick" && !kick) { vx = f.face * (f.steep ? f.dive : 11.5); vy = f.steep ? 9 : f.kv; }
    for (let k = 0; k < (GF < 1 ? 220 : 120); k++) {
      const py = y; vy = Math.min(vy + (f.st === "kick" ? (f.steep ? 0.4 : 0.2 * GF) : f.st === "bohr" ? (f.t < BOHR.at ? 0 : BOHR.g) : vy < 0 ? GU : GD), 14);
      if (f.st === "kick" && !f.steep && vy > 0 && y > -34 && y < 6 && pitAt(x + vx) && !leer(pitAt(x + vx))) vy = -0.2;
      y += vy; x = clamp(x + vx, 26, MAP.w - 26);
      const s = vy > 0 && support(x, y, py);
      if (s) return { x, y: s[0], pit: false };
      if (y > 6) return { x, y: 0, pit: true };
    }
    return { x, y: 0, pit: false };
  }

  const box = (f) => (f.st === "roll" ? (gnom(f) ? 24 : 32) : f.st === "down" ? 26 : gnom(f) ? BOHR.box : 78);
  const facing = (a, b) => a.face === -b.face && (b.x - a.x) * a.face > 0;
  const covers = (a, b) => b.st === "block" && facing(a, b);

  /* Was passiert, wenn a gerade b bedroht? */
  function threat(a, b) {
    if (!alive(a) || !alive(b) || a.hitDone || b.safe || b.st === "bound" || b.st === "bohr" || a.fz) return null;
    if (a.st === "bohr") {                                                       // der Bohrer nimmt jeden mit, der im Weg ist
      if (a.t <= BOHR.at || Math.abs(b.x - a.x) > BOHR.reach || a.y - 36 > b.y || a.y - 2 < b.y - box(b)) return null;
      return covers(a, b) ? (b.t <= 7 ? "parry" : "blocked") : "bohr";
    }
    const ahead = (b.x - a.x) * a.face, lying = b.st === "down" && Math.abs(a.y - b.y) < 34;
    if (a.st === "lunge" && a.sword && a.t >= HIT0 && a.t <= HIT1) {
      if (ahead < -4 || ahead - (gnom(b) ? 4 : 11) > REACH) return null;
      const sy = a.y - H + a.nk * Math.max(0, ahead);
      if (!lying && (sy < b.y - box(b) || sy > b.y)) return null;             // Rolle geht drunter durch
      if (covers(a, b)) return b.t <= 7 ? "parry" : "blocked";
      if (b.st === "lunge" && b.sword && facing(a, b) && b.t >= 3 && b.t <= HIT1 && Math.abs(a.y - b.y) < (a.ground && b.ground ? 16 : 50)) return "clash";
      return "stab";
    }
    if (a.st === "blast" && a.t > STOSS.at) {
      if (a.hm >> b.i & 1) return null;                                        // die Welle trifft jeden nur einmal
      if (a.tip >= STOSS.range + 1 || a.t > STOSS.at + STOSS.range / STOSS.speed + 1 || ahead < -4 || ahead > a.tip + 14 || ahead < a.tip - 34) return null;
      const sy = a.y - H + a.nk * Math.max(0, ahead);
      if (lying || sy < b.y - box(b) || sy > b.y) return null;        // Rolle geht drunter durch, Sprung drüber
      return covers(a, b) ? (b.t <= 7 ? "parry" : "blocked") : "blast";
    }
    if (a.st === "cast" && a.t <= ROPE.out + 1) {                             // Schlinge: nah dran geht sie über den Kopf weg
      const sy = a.y - 50 + a.nk * Math.max(0, ahead), m = b.ground ? 0 : 14;      // Springer sind schwerer zu treffen, dafür ist die Schlinge etwas nachsichtiger
      if (ahead < ROPE.near || Math.abs(ahead - a.tip) > 20 || lying || b.st === "roll" || sy < b.y - box(b) - m || sy > b.y + m) return null;
      return covers(a, b) ? (b.t <= 7 ? "parry" : "blocked") : "catch";
    }
    if (a.st === "punch" && a.t >= 3 && a.t <= 9) {
      if (ahead < -4 || ahead > 50 || Math.abs(a.y - b.y) > 34 || b.st === "roll") return null;
      return covers(a, b) ? "blocked" : b.st === "down" ? "fist" : "knock";
    }
    if (a.st === "kick" && a.t >= 5) {
      if (ahead < -10 || ahead > 42 || a.y < b.y - (lying ? 46 : box(b)) - 6 || a.y - 40 > b.y || b.st === "roll") return null;
      return covers(a, b) ? "blocked" : b.st === "down" || !b.sword ? "kick" : "kknock";
    }
    return null;
  }

  /* Treffer auf die Deckung: Stich kostet die Hälfte, der Flugkick alles */
  function shield(w, b, vi, a) {
    blame(b, a.i);
    if (a.st === "bohr") {                               // Gnom prallt am Schild ab und liegt kurz da
      if (b.t > 7) b.sh -= SHIELD.hit; b.shP = 30; b.vx = a.face * 5; pause(w, 7, a, b); const d = a.face; go(a, "down"); cool(a, BOHR.cd); a.vx = -d * 4.6; a.vy = -5.4; a.ground = false; a.plat = -1; blame(a, b.i);
      w.ev.push({ k: "prall", v: vi, by: a.i, x: b.x - d * 24, y: b.y - 30 });
      if (b.sh <= 0) { b.sh = 30; b.shT = 60; b.tired = true; go(b, "stun"); w.ev.push({ k: "break", v: vi, x: b.x - d * 24, y: b.y - 46 }); }
      return;
    }
    const kick = a.st === "kick", dir = a.face, x = b.x - dir * 24, y = b.y - 46;
    b.sh -= kick ? 100 : SHIELD.hit; b.shP = 30; b.vx = dir * (kick ? 5 : 3.6);
    if (kick) { a.st = "free"; a.vy = -4.6; a.vx = -dir * 0.6; a.airT = -10; } else { const far = a.st === "cast" || a.st === "blast", n = a.st === "cast" ? CD.lasso : a.st === "blast" ? CD.stoss : CD.stab; if (a.st === "blast") b.vx = dir * 7; go(a, "stun"); cool(a, n); if (!far) a.vx = -dir * 3.2; }
    if (b.sh <= 0) {
      b.sh = 30; b.shT = 60; b.tired = true; go(b, "break"); if (kick) b.t = -KICKBREAK; pause(w, 7, a, b);
      if (!kick) { go(a, "free"); a.cd = 0; }         // Angreifer darf sofort nachsetzen
      w.ev.push({ k: "break", v: vi, x, y });
    } else { pause(w, 4, a, b); w.ev.push({ k: "block", v: vi, x, y }); }
  }
  /* Partner: Stich, Kick und Welle hauen nur um. Lasso, Faust auf Liegende und Klinge auf Klinge zählen nicht. */
  const mild = (r) => (r === "stab" || r === "kknock" || r === "knock" || r === "blast" || r === "bohr" ? r : null);
  function combat(w) {
    const N = w.f.length, T = w.f.map((a) => w.f.map((b) => { if (a === b) return null; const r = threat(a, b); return r && !foes(w, a.i, b.i) ? (a.st === "lunge" && a.t < HIT1 ? null : mild(r)) : r; }));      // der Stich gilt erst dem Gegner, zuletzt dem Partner
    let klirr = false;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (T[i][j] === "clash" || T[j][i] === "clash") {
      const p = w.f[i], q = w.f[j]; if (p.st !== "lunge" || q.st !== "lunge") continue;
      pause(w, 4, p, q); w.ev.push({ k: "clash", x: (p.x + q.x) / 2, y: p.y - H, v: i, by: j });
      for (const f of [p, q]) { go(f, "stun"); cool(f, 16); f.vx = -f.face * 5.5; T[f.i].fill(null); }
      blame(p, j); blame(q, i); klirr = true;
    }
    if (klirr && N === 2) return;
    for (let i = 0; i < N; i++) {
      const a = w.f[i], order = [];
      for (let j = 0; j < N; j++) if (T[i][j]) order.push(j);
      if (order.length > 1) { const d = (j) => Math.abs(w.f[j].x - a.x) + (foes(w, i, j) ? 0 : 60); order.sort((x, y) => d(x) - d(y)); if (a.st !== "blast" && a.st !== "bohr") order.length = 1; }      // ein Stich trifft nur einen
      for (const j of order) {
        const r = T[i][j], b = w.f[j], own = !foes(w, i, j);
        if (N > 2 && !alive(b) || a.st === "stun") continue;
        if (r === "bohr") { if (a.st !== "bohr") continue; if (!own) kill(w, j, "bohr", a.face, i); else if (b.st !== "down") knock(w, j, a.face, 4.4, 4, "fist", i); continue; }
        if (r === "blast" && N > 2) a.hm |= 1 << j; else a.hitDone = true;
        if (a.st === "bohr") shield(w, b, j, a);
        else if (r === "parry") {
          pause(w, 5, a, b); w.ev.push({ k: "parry", x: b.x - a.face * 26, y: a.y - H, v: i, by: j });
          dropSword(w, a, -a.face * 3, -8); go(a, "stun"); cool(a, 22); a.vx = -a.face * 5; b.sh = Math.min(100, b.sh + 20); blame(a, j);
        } else if (r === "blast") {
          const k = clamp(1 - (Math.abs(b.x - a.x) - 60) / 400, 0.7, 1) * (own ? 0.6 : 1);            // nah dran mehr Wucht
          go(b, "flung"); b.vx = a.face * STOSS.power * k; b.vy = -STOSS.lift; b.ground = false; b.plat = -1; b.face = -a.face; b.airT = 0;
          b.soft = own; if (!own) blame(b, i);
          pause(w, 5, a, b); w.ev.push({ k: "fling", v: j, by: i, x: b.x, y: b.y - 45, dir: a.face });
        } else if (r === "catch") {
          const front = a.face; pause(w, 7, a, b);
          a.sl = { v: j, x0: b.x - a.x, y0: b.y - a.y, d: front };
          go(a, "swing"); go(b, "bound"); a.vx = b.vx = b.vy = 0; b.ground = false; b.plat = -1; b.face = -front;
          w.ev.push({ k: "catch", v: i, by: j, x: b.x, y: b.y - 45 });
        } else if (r === "blocked") shield(w, b, j, a);
        else if (r === "stab" && own) knock(w, j, a.face, 4.4, 3, "fist", i);
        else if (r === "stab" || r === "fist") kill(w, j, r, a.face, i);
        else if (r === "knock") knock(w, j, a.face, 4, 2.5, "fist", i);
        else {
          if (r === "kick") kill(w, j, "kick", a.face, i); else knock(w, j, a.face, 5.4, 4, "kick", i);
          a.vy = -4.4; a.vx = a.face * 2.9; a.st = "free"; a.airT = -14; cool(a, 22);         // Schwung bleibt: nachsetzen!
        }
      }
    }
    const solid = (f) => f.ground && f.st !== "swing" && f.st !== "flung" && f.st !== "roll" && f.st !== "down";
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const p = w.f[i], q = w.f[j]; if (!alive(p) || !alive(q) || !foes(w, i, j) || Math.abs(p.y - q.y) > 16) continue;
      const min = p.sword && q.sword && facing(p, q) && p.st !== "lunge" && q.st !== "lunge" && p.st !== "break" && q.st !== "break" ? 62 : 30;
      if (solid(p) && solid(q) && Math.abs(p.x - q.x) < min) push(p, q, min, 3.4);
    }
  }
  /* Zu viert: Wer durch die Gegend fliegt, reißt die anderen um wie Kegel */
  function kegel(w, b, by, reach, power) {
    for (const o of w.f) {
      if (o === b || o.i === by || !foes(w, by, o.i) || !alive(o) || o.safe || o.st === "down" || o.st === "bound" || o.st === "flung" || o.st === "roll" || o.st === "bohr") continue;
      const dx = o.x - b.x; if (Math.abs(dx) > reach || Math.abs(o.y - b.y) > 46) continue;
      knock(w, o.i, sign(dx) || 1, power, 4, "kegel", by);
    }
  }
  /* Lasso: Der Gefangene fliegt in hohem Bogen über den Werfer und kracht auf der anderen Seite auf den Boden */
  function sling(w) {
    for (const a of w.f) {
      const q = a.sl; if (a.st !== "swing" || !q) continue;
      const b = w.f[q.v]; if (b.st !== "bound") continue;
      let ex = clamp(a.x - q.d * ROPE.r, 40, MAP.w - 40), ey = 0;
      const pit = (a.y > -20 || !a.ground && ![...PL, ...MAP.solids].some((p) => ex > p.x0 && ex < p.x1 && p.y >= a.y - 12)) && pitAt(ex, 24); if (pit) ex = ufer(pit, ex, 26);
      if (q.ex !== undefined) ex = q.ex; else if (!a.ground) q.ex = ex;      // in der Luft geworfen: Aufschlagstelle steht fest
      else if (a.plat >= 0) { const p = PL[a.plat], m = Math.min(30, (p.x1 - p.x0) / 2 - 4); if (pitAt(ex, 24)) ex = clamp(ex, p.x0 + m, p.x1 - m); }      // über der Leere: auf der eigenen Plattform aufschlagen
      for (const p of [...PL, ...MAP.solids]) if (ex > p.x0 && ex < p.x1 && p.y >= a.y - 12) ey = Math.min(ey, top(p, ex));
      const u = clamp((a.t - ROPE.arc0) / (ROPE.arc1 - ROPE.arc0), 0, 1);
      const k = u < 0.55 ? 0.5 * (1 - (1 - u / 0.55) * (1 - u / 0.55)) : 0.5 + 0.5 * ((u - 0.55) / 0.45) * ((u - 0.55) / 0.45);    // hoch, oben kurz hängen, runterkrachen
      const c = 1 - 2 * k, x0 = a.x + q.x0;
      b.x = clamp(k < 0.5 ? a.x + (x0 - a.x) * c : a.x + (ex - a.x) * -c, 26, MAP.w - 26);
      b.y = (a.y + q.y0) * (1 - k) + ey * k - (1 - c * c) * 200; b.base = a.y;
      if (k > 0.5) a.face = -q.d;
      if (u >= 1) { b.y = ey; b.ground = true; b.vx = 0; w.ev.push({ k: "slam", v: a.i, x: b.x, y: ey }); a.sl = null; kill(w, b.i, "slam", -q.d, a.i); if (w.f.length > 2) kegel(w, b, a.i, 95, 6); }
      else if (w.f.length > 2 && k > 0.02) kegel(w, b, a.i, 34, 5);
    }
    if (w.f.length > 2) for (const b of w.f) if (b.st === "flung" && b.byT && !b.soft && !b.fz && Math.abs(b.vx) > 5) kegel(w, b, b.by, 34, 6);
    // Werfer getroffen? Dann ist der Gefangene frei
    for (const b of w.f) if (b.st === "bound" && !w.f.some((a) => a.st === "swing" && a.sl && a.sl.v === b.i)) go(b, "free");
  }
  function push(p, q, min, max) {
    const d = q.x - p.x || 1, k = Math.min(max, min - Math.abs(d)) / 2 * sign(d);
    for (const [f, m] of [[p, -k], [q, k]]) if (!(f.y === 0 && pitAt(f.x + m) && !pitAt(f.x))) f.x = clamp(f.x + m, 26, MAP.w - 26);
  }

  function swords(w) {
    for (const s of w.swords) {
      s.t++;
      if (s.st === "rest" && s.wpn === "pfeil" && s.t > 150) s.gone = true;
      if (s.st === "rest") {
        if (s.plat >= 0 && PL[s.plat].mv) { s.x += PL[s.plat].x0 - PO[s.plat].x0; s.y = PL[s.plat].y; }
        if (s.wpn !== "pfeil") for (const f of w.f) if (!f.sword && !gnom(f) && f.st === "free" && f.ground && Math.abs(f.x - s.x) < 24 && Math.abs(f.y - s.y) < 14 && !s.gone && s.t > 6) {
          f.sword = true; f.wpn = s.wpn; s.gone = true; w.ev.push({ k: "pickup", v: w.f.indexOf(f) });
        }
        continue;
      }
      const py = s.y;
      if (s.st === "drop") { s.vy += GU; s.a += 0.42 * (s.vx < 0 ? -1 : 1); } else if (s.t > (GF < 1 ? 44 : 24)) s.vy += 0.12;
      s.x += s.vx; s.y += s.vy;
      const wall = MAP.solids.find((p) => s.x > p.x0 && s.x < p.x1 && s.y > p.y + 8);
      if (!wall && MAP.offen) { if (s.x < -60 || s.x > MAP.w + 60) s.gone = true; }      // fliegt ins All hinaus
      else if (wall || s.x < 16 || s.x > MAP.w - 16) {
        s.x = wall ? (s.vx > 0 ? wall.x0 - 2 : wall.x1 + 2) : clamp(s.x, 16, MAP.w - 16);
        if (s.st === "fly") w.ev.push({ k: "clink", w: s.wpn, x: s.x, y: s.y });
        s.vx *= -0.25; s.st = "drop";
      }
      // Papierwand hält Pfeile auf, von außen wie von innen
      if (s.st === "fly" && s.wpn === "pfeil" && w.pa.length) for (const [n, q] of MAP.papier.entries()) if (w.pa[n] === 0 && s.y <= q.y && s.y > q.y - PAPIER.hoch) for (const x of [q.x0, q.x1]) if (s.st === "fly" && (s.x - x) * (s.x - s.vx - x) <= 0) { w.ev.push({ k: "clink", w: s.wpn, x, y: s.y }); s.x = x - sign(s.vx) * 3; s.vx *= -0.12; s.st = "drop"; }
      // Schockwelle fegt Geschosse aus der Luft
      for (const b of w.f) if (s.st === "fly" && b.i !== s.own && b.st === "blast" && b.t > STOSS.at && b.face === -s.dir && Math.abs(s.x - b.x) < b.tip + 20 && (s.x - b.x) * b.face > 0 && Math.abs(s.y - b.y + H - b.nk * Math.abs(s.x - b.x)) < 34) { s.st = "drop"; s.vx = -s.dir * 7; s.vy = -6; w.ev.push({ k: "clink", w: s.wpn, x: s.x, y: s.y }); }
      for (const b of w.f) {
        const vi = b.i; if (s.st !== "fly" || s.gone || vi === s.own) continue;
        if (alive(b) && !b.safe && !(w.f.length > 2 && b.st === "bound") && Math.abs(s.x - b.x) < (s.wpn === "pfeil" && b.st === "lunge" && b.face === -s.dir ? 52 : gnom(b) ? 17 : 24) && s.y > b.y - box(b) && s.y < b.y) {
          if (b.st === "bohr") { s.st = "drop"; s.vx = s.dir * -4; s.vy = -7; w.ev.push({ k: "clink", w: s.wpn, x: s.x, y: s.y }); continue; }      // prallt am Bohrer ab
          if (!foes(w, vi, s.own)) { if (b.st === "down") continue; s.st = "drop"; s.vx = s.dir * -2; s.vy = -5; knock(w, vi, s.dir, 4, 2.6, "fist", s.own); }      // der eigene Partner: haut ihn nur um
          else if (s.wpn === "pfeil" && b.st === "lunge" && b.sword && b.t >= 3 && b.t <= HIT1 && b.face === -s.dir) {      // Pfeil weggeschlagen
            s.st = "drop"; s.vx = s.dir * -4; s.vy = -7; pause(w, 4, b); w.ev.push({ k: "clash", x: s.x, y: s.y, v: vi, by: s.own });
          } else if (b.st === "block" && b.face === -s.dir) {
            s.st = "drop"; s.vx = s.dir * -3; s.vy = -6;
            b.shP = 30; blame(b, s.own);
            if (b.t > 7) b.sh -= s.wpn === "pfeil" ? BOW.cost : SHIELD.hit;
            if (b.sh <= 0) { b.sh = 30; b.shT = 60; b.tired = true; go(b, "break"); w.ev.push({ k: "break", v: vi, x: s.x, y: s.y }); }
            else w.ev.push({ k: "block", v: vi, x: s.x, y: s.y });
            pause(w, 4, b);
          } else { s.gone = true; kill(w, vi, s.wpn === "pfeil" ? "arrow" : "throw", s.dir, s.own); }
        }
      }
      if (s.vy > 0 && !s.gone) {
        const g = support(s.x, s.y, py);
        if (g) { if (s.st === "fly" || s.vy > 3) w.ev.push({ k: "clink", w: s.wpn, x: s.x, y: g[0] }); s.st = "rest"; s.y = g[0]; s.plat = g[1]; s.t = 0; s.a = 0; }
      }
      if (s.y > 90) s.gone = true;
    }
    w.swords = w.swords.filter((s) => !s.gone);
  }

  function wreck(w) {
    const b = ballAt(MAP.ball, w.tick), o = ballAt(MAP.ball, w.tick - 1), dir = sign(b.x - o.x);
    w.f.forEach((f, i) => {
      if (!alive(f) || f.bc || f.st === "down" || f.st === "bound" || f.st === "swing") return;
      const h = box(f), cy = clamp(b.y, f.y - h, f.y), dx = f.x - b.x, dy = cy - b.y;
      if (dx * dx + dy * dy > (MAP.ball.r + 11) * (MAP.ball.r + 11) || Math.abs(b.x - o.x) < 1.2) return;
      f.bc = 80; if (w.f.length > 2) knock(w, i, dir, 7, 5, "ball"); else knock(w, i, dir, 9, 6, "ball");
    });
  }

  /* Riesenwelle: haut um und reißt mit, auch über Bord */
  function flut(w) {
    const p = w.tick % WOGE.per; if (p === WOGE.per - WOGE.warn) w.ev.push({ k: "glocke", x: Math.floor(w.tick / WOGE.per) % 2 ? MAP.w : 0 });
    const q = woge(w.tick, MAP.w); if (!q) return; if (!q.q) w.ev.push({ k: "woge", x: q.d > 0 ? 0 : MAP.w });
    for (const f of w.f) {
      const tief = (q.x - f.x) * q.d; if (!alive(f) || f.safe || f.st === "bound" || f.st === "swing" || f.y < -WOGE.hoch || tief < -10 || tief > WOGE.lang) continue;
      if (f.st !== "down" || !f.nat) { f.nat = 0; knock(w, f.i, q.d, WOGE.schub, 3.4, "welle"); }
      f.nat = 170; f.vx = q.d * WOGE.schub;
    }
  }

  /* Fontänen tragen jeden bis auf den Balkon darüber, töten aber nicht */
  function fontaenen(w) {
    MAP.quell.forEach((p, n) => {
      const q = quelle(w.tick, n); if (q === null) return; if (q === -QUELL.warn) w.ev.push({ k: "blubb", x: p.x, y: p.y }); if (q < 0) return; if (!q) w.ev.push({ k: "quelle", x: p.x, y: p.y });
      const hoch = p.y - q * 26;      // so weit ist das Wasser schon oben
      for (const f of w.f) {
        if (!alive(f) || f.safe || f.st === "bound" || f.st === "swing" || f.st === "bohr" || Math.abs(f.x - p.x) > QUELL.breit || f.y > p.y + 6 || f.y < p.o + 2 || f.y < hoch) continue;
        f.vy += (-QUELL.v - f.vy) * 0.3; if (f.ground) { f.ground = false; f.plat = -1; f.y -= 2; }
      }
    });
  }

  /* Drachenfeuer: tötet alle, deren Füße auf der brennenden Etage sind */
  function drachenfeuer(w) {
    const d = w.dr, D = DRACHE; if (!d.t) { if (d.n < (w.f.length === 2 ? D.duell : D.viele)) return; w.ev.push({ k: "wach", x: MAP.w / 2 }); }
    if (++d.t === D.wach) {          // meistens dahin, wo gerade jemand steht
      const da = w.f.filter(alive), a = rnd(w), b = rnd(w); d.z = da.length && a < 0.65 ? etage(da[Math.floor(b * da.length)].y) : Math.floor(b * 3); w.ev.push({ k: "glut", z: d.z, x: MAP.w / 2 });
    }
    const t = d.t - D.wach - D.glut; if (t < 0) return; if (!t) w.ev.push({ k: "feuer", z: d.z, x: MAP.w / 2 });
    if (t < D.feuer) { for (const f of w.f) if (alive(f) && !f.safe && etage(f.y) === d.z) { f.nat = 1; kill(w, f.i, "feuer", f.vx < 0 ? -1 : 1); } } else { d.t = d.n = 0; d.z = -1; }
  }

  /* Papierwände: Stich, Faust, Druckwelle, Kick, geworfene Waffen und fliegende Körper reißen sie auf */
  function papier(w) {
    MAP.papier.forEach((q, n) => {
      if (w.pa[n]) { if (--w.pa[n] === 0) w.ev.push({ k: "heil", x: (q.x0 + q.x1) / 2, y: q.y - 50 }); return; }
      const inY = (y) => y <= q.y + 1 && y > q.y - PAPIER.hoch, quer = (a, b) => Math.max(a, b) > q.x0 && Math.min(a, b) < q.x1; let von = null;
      for (const s of w.swords) if (s.st === "fly" && s.wpn !== "pfeil" && inY(s.y) && quer(s.x - s.vx, s.x)) von = s;
      for (const f of w.f) {
        if (!alive(f)) continue; const r = f.st === "lunge" ? (f.t >= HIT0 && f.t <= HIT1 ? REACH : 0) : f.st === "punch" ? (f.t >= 4 && f.t <= 10 ? 52 : 0) : f.st === "blast" ? (f.t > STOSS.at ? f.tip : 0) : 0;
        if (r ? inY(f.y - H + f.nk * r * 0.6) && quer(f.x, f.x + f.face * r) : inY(f.y - 30) && quer(f.x - 18, f.x + 18) && (f.st === "kick" && f.t > 5 || f.st === "flung" || f.dash || f.st === "down" && !f.ground && Math.abs(f.vx) > 2.5)) von = f;
      }
      if (von) { w.pa[n] = PAPIER.weg; w.ev.push({ k: "riss", n, x: clamp(von.x, q.x0 + 10, q.x1 - 10), y: q.y - 50, dir: von.vx ? sign(von.vx) : von.face || 1 }); }
    });
  }

  /* Kronleuchter: Wer die Kette trifft, lässt ihn fallen. Nach einer Weile wird er wieder hochgezogen. */
  const LU = { warn: 9, g: 0.78, lie: 330, up: 150 };
  function hitChain(w, q, m) {                    // Wer trifft gerade die Kette? Jede Waffe hat einen Weg
    const y0 = m.top + 6, y1 = m.y - 30, inY = (y) => y > y0 && y < y1;
    for (const s of w.swords) if (s.st === "fly" && inY(s.y) && Math.abs(s.x - q.x) < Math.abs(s.vx) / 2 + 8) return s.own;
    for (const f of w.f) {
      if (!alive(f)) continue; const u = (q.x - f.x) * f.face, y = f.y - H + (LUFT[f.st] ? f.nk * Math.max(0, u) : 0);
      if (f.st === "kick" && f.t > 5 ? Math.abs(q.x - f.x) < 24 && inY(f.y - 30) : !inY(y) ? false
        : f.st === "lunge" ? f.t >= HIT0 && f.t <= HIT1 && u > -8 && u < REACH
        : f.st === "punch" ? f.t >= 4 && f.t <= 10 && u > -8 && u < 52
        : f.st === "blast" ? f.t > STOSS.at && u > 0 && u < f.tip + 12
        : f.st === "cast" ? f.t <= ROPE.out && u > 0 && u < f.tip : false) return f.i;
    }
    return -1;
  }
  function luster(w) {
    MAP.luster.forEach((m, n) => {
      const q = w.lu[n]; if (!q) return; q.t++;
      if (q.st === "hang") { const by = hitChain(w, q, m); if (by >= 0) { q.st = "warn"; q.t = 0; q.by = by; w.ev.push({ k: "kette", x: q.x, y: w.f[by].y - H, n }); } }
      else if (q.st === "warn") { if (q.t >= LU.warn) { q.st = "fall"; q.vy = 1; } }
      else if (q.st === "fall") {
        const y = q.y; q.vy = Math.min(q.vy + LU.g, 17); q.y = Math.min(0, q.y + q.vy);
        for (const f of w.f) if (alive(f) && !f.safe && f.st !== "bound" && Math.abs(f.x - q.x) < m.r + 6 && f.y - box(f) < q.y && f.y > y - 20) {
          const dir = sign(f.x - q.x) || 1; if (f.i !== q.by && !foes(w, f.i, q.by)) { if (f.st !== "down") knock(w, f.i, dir, 7, 4, "luster", q.by); } else kill(w, f.i, "luster", dir, f.i === q.by ? -1 : q.by);
        }
        if (q.y >= 0) { q.st = "lie"; q.t = 0; w.ev.push({ k: "luster", x: q.x, n }); }
      } else if (q.st === "lie") { if (q.t > LU.lie) { q.st = "up"; q.t = 0; w.ev.push({ k: "winde", x: q.x, n }); } }
      else { const u = clamp(q.t / LU.up, 0, 1); q.y = m.y * u * u * (3 - 2 * u); if (u >= 1) { q.st = "hang"; q.y = m.y; q.vy = 0; q.t = 0; } }
    });
  }

  function race(w) {
    if (w.prio < 0 || w.over) return;
    const i = w.prio, f = w.f[i], o = w.f[1 - i], d = goalDir(i);
    if (f.st === "dead") return;
    const room = clamp(Math.floor(f.x / MAP.room), 0, 4);
    if (room !== w.room) { w.room = room; w.ev.push({ k: "room", room, v: i }); }
    if (alive(o) && o.st !== "bound" && (f.x - o.x) * d > 520) respawn(w, 1 - i);             // abgehängt → springt vorne wieder rein
    if (f.ground && (d > 0 ? f.x > MAP.w - MAP.goal : f.x < MAP.goal)) { go(f, "win"); f.vx = 0; w.over = { win: i, t: 0 }; w.ev.push({ k: "over", v: i }); }
  }

  /* Ein Schritt. inp = Tasten je Figur: step(w, a, b) oder step(w, [a, b, c, d]) */
  function step(w, a, b?) {
    const inp = Array.isArray(a) ? a : [a, b];
    MAP = MAPS[w.map];
    w.ev = [];
    if (w.over) w.over.t++;
    for (const f of w.f) sense(f, w.over ? 0 : inp[f.i] || 0);
    if (w.freeze > 0) { w.freeze--; return w; }
    w.tick++; if (w.pilz > 0 && !--w.pilz) w.ev.push({ k: "pilzda", x: MAP.w / 2 });
    load(w);
    for (let i = 0; i < w.f.length; i++) update(w, i);
    if (MAP.ball && w.extra !== false) wreck(w);
    if (MAP.woge && w.extra !== false) flut(w);
    if (w.dr) drachenfeuer(w);
    if (MAP.quell && w.extra !== false) fontaenen(w);
    if (w.pa.length) papier(w);
    combat(w); sling(w); swords(w);
    if (w.lu.length) luster(w);
    if (w.mode === "rennen") race(w);
    return w;
  }

  /* ---------- Computer-Gegner: sieht alles mit Verspätung, wie ein Mensch ---------- */
  const BOTS = {
    puppe: null,
    leicht: { react: 24, act: 0.022, guard: 0.12, trick: 0.004, save: 0.012 },
    mittel: { react: 15, act: 0.05, guard: 0.42, trick: 0.009, save: 0.04 },
    schwer: { react: 8, act: 0.1, guard: 0.78, trick: 0.014, save: 0.12 },
  };
  function bot(level, i, seed) {
    const c = BOTS[level], r = { seed: seed || 7 }, seen = [];
    let cover = 0, rest = 0, up = 0, retreat = 0, press = 0, hold = 0, watched = -99, roam = 1, jumpT = 0, wait = 0, low = 0, air = 9, arrow = null, dodge = 0, plan = 0, tritt = 0, heat = 0, f0 = 0, lastL = -99, leap = -99, tgt = -1, think = 0, lust = 0, flucht = 0;
    return (w) => {
      if (!c || w.over) return 0;
      load(w);
      const f = w.f[i], many = w.f.length > 2;
      seen.push(w.f.map((q) => ({ air: !q.ground, vy: q.vy, x: q.x, y: q.y, st: q.st, t: q.t, sword: q.sword, wpn: q.wpn, cd: q.cd, face: q.face })));
      if (seen.length > c.react) seen.shift();
      if (w.freeze || f.fz) return (press ? A : 0) | (cover ? B : 0);
      // Zu viert: Wen nehme ich mir vor? Den Nächsten, aber wer schon zwei am Hals hat, wird eher in Ruhe gelassen
      if (!many) tgt = 1 - i;
      else if (tgt < 0 || --think <= 0 || !alive(w.f[tgt]) || rnd(r) < c.guard * 0.12 && seen[0].some((q, k) => k !== i && k !== tgt && foes(w, i, k) && alive(q) && Math.abs(q.y - f.y) < 40 && Math.abs(q.x - f.x) < Math.min(170, Math.abs(w.f[tgt].x - f.x) - 25))) {      // jemand ist näher gekommen: umdrehen
        think = 24 + Math.floor(rnd(r) * 30); let bv = 1e9; const old = tgt;
        for (const q of w.f) {
          if (q === f || !foes(w, i, q.i)) continue;
          const others = w.f.filter((k) => k !== f && k !== q && alive(k) && foes(w, k.i, q.i) && Math.hypot(k.x - q.x, k.y - q.y) < 230).length;
          const s0 = seen[0][q.i], v = Math.abs(q.x - f.x) + Math.abs(q.y - f.y) * 2.2 + (alive(q) ? 0 : 4000) + (q.st === "spawn" ? -3000 : 0) + others * 170 - (q.i === old ? 70 : 0) - (s0.st === "down" || !s0.sword ? 90 : 0) - (q.wpn === "bogen" ? 90 : 0);
          if (v < bv) { bv = v; tgt = q.i; }
        }
        if (tgt !== old) { watched = -99; lastL = -99; f0 = w.f[tgt].life; heat = 0; wait = 0; plan = Math.min(plan, 6); }
      }
      const live = w.f[tgt], o = seen[0][tgt], dx = live.x - f.x, d = Math.abs(dx), to = sign(dx) || 1, dy = live.y - f.y;
      let mv = 0, out = 0;
      const chance = (p) => rnd(r) < p;
      const leere = MAP.offen ? pitAt(f.x, 40) : null, heim = leere ? (leere[0] <= 0 ? 1 : -1) : 0;      // über der Leere: wo liegt die Station?
      // Platz zum Rollen?
      const clear = (d) => many ? !MAP.pits.some(([a, b]) => (d > 0 ? a > f.x - 5 && a - f.x < 205 : b < f.x + 5 && f.x - b < 205)) && (f.plat < 0 || !pitAt(f.x + d * 100, 120)) : !pitAt(f.x + d * (low ? 110 : 90), MAP.offen ? 90 : low ? 40 : 60);
      if (f.st === "dead") { press = hold = retreat = cover = 0; return 0; }
      if (f.st === "down") return many ? (chance(c.save) ? J : 0) | (MAP.pits.some(([a, b]) => a > f.x - 20 && a - f.x < 210) ? L : MAP.pits.some(([a, b]) => b < f.x + 20 && f.x - b < 210) ? R : f.life % 2 ? L : R) : !chance(c.save) ? 0 : J | (chance(0.5) ? L : R);
      if (retreat) retreat--;
      if (cover && !--cover) rest = 14 + Math.floor(rnd(r) * 30);
      if (rest) rest--;
      heat = Math.max(0, heat - 0.004);
      if (o.st === "lunge" && Math.abs(w.tick - o.t - lastL) > 6) { lastL = w.tick - o.t; heat = Math.min(3, heat + 1); }
      if (low) low--;

      const mine = w.mode === "rennen" && w.prio === i, gd = goalDir(i);
      const loose = !f.sword && w.swords.filter((s) => s.st === "rest" && s.wpn !== "pfeil" && Math.abs(s.y - f.y) < 20).sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0];
      if (mine && (!alive(live) || dx * gd < 0 || d > 230) && f.sword) mv = gd;                    // freie Bahn: rennen!
      else if (!alive(live)) mv = w.mode === "rennen" ? 0 : many && live.st === "spawn" && d > 260 ? to : heim || (f.x < 420 ? 1 : f.x > MAP.w - 420 ? -1 : 0);
      else if (loose && Math.abs(loose.x - f.x) < d + 60) mv = sign(loose.x - f.x);
      else if (!f.sword) {
        mv = to;
        if (d < 48 && f.ground && chance(c.act * 2.5)) press = 2;
        if (d < 190 && d > 80 && f.ground && chance(c.act * 0.5)) jumpT = 15;
      } else if (f.wpn === "stoss") {                              // Stoß: am liebsten, wenn hinter dem Gegner ein Loch oder Hindernis ist
        const level2 = Math.abs(dy) < 34, seenAt = w.tick - o.t, bx = live.x;
        const risk = (x, s) => (s > 0 ? MAP.w - x : x) < 300 || MAP.pits.some(([a, b]) => (s > 0 ? a - x > -5 && a - x < 260 : x - b > -5 && x - b < 260)) || MAP.solids.some((p) => live.y > p.y && (s > 0 ? p.x0 - x > 0 && p.x0 - x < 280 : x - p.x1 > 0 && x - p.x1 < 280));
        const good = risk(bx, to);
        if ((o.st === "lunge" && o.t < 9 || o.st === "blast" && o.t < 12 || o.st === "swirl" || o.st === "cast" || o.st === "aim") && d < 260 && Math.abs(watched - seenAt) > 6) { watched = seenAt; if (!rest && chance(c.guard)) cover = o.st === "swirl" ? 34 : 22; }
        if (chance(0.03)) roam = rnd(r) < 0.65 ? 1 : -1;
        mv = d > 165 ? to : d < 95 ? (o.st === "down" ? to : -to) : roam * to;
        if (d < 48 && o.st === "down" && f.ground && chance(c.act * 4)) press = 2;
        else if (d < 178 && level2 && f.ground && !f.cd && f.st === "free" && !cover && live.st !== "roll" && live.st !== "down" && live.st !== "flung" && chance(c.act * (good ? 2.4 : 0.9))) press = 2;
        if (d < 260 && d > 90 && f.ground && chance(c.trick * (o.st === "block" ? 6 : o.st === "down" ? 8 : 1.6))) jumpT = 15;
      } else if (f.wpn !== "degen") {                              // Fernkämpfer: Abstand suchen, spannen, im richtigen Moment loslassen
        const bow = f.wpn === "bogen", lo = bow ? 190 : ROPE.near + 14, hi = bow ? 460 : ROPE.far - 14, level2 = Math.abs(dy) < 40, busy = f.st === "draw" || f.st === "swirl";
        const wand = bow && w.pa.length > 0 && hinter(w, f.x, f.y) !== hinter(w, live.x, live.y);      // Papier dazwischen: Pfeil bleibt stecken, also näher ran
        mv = wand ? to : d < lo ? -to : d > hi ? to : roam * to * (bow ? 0.4 : 1); if (Math.abs(mv) < 1) mv = 0;
        if (chance(0.03)) roam = rnd(r) < 0.5 ? 1 : -1;
        if (d < lo && (f.x < 110 || f.x > MAP.w - 110)) mv = to;
        const seenAt = w.tick - o.t;
        if ((o.st === "lunge" && o.t < 9 || o.st === "swirl" || o.st === "aim" || o.st === "cast") && d < 260 && Math.abs(watched - seenAt) > 6) { watched = seenAt; if (!rest && chance(c.guard)) cover = o.st === "swirl" ? 36 : 22; }
        if (o.st === "lunge" && o.t < 9 && d < 125) plan = 0;
        if (busy) { if (plan) { plan--; out |= A; } else if ((f.ground && live.ground ? level2 : Math.abs(live.y - f.y - f.nk * d) < 44) && live.st !== "roll" && (bow ? d > 70 : d > ROPE.near + 8 && d < ROPE.far - 8)) { /* loslassen */ } else if (f.t < 95) out |= A; }
        else if (d < 48 && level2 && f.ground && chance(c.act * 3)) press = 2;
        else if (f.ground && !f.cd && f.st === "free" && level2 && !cover && !wand && (bow ? d > 95 : d > 120 && d < 340) && chance(c.act * (bow ? 1.1 : 2))) { out |= A; plan = Math.floor(rnd(r) * (bow ? 26 : 16)) + 12; }
        if (d < 230 && d > 80 && f.ground && !busy && chance(c.trick * (o.st === "block" ? 6 : o.st === "down" ? 8 : 1.4))) jumpT = 15;
        if (d < 110 && !busy && f.ground && chance(c.trick)) low = 3;
      } else if (d > 175) { mv = retreat ? -to : to; if (d > 210 && d < 330 && Math.abs(dy) < 30 && chance(c.trick * 0.6)) hold = 28; if (d < 330 && chance(c.trick)) jumpT = 15; }
      else {
        const seenAt = w.tick - o.t;
        if ((o.st === "lunge" && o.t < 9 || o.st === "aim" || o.st === "cast" || o.st === "blast" && o.t < 12 || o.st === "swirl" && o.t > 6) && Math.abs(watched - seenAt) > 6) { watched = seenAt; if (!rest && chance(c.guard)) { cover = o.st === "swirl" ? 34 : 22; press = 0; } }
        if (!cover && !rest && !press && d < 135 && chance(c.guard * 0.05)) cover = 12 + Math.floor(rnd(r) * 22);
        // Dauerangreifer: Schild hoch, Stich schlucken, dann kontern
        if (heat > 1.2 && !cover && !press && o.sword && o.wpn === "degen" && o.st === "free" && o.cd < 6 && d < 165 && d > 40 && f.sh > 70 && chance(c.guard * 0.16)) { cover = 26; rest = 0; }
        if (cover && live.face * -to > 0 && o.st === "stun" && chance(c.guard * 0.5)) cover = 0;
        if (chance(0.03)) roam = rnd(r) < 0.6 ? 1 : rnd(r) < 0.5 ? -1 : 0;
        mv = retreat ? -to : d > 125 ? to : roam * to;
        const easy = o.st === "stun" || o.st === "down" || o.st === "break" || !o.sword || o.cd > 12 || o.st === "land" || o.st === "lunge" && o.t > 15 || o.st === "draw" || o.wpn === "lasso" && d < ROPE.near;
        if (easy) mv = to;
        if (d < 104 && f.st === "free" && f.ground && !f.cd && !press && Math.abs(dy) < 30 && chance(c.act * (easy ? 4 : o.st === "block" ? 0.5 : 1))) { press = 3; cover = 0; retreat = easy ? 0 : 24; }
        if (d < 200 && d > 80 && f.ground && chance(c.trick * (o.st === "block" ? 7 : 1.5))) jumpT = 15;
        if (d < 130 && f.ground && chance(c.trick * 0.5)) low = 3;
      }
      // Gnom gegenüber: Schild hoch, wenn er losbohrt, sonst lieber Abstand
      if (o.st === "bohr" && o.t < 20 && d < 340) { const seenAt = w.tick - o.t; if (Math.abs(watched - seenAt) > 6) { watched = seenAt; if (chance(Math.min(0.95, c.guard * 1.2))) { cover = 34; rest = 0; press = hold = 0; } } }
      else if (gnom(live) && d < 300 && !cover && chance(0.05 + c.guard * 0.1)) retreat = 24;
      // Zauberpilz bereit? Hin da, wenn gerade niemand im Nacken sitzt
      if (w.pilz > 0) lust = 0; else if (w.pilz === 0 && !lust) lust = chance(0.6) ? 1 : -1;
      if (gnom(f)) {
        press = hold = cover = low = 0; out = 0; if (chance(0.03)) roam = rnd(r) < 0.5 ? 1 : -1;
        mv = f.cd > 30 && d < 260 ? -to : d > 220 ? to : d < 150 ? -to : roam * to;
        if (f.st === "free" && !f.cd && d < 250 && d > 20 && dy < 40 && dy > -62 && live.st !== "spawn" && live.st !== "roll" && !live.safe && chance(c.act * (o.st === "block" ? 0.6 : 5))) { mv = to; press = 2; }
      } else if (lust === 1 && f.ground && f.st === "free" && f.y > -160 && d > 120 && !cover && !press && !(out & A)) {
        const u = MAP.w / 2 - f.x; if (Math.abs(u) < 620) { mv = Math.abs(u) < 14 ? 0 : sign(u); if (Math.abs(u) < 95 && !up) up = 14; }
      }
      if (many) {
        const q0 = (q) => Math.abs(q.x - f.x);
        // Ein anderer sticht gerade zu: decken oder wegspringen
        for (const q of w.f) if (q.i !== tgt && alive(q) && foes(w, i, q.i)) { const s0 = seen[0][q.i], qx = f.x - q.x; if (s0.st === "lunge" && s0.t < 9 && Math.abs(qx) < 120 && s0.face * qx > 0 && Math.abs(q.y - f.y) < 40 && w.tick - leap > 26) { leap = w.tick; if (chance(c.guard * 0.6) && f.ground) { press = 0; if (qx * f.face < 0 && !rest) cover = 18; else if (rnd(r) < 0.6) up = 10; else retreat = 20; } } }
        // Partner steht in der Klinge: warten
        const pal = w.f.find((q) => q !== f && !foes(w, i, q.i) && alive(q) && Math.abs(q.y - f.y) < 40 && (q.x - f.x) * to > (q.i < i ? 0 : 1) && (q.x - f.x) * to < (f.wpn === "degen" ? 100 : 170));
        if (pal && (q0(pal) < d || pal.st === "lunge")) { press = 0; if (q0(pal) < 60) mv = -to; else if (chance(0.03)) jumpT = 15; }
        // Kiste in der Schusslinie: näher ran statt dagegen schießen
        if (f.wpn !== "degen" && d > 60 && Math.abs(dy) < 40 && MAP.solids.some((p) => f.y - H > p.y && (p.x0 - f.x) * (p.x0 - live.x) < 0)) { press = 0; mv = to; out &= ~A; }
      }
      // Pfeil oder geworfener Degen im Anflug: decken, drunter rollen oder drüber springen
      const shot = w.swords.find((s) => s.st === "fly" && s.own !== i && s.t >= c.react && (f.x - s.x) * s.dir > 0 && Math.abs(s.y - f.y + 43) < 50);
      if (shot && shot !== arrow && Math.abs(f.x - shot.x) / Math.abs(shot.vx) < 13) { arrow = shot; const q = rnd(r); if (chance(Math.min(0.95, c.guard * 1.15)) && (f.ground || GF < 1)) { if ((q < 0.5 || !f.ground) && f.sh > 45 && f.sword) { cover = 20; rest = 0; } else dodge = q < 0.75 ? 6 : -9; } }
      if (dodge && f.ground && f.st === "free") { press = hold = cover = 0; if (dodge > 0) { dodge--; if (clear(to)) { mv = to; out |= D | (dodge % 2 ? J : 0); } else cover = 16; } else { dodge++; up = Math.max(up, 9); } } else if (dodge) dodge = f.ground ? 0 : dodge < 0 ? dodge + 1 : 0;
      // Gegner kommt angesprungen: drunter durchrollen oder zurückweichen, dann die Landung bestrafen
      if ((o.st === "kick" || o.air && o.st === "free" && o.vy > -7) && live.life === f0 && d < 270 && d > 60 && Math.abs(dy) < 150 && w.tick - leap > 50 && f.ground) { leap = w.tick; if (chance(c.guard * 0.75)) { if (rnd(r) < 0.65) dodge = 6; else retreat = 26; press = 0; } }
      f0 = live.life;
      // In der Luft: Wo lande ich? Nicht in der Grube landen
      const lands = (dd, x = f.x, y = f.y, vx = f.vx, vy = f.vy) => {
        for (let k = 0; k < (GF < 1 ? 170 : 90); k++) {
          const py = y; vy = Math.min(vy + (vy < 0 ? GU : GD), 14); y += vy; vx += clamp(dd * 6.5 - vx, -0.42, 0.42); x = clamp(x + vx, 26, MAP.w - 26);
          const s = vy > 0 && support(x, y, py);
          if (s && !((many || MAP.offen) && s[1] >= 0 && PL[s[1]].mv)) return y < -8 || !(MAP.offen ? pitAt(x + vx * 5, 9) : many && pitAt(x, 9));        // Aufzüge sind bis dahin vielleicht weg
          if (y > 8) return false;
        }
        return true;
      };
      // Riesenwelle oder Drachenfeuer kommt: rechtzeitig auf eine sichere Etage und dort bleiben, bis es vorbei ist
      let sicher = null;
      if (MAP.woge && w.extra !== false) {
        const p = w.tick % WOGE.per, q = woge(w.tick, MAP.w), kommt = p > WOGE.per - WOGE.warn + c.react * 2 || q && (f.x - q.x) * q.d > -WOGE.lang - 20;
        if (kommt) sicher = (y) => y < -WOGE.hoch;
      }
      if (w.dr && w.dr.z >= 0 && w.dr.t > DRACHE.wach + c.react * 2) { const z = w.dr.z; sicher = (y) => etage(y) !== z; }
      if (!sicher) flucht = 0; else if (!flucht) flucht = chance(0.3 + c.guard * 0.75) ? 1 : -1;
      // Etagen: hoch springen oder durchfallen lassen
      if (up) up--;
      if (flucht === 1 && !f.ground && !sicher(0) && (f.st === "free" || LUFT[f.st])) {      // in der Luft auf den nächsten sicheren Sims zusteuern
        const t = PL.filter((p) => sicher(p.y) && p.y > f.y - 70).sort((a, b) => Math.max(0, a.x0 - f.x, f.x - a.x1) - Math.max(0, b.x0 - f.x, f.x - b.x1))[0]; press = hold = 0; if (t && Math.max(0, t.x0 - f.x, f.x - t.x1) < 200) { air = mv = f.x + f.vx * 5 < t.x0 + 30 ? 1 : f.x + f.vx * 5 > t.x1 - 30 ? -1 : 0; out &= ~D; }
      }
      if (flucht === 1 && f.ground) {
        const hoch = sicher(f.y); if (!hoch || f.plat >= 0) { press = hold = cover = low = jumpT = 0; out = 0; } else { out &= ~J; if (f.y || w.dr && w.dr.t > DRACHE.wach + DRACHE.glut - 70) mv = 0; }
        if (!hoch && f.y < -78 && sicher(f.plat >= 0 ? f.y + 112 : 0)) { if (f.plat >= 0 && !pitAt(f.x, 20)) return D | (f.held & J ? 0 : J); mv = pitAt(f.x, 20) ? (f.x < (pitAt(f.x, 20)[0] + pitAt(f.x, 20)[1]) / 2 ? -1 : 1) : mv || to; }
        else {
        const t = hoch ? PL[f.plat] : PL.filter((p) => sicher(p.y) && p.y < f.y && p.y > f.y - 126).sort((a, b) => Math.max(0, a.x0 - f.x, f.x - a.x1) - Math.max(0, b.x0 - f.x, f.x - b.x1))[0];
        if (hoch) up = 0; if (hoch && !t) out &= ~D; else if (hoch) mv = f.x < t.x0 + 26 ? 1 : f.x > t.x1 - 26 ? -1 : 0; else if (t) { mv = f.x < t.x0 + 16 ? 1 : f.x > t.x1 - 16 ? -1 : 0; if (Math.max(0, t.x0 - f.x, f.x - t.x1) < 40 && !up && !(f.held & J)) up = 24; }
        }
      } else if (!mine && Math.abs(dy) > 48 && live.ground && alive(live) && f.sword && f.ground && d < 700) {
        press = hold = cover = 0;
        if (dy < 0) {
          const gapX = (p) => Math.max(0, p.x0 + 14 - f.x, f.x - p.x1 + 14);
          const cost = (p) => gapX(p) + Math.abs((p.x0 + p.x1) / 2 - live.x) * 0.4;
          const t = [...PL, ...MAP.solids].filter((p) => p.y < f.y - 30 && p.y > f.y - 128 / GF * (GF < 1 ? 0.95 : 1)).sort((a, b) => cost(a) - cost(b))[0];
          if (t) { mv = f.x < t.x0 + 14 ? 1 : f.x > t.x1 - 14 ? -1 : 0; if (gapX(t) < 105 / GF && !jumpT && chance(0.12)) up = 24; } else mv = to;
        } else if (f.plat >= 0 && !MAP.plats[f.plat].mv && !pitAt(f.x, many ? 130 : 15) && chance(0.08)) return D | (f.held & J ? 0 : J);
        else if (f.plat >= 0) mv = heim || (pitAt(f.x, 15) ? (f.vx < 0 ? -1 : 1) : to);
      }
      if (up) out |= J;
      if (f.ground && f.plat >= 0 && mv) { const p = PL[f.plat], e = mv > 0 ? p.x1 : p.x0; if (Math.abs(e - f.x) < 22 && pitAt(e + mv * 40)) out |= J; }
      if (f.ground && mv) for (const p of MAP.solids) { const q = mv > 0 ? p.x0 - f.x : f.x - p.x1; if (f.y > p.y && q > 0 && q < 44) up = up || 16; }
      if (f.ground && f.y === 0 && mv) for (const [p0, p1] of MAP.pits) {
        const edge = mv > 0 ? p0 - f.x : f.x - p1;
        if (leer([p0, p1])) {      // Leere: nur springen, wenn drüben ein Planet wartet
          if (edge > -5 && edge < 26 + Math.abs(f.vx) * 3) { if ((up || alive(live) && pitAt(live.x) && live.ground) && f.vx * mv >= 0 && lands(mv, f.x, f.y, mv * (Math.abs(f.vx) > 4.4 ? 7.2 : 5.6), -11.8)) out |= J; else { mv = -mv; up = 0; out &= ~(J | D); } break; }
          continue;
        }
        if (edge > -5 && edge < 26 + Math.abs(f.vx) * 2) {
          const landing = mv > 0 ? p1 + 60 : p0 - 60;
          if (alive(live) && live.y === 0 && Math.abs(live.x - landing) < 95 && live.sword && wait < 200) { mv = 0; up = 0; out &= ~J; if (++wait % 70 === 69 && chance(0.7)) retreat = 45; if (wait > 100 && chance(0.02)) wait = 200; } else { out |= J; jumpT = wait = 0; }
          break;
        }
      }
      // In der Luft: mit der Waffe angreifen, wenn die Entfernung passt
      if (!f.ground && f.sword && !gnom(f) && f.st === "free" && !f.cd && f.airT > 5 && !press && !cover && alive(live) && !live.safe && live.st !== "bohr" && Math.abs(dy) < d * NEIG[f.wpn] + 30 && f.vx * to > -3) {
        const weit = { degen: d < 150 && d > 25, bogen: d > 80 && d < 420, lasso: d > ROPE.near - 30 && d < ROPE.far + 25, stoss: d < 185 }[f.wpn];
        if (weit && !(MAP.offen && pitAt(f.x + to * 120)) && chance(c.act * (GF < 1 ? 1.5 : 2.4))) { if (f.wpn === "degen" || f.wpn === "stoss") press = 2; else { out |= A; plan = f.wpn === "lasso" ? 10 : 9; } }
      }
      // Kronleuchter: weg da, wenn er fällt. Steht ein Gegner drunter und die Kette ist in Reichweite: zuschlagen!
      for (const [n, q] of w.lu.entries()) {
        const m = MAP.luster[n], u = q.x - f.x, a = Math.abs(u);
        if ((q.st === "warn" || q.st === "fall") && q.t + (q.st === "fall" ? LU.warn : 0) > c.react * 0.7 && a < m.r + 34 && f.y > q.y - 20 && f.ground) { mv = -sign(u) || 1; press = hold = cover = 0; out &= ~(A | B | D); if (f.st === "free" && !low) low = 0; }
        if (q.st !== "hang" || !f.ground || f.st !== "free" || f.cd || !f.sword || press || f.y - H > m.y - 34 || f.y - H < m.top + 8) continue;
        const weit = { degen: 78, bogen: 420, lasso: 270, stoss: 170 }[f.wpn], opfer = w.f.some((e) => foes(w, i, e.i) && alive(e) && !e.safe && Math.abs(e.x + e.vx * 14 - q.x) < m.r && e.y > m.y + 20);
        if (opfer && a > 12 && a < weit + 60 && !w.f.some((e) => e !== f && !foes(w, i, e.i) && Math.abs(e.x - q.x) < m.r + 20) && chance(c.act * 3)) { if (f.face === sign(u) && a < weit) press = 2; mv = sign(u); }
      }
      if (f.ground) air = 9;
      else if ((f.st === "free" || LUFT[f.st]) && (many || pitAt(f.x, 170))) {                        // über der Grube: eine Seite wählen und dabei bleiben
        if (many && !pitAt(f.x, 170) && lands(mv)) air = mv;                             // weit weg von der Grube: frei lenken
        if (air === 9 || !lands(air)) air = [mv, sign(f.vx), 0, -sign(f.vx) || 1, -1].find((q) => lands(q)) ?? mv;
        mv = air;
      }
      if (!f.ground && f.vy < 0 && f.st === "free" && pitAt(f.x, 260)) out |= J;       // weiten Sprung nicht abbrechen
      // Stoß-Handschuhe retten vor dem Loch: Taste neu drücken, Daumen zum Ufer
      if (f.wpn === "stoss" && f.sword && !f.ground && !f.dj && f.st === "free" && f.airT > 6 && f.vy > 0 && f.y > -60 && !lands(mv) && chance(0.1 + c.act * 3)) { const q = pitAt(f.x, 60); if (q) mv = f.x > (q[0] + q[1]) / 2 ? 1 : -1; return U | (mv > 0 ? R : L) | (f.held & J ? 0 : J); }
      if (f.st === "kick" && f.t > 9 && pitAt(f.x + f.vx * 6) && (f.y > -40 || MAP.offen)) mv = -f.face;
      if (cover && !press && !hold && (f.ground || GF < 1 && f.st !== "kick") && f.sword) { out |= B; if (f.wpn !== "degen") out &= ~A; }
      if (jumpT) { jumpT--; if (f.ground || air === 9) mv = to; if (jumpT > 5) out |= J; if (jumpT === 1 && !f.ground && !press && f.st === "free" && !pitAt(f.x + to * 200, 40) && d > 60 && (o.st === "block" || o.st === "down" || !f.sword || rnd(r) < 0.45) && (f.wpn !== "stoss" || !f.sword)) tritt = 2; }
      if (tritt) { tritt--; out |= J; } else if (!f.ground && !f.coy && !(f.held & J)) out &= ~J;      // in der Luft neu drücken = Flugkick, das nur mit Absicht
      if (hold) { hold--; out |= A; } else if (press) { press--; out |= A; }
      if (low && f.ground && clear(to)) { mv = to; out |= D | (low === 1 ? J : 0); }
      if ((many || MAP.offen) && f.ground && mv && f.st === "free") {              // Sprungtaste klemmt noch? Erst loslassen, dann über die Kante
        const e = f.x + (Math.abs(f.vx) * 4 + 16) * mv, walk = Math.abs(f.vx) < 1 ? mv * 3 : f.vx, drop = f.y === 0 ? inPit(e) : !support(e, f.y, f.y) && !lands(mv, e, f.y, walk, 0);
        if (drop && f.y < 0 && !lands(mv, f.x, f.y, mv * (Math.abs(f.vx) > 4.4 ? 7.2 : 5.6), -11.8)) { mv = -mv; out &= ~J; up = 0; }      // auch der Sprung reicht nicht: umkehren
        else if (drop) { if (f.held & J || f.vx * mv < 0) { out &= ~J; mv = 0; } else out |= J; }
      }
      if (MAP.offen && f.ground && f.st === "free" && out & J && !(out & D)) {      // Absprung nur, wenn man auch irgendwo ankommt
        const q = [mv, 0, -mv || 1, -1].find((e) => lands(e, f.x, f.y, e ? e * (Math.abs(f.vx) > 4.4 ? 7.2 : 5.6) : f.vx, -11.8)); if (q === undefined) out &= ~J; else mv = q;
      }
      // Weltraum: nicht vom Rand rutschen. Ausrollen, Landen und Rollen rechtzeitig abbremsen
      if (MAP.offen) {
        const q = pitAt(f.x + f.vx * (f.ground ? 5 : 9)), s = q && leer(q) ? (q[0] <= 0 ? -1 : 1) : 0;
        if (s && f.vx * s > 0 && !pitAt(f.x) && f.y > -70 && (f.ground ? !(out & J) : f.vy > 0 && f.st === "free" && !lands(mv))) { mv = -s; out &= ~D; }
      }
      if (mv > 0) out |= R; if (mv < 0) out |= L;
      return out;
    };
  }
  return { PILZ, BOHR, WOGE, woge, DRACHE, etage, QUELL, quelle, PAPIER, hinter, LUFT, top, gnom, L, R, U, D, A, J, B, MAPS, H, SHIELD, CD, BOW, ROPE, STOSS, WPN, BOTS, LU, platAt, ballAt, goalDir, create, step, foes, points, bot, alive, land, isWet: (x, map) => MAPS[map].wet.some(([a, b]) => x > a && x < b), inPit, HIT0, HIT1, LUNGE_END, ROLL_END, BREAK_END, DOWN_END };
})();
