/**
 * „Kistenrausch“ – Extras der drei ◆ Trumpfwaffen fürs SVG (client-art.ts):
 * eigene Werkstoffe (Gold, Eis-Silber, Kupfer statt Stahl) und Effekte, die LEBEN
 * (SMIL-Animationen im SVG: pulsierende Sonne, wanderndes Polarlicht, aufsteigende Glut).
 * Bei „weniger Bewegung“ (anim = false) bleiben die Effekte stehen.
 *
 * Farben sind Bildinhalt → feste Hex-Werte (wie alle Skin-Farben).
 */

export interface TrumpFx {
  /** Metall-Verlauf: hell, mitte, dunkel */
  metal: [string, string, string];
  /** dunkle Teile: oben, unten */
  dark: [string, string];
  /** Griff: Grund, Punkte */
  grip: [string, string];
  /** hinter der Waffe (Aura) */
  under: (anim: boolean) => string;
  /** im Muster (auf die Skin-Flächen beschnitten) */
  inClip: (anim: boolean) => string;
  /** über allem */
  over: (anim: boolean) => string;
  /** zusätzliche <defs> */
  defs: string;
}

/** <animate>, nur wenn Bewegung erlaubt */
const an = (anim: boolean, attr: string, values: string, dur: number, begin = 0, extra = "") =>
  anim ? `<animate attributeName="${attr}" values="${values}" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"${extra}/>` : "";
const spin = (anim: boolean, cx: number, cy: number, dur: number, reverse = false) =>
  anim
    ? `<animateTransform attributeName="transform" type="rotate" from="${reverse ? 360 : 0} ${cx} ${cy}" to="${reverse ? 0 : 360} ${cx} ${cy}" dur="${dur}s" repeatCount="indefinite" additive="sum"/>`
    : "";
const move = (anim: boolean, from: string, to: string, dur: number, begin = 0) =>
  anim
    ? `<animateTransform attributeName="transform" type="translate" values="${from};${to}" dur="${dur}s" begin="${begin}s" repeatCount="indefinite" additive="sum"/>`
    : "";

/** Vierzackiges Funkeln */
function sparkle(anim: boolean, x: number, y: number, s: number, begin: number, color = "#fff"): string {
  const d = `M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s}Z`;
  return `<path d="${d}" fill="${color}" opacity="${anim ? 0 : 0.85}">${an(anim, "opacity", "0;1;0;0", 2.6, begin)}</path>`;
}

// ------------------------------------------------------------------ Sonnenkönig (Wolf .50)

const SUN_X = 118;
const SUN_Y = 45;

const sonne: TrumpFx = {
  metal: ["#fff6c8", "#e0b23c", "#6b4a00"],
  dark: ["#6a4612", "#1a1004"],
  grip: ["#4a0c14", "#d4a017"],
  defs:
    `<radialGradient id="ts_core"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#fff2a0"/><stop offset=".75" stop-color="#ffb000"/><stop offset="1" stop-color="#ff6a00"/></radialGradient>` +
    `<radialGradient id="ts_glow"><stop offset="0" stop-color="#ffe066" stop-opacity=".9"/><stop offset="1" stop-color="#ffb000" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ts_aura"><stop offset="0" stop-color="#ffd84a" stop-opacity=".75"/><stop offset=".6" stop-color="#ff9a00" stop-opacity=".25"/><stop offset="1" stop-color="#ff9a00" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ts_ruby" cx=".35" cy=".3"><stop offset="0" stop-color="#ffd0da"/><stop offset=".4" stop-color="#ff1a4a"/><stop offset="1" stop-color="#5a0010"/></radialGradient>` +
    `<radialGradient id="ts_rays" gradientUnits="userSpaceOnUse" cx="${SUN_X}" cy="${SUN_Y}" r="46"><stop offset="0" stop-color="#fff2a0" stop-opacity=".9"/><stop offset=".55" stop-color="#ffd84a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd84a" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="ts_sheen" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
  under: (a) => {
    let rays = "";
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      const w = 0.07;
      const r = 46;
      rays += `<path d="M${SUN_X} ${SUN_Y} L${(SUN_X + Math.cos(ang - w) * r).toFixed(1)} ${(SUN_Y + Math.sin(ang - w) * r).toFixed(1)} L${(SUN_X + Math.cos(ang + w) * r).toFixed(1)} ${(SUN_Y + Math.sin(ang + w) * r).toFixed(1)}Z"/>`;
    }
    return (
      `<ellipse cx="138" cy="66" rx="118" ry="54" fill="url(#ts_aura)" opacity=".6">${an(a, "opacity", ".35;.75;.35", 3.2)}</ellipse>` +
      `<g fill="url(#ts_rays)" opacity=".55">${rays}${spin(a, SUN_X, SUN_Y, 40)}</g>`
    );
  },
  inClip: (a) =>
    `<rect x="-60" y="0" width="46" height="128" fill="url(#ts_sheen)" transform="skewX(-20)">${move(a, "0 0", "380 0", 3.4)}</rect>`,
  over: (a) => {
    let rays = "";
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const x1 = SUN_X + Math.cos(ang) * 10;
      const y1 = SUN_Y + Math.sin(ang) * 10;
      const x2 = SUN_X + Math.cos(ang) * 16;
      const y2 = SUN_Y + Math.sin(ang) * 16;
      rays += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
    }
    return (
      `<circle cx="${SUN_X}" cy="${SUN_Y}" r="20" fill="url(#ts_glow)">${an(a, "r", "16;24;16", 2.2)}</circle>` +
      `<g stroke="#fff2a0" stroke-width="2.2" stroke-linecap="round">${rays}${spin(a, SUN_X, SUN_Y, 9)}</g>` +
      `<circle cx="${SUN_X}" cy="${SUN_Y}" r="8.5" fill="url(#ts_core)" stroke="#7a4a00" stroke-width="1"/>` +
      // Rubine + Goldnieten im Griff
      `<circle cx="80" cy="84" r="3.6" fill="url(#ts_ruby)" stroke="#d4a017" stroke-width="1.2"/>` +
      `<circle cx="74" cy="104" r="3.2" fill="url(#ts_ruby)" stroke="#d4a017" stroke-width="1.2"/>` +
      `<circle cx="214" cy="65" r="2.4" fill="url(#ts_ruby)" stroke="#d4a017" stroke-width="1"/>` +
      sparkle(a, 70, 34, 6, 0) +
      sparkle(a, 200, 36, 7, 0.9) +
      sparkle(a, 160, 66, 5, 1.7) +
      sparkle(a, 90, 116, 5, 0.4) +
      sparkle(a, 232, 44, 6, 2.1)
    );
  },
};

// ------------------------------------------------------------------ Nordlicht (Katana)

const BLADE = "M90 54 Q170 50 230 37 Q248 33 255 41 Q246 57 228 63 Q170 75 90 74 Z";

const nordlicht: TrumpFx = {
  metal: ["#f4fdff", "#9fd0f0", "#2a4a6a"],
  dark: ["#1d3270", "#050a1e"],
  grip: ["#0a1030", "#39e0ff"],
  defs:
    `<filter id="tn_blur" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="6"/></filter>` +
    `<filter id="tn_soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>` +
    `<filter id="tn_glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
  under: (a) => {
    let flakes = "";
    for (let i = 0; i < 12; i++) {
      const x = 96 + ((i * 53) % 160);
      const r = 0.8 + ((i * 7) % 5) * 0.25;
      const dur = 3 + (i % 4) * 0.8;
      flakes += `<circle cx="${x}" cy="20" r="${r}" fill="#e8fbff" opacity="${a ? 0 : 0.6}">${an(a, "cy", "18;110", dur, i * 0.37)}${an(a, "opacity", "0;.9;.9;0", dur, i * 0.37)}</circle>`;
    }
    return (
      `<path d="${BLADE}" fill="#39ffb0" filter="url(#tn_blur)" opacity=".8">${an(a, "fill", "#39ffb0;#7a5cff;#ff6ad5;#39ffb0", 6)}${an(a, "opacity", ".5;.95;.5", 2.6)}</path>` +
      flakes
    );
  },
  inClip: (a) => {
    let stars = "";
    for (let i = 0; i < 10; i++) {
      const x = 100 + i * 15;
      const y = 50 + ((i * 11) % 18);
      stars += `<circle cx="${x}" cy="${y}" r="1.1" fill="#fff">${an(a, "opacity", "0.2;1;0.2", 1.6 + (i % 3) * 0.5, i * 0.21)}</circle>`;
    }
    return (
      `<g filter="url(#tn_soft)" opacity=".85">` +
      `<ellipse cx="0" cy="52" rx="34" ry="9" fill="#39ffb0">${move(a, "-40 0", "300 0", 6.5)}</ellipse>` +
      `<ellipse cx="0" cy="64" rx="28" ry="7" fill="#ff6ad5">${move(a, "-60 0", "300 0", 8.2, 2)}</ellipse>` +
      `<ellipse cx="0" cy="58" rx="22" ry="6" fill="#7a5cff">${move(a, "-50 0", "300 0", 5.4, 3.5)}</ellipse>` +
      `</g>` +
      stars
    );
  },
  over: (a) =>
    // Lichtfunke rennt die Schneide entlang
    `<path d="M92 73 Q170 71 228 62 Q246 56 254 42" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" filter="url(#tn_glow)" stroke-dasharray="${a ? "26 320" : "400 0"}" opacity=".95">${an(a, "stroke-dashoffset", "346;0", 2.4)}</path>` +
    // Eiskristalle am Stichblatt
    `<g fill="#bfefff" stroke="#ffffff" stroke-width=".6" opacity=".95"><path d="M72 46 L76 36 L79 46Z"/><path d="M71 82 L75 93 L79 82Z"/><path d="M80 50 L86 44 L83 52Z"/></g>` +
    sparkle(a, 250, 40, 7, 0, "#e8fbff") +
    sparkle(a, 150, 46, 5, 1.1, "#e8fbff") +
    sparkle(a, 20, 56, 5, 1.9, "#bfefff"),
};

// ------------------------------------------------------------------ Phönix (Sturm-Armbrust)

const phoenix: TrumpFx = {
  metal: ["#fff0c0", "#ff9a2a", "#6a2000"],
  dark: ["#5a0a00", "#140200"],
  grip: ["#2a0500", "#ff8a1a"],
  defs:
    `<filter id="tp_blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>` +
    `<radialGradient id="tp_tip"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff3d00" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="tp_feather" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset=".5" stop-color="#ff5a1a"/><stop offset="1" stop-color="#7a0a00"/></linearGradient>` +
    `<linearGradient id="tp_flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff3d00"/><stop offset=".6" stop-color="#ffb000"/><stop offset="1" stop-color="#fff2a0" stop-opacity="0"/></linearGradient>`,
  under: (a) => {
    // Feuer-Aura + Schwanzfedern am Kolben
    const feather = (rot: number, len: number, begin: number) =>
      `<g transform="rotate(${rot} 34 78)"><path d="M34 78 Q${34 - len * 0.25} ${78 + len * 0.55} ${34 - len * 0.05} ${78 + len} Q${34 + len * 0.18} ${78 + len * 0.55} 34 78Z" fill="url(#tp_feather)" stroke="#5a0a00" stroke-width=".8"/>` +
      `<path d="M34 78 L${(34 - len * 0.05).toFixed(1)} ${78 + len}" stroke="#ffe066" stroke-width=".7"/>` +
      (a ? `<animateTransform attributeName="transform" type="rotate" values="${rot - 5} 34 78;${rot + 5} 34 78;${rot - 5} 34 78" dur="2.8s" begin="${begin}s" repeatCount="indefinite"/>` : "") +
      `</g>`;
    return (
      `<g filter="url(#tp_blur)">` +
      `<ellipse cx="208" cy="40" rx="12" ry="16" fill="#ff5a1a" opacity=".75">${an(a, "ry", "12;18;12", 1.3)}</ellipse>` +
      `<ellipse cx="208" cy="86" rx="12" ry="16" fill="#ff5a1a" opacity=".75">${an(a, "ry", "18;12;18", 1.5)}</ellipse>` +
      `<ellipse cx="110" cy="62" rx="92" ry="14" fill="#ff3d00" opacity=".45">${an(a, "opacity", ".3;.6;.3", 1.8)}</ellipse>` +
      `</g>` +
      feather(22, 38, 0) +
      feather(40, 32, 0.4) +
      feather(6, 30, 0.8)
    );
  },
  inClip: (a) =>
    `<rect x="0" y="0" width="256" height="128" fill="#ffb000" opacity=".15">${an(a, "opacity", ".05;.3;.05", 1.2)}</rect>`,
  over: (a) => {
    let embers = "";
    for (let i = 0; i < 16; i++) {
      const x = 20 + ((i * 37) % 210);
      const dur = 1.6 + (i % 5) * 0.35;
      const col = i % 3 === 0 ? "#fff2a0" : i % 3 === 1 ? "#ffb000" : "#ff5a1a";
      embers += `<circle cx="${x}" cy="70" r="${1 + (i % 3) * 0.5}" fill="${col}" opacity="${a ? 0 : 0.7}">${an(a, "cy", "72;4", dur, i * 0.19)}${an(a, "opacity", "0;1;0", dur, i * 0.19)}${an(a, "cx", `${x};${x + (i % 2 ? 8 : -8)};${x}`, dur, i * 0.19)}</circle>`;
    }
    const flame = (x: number, y: number, flip: boolean, begin: number) =>
      `<path d="M${x - 5} ${y} Q${x - 3} ${y + (flip ? 8 : -8)} ${x} ${y + (flip ? 14 : -14)} Q${x + 3} ${y + (flip ? 8 : -8)} ${x + 5} ${y}Z" fill="url(#tp_flame)" opacity=".9">${an(a, "opacity", ".5;1;.6;1;.5", 0.9, begin)}</path>`;
    return (
      embers +
      flame(221, 18, false, 0) +
      flame(221, 112, false, 0.3) +
      `<circle cx="246" cy="54" r="7" fill="url(#tp_tip)">${an(a, "r", "5;9;5", 1.1)}</circle>` +
      sparkle(a, 60, 44, 6, 0.3, "#fff2a0") +
      sparkle(a, 180, 40, 5, 1.3, "#fff2a0")
    );
  },
};

export const TRUMP_FX: Record<string, TrumpFx> = {
  "trumpf.wolf.sonnenkoenig": sonne,
  "trumpf.katana.nordlicht": nordlicht,
  "trumpf.armbrust.phoenix": phoenix,
};
