/**
 * „Kistenrausch“ – Grafik der Gegenstände und Kisten (SVG als Text → Blob-URL → <img>).
 *
 * Jede Waffe besteht aus Teilen: „skin“-Teile bekommen das prozedurale Muster (über clipPath),
 * „metal“/„dark“/„grip“ sind feste Werkstoffe. Darüber liegen Schattierung, Glanzkante und
 * Abnutzung (Kratzer + abgeplatzte Farbe, je nach Abnutzungswert). Die Muster-Nummer (seed)
 * verschiebt das Muster – zwei Drops desselben Skins sehen also nie gleich aus.
 *
 * Farben hier sind Bildinhalt (wie Malfarben) → feste Hex-Werte sind gewollt.
 */
import { MODELS, caseById, hashString, type CaseDef, type ModelId, type Pattern, type Skin } from "./items";

const W = 256;
const H = 128;

// ------------------------------------------------------------------ Zufall (fest aus Seed)

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => Math.round(n * 10) / 10;

// ------------------------------------------------------------------ Modelle (Silhouetten)

type Paint = "skin" | "metal" | "dark" | "grip" | "stroke" | "detail" | "glass";
interface Part {
  d: string;
  p: Paint;
  w?: number;
}

const P = (p: Paint, d: string, w?: number): Part => ({ p, d, w });

/** Alle Modelle zeigen mit der Mündung bzw. Klinge nach rechts. */
const SHAPES: Record<ModelId, Part[]> = {
  kobra: [
    P("dark", "M206 42 L214 42 L214 54 L206 54 Z"),
    P("grip", "M70 64 L108 64 L96 116 Q95 122 89 122 L58 122 Q51 122 52 115 Z"),
    P("stroke", "M108 68 Q110 92 132 92 L140 92 Q148 90 148 70", 4.5),
    P("dark", "M120 70 L126 70 Q128 82 120 88 Z"),
    P("skin", "M60 36 L204 36 Q210 36 210 42 L210 58 L60 58 Q56 58 56 54 L56 40 Q56 36 60 36 Z"),
    P("skin", "M62 58 L208 58 L208 68 L150 68 L146 72 L106 72 L102 68 L62 68 Z"),
    P("detail", "M70 40 L70 54 M76 40 L76 54 M82 40 L82 54 M88 40 L88 54", 1.6),
    P("metal", "M196 31 L204 31 L204 36 L196 36 Z"),
    P("metal", "M62 31 L72 31 L72 36 L62 36 Z"),
    P("detail", "M120 47 L180 47", 1.2),
  ],
  bulle: [
    P("grip", "M74 62 L100 66 Q100 90 92 112 Q89 121 79 121 L62 120 Q53 119 55 110 Q64 90 66 66 Z"),
    P("detail", "M70 78 L92 80 M68 90 L90 92 M66 102 L88 104", 1.4),
    P("stroke", "M100 70 Q102 92 120 90 L124 72", 4.5),
    P("dark", "M110 72 L115 72 Q116 82 110 86 Z"),
    P("metal", "M62 36 L72 30 L80 38 L72 46 Z"),
    P("skin", "M72 38 L128 36 L128 70 L116 72 L100 72 L90 68 L74 62 Z"),
    P("skin", "M128 40 L226 40 Q230 40 230 44 L230 54 Q230 58 226 58 L128 60 Z"),
    P("metal", "M128 34 L222 34 Q224 34 224 36 L224 40 L128 40 Z"),
    P("metal", "M214 28 L220 28 L220 34 L214 34 Z"),
    P("metal", "M88 42 L118 42 Q124 42 124 48 L124 62 Q124 68 118 68 L88 68 Q82 68 82 62 L82 48 Q82 42 88 42 Z"),
    P("detail", "M88 49 L120 49 M88 55 L120 55 M88 61 L120 61", 1.6),
    P("detail", "M140 49 L220 49", 1.2),
    P("dark", "M226 43 L232 43 L232 55 L226 55 Z"),
  ],
  wespe: [
    P("stroke", "M74 48 L26 54 L26 78 L40 78 L74 64", 5),
    P("grip", "M98 64 L122 64 L112 110 Q110 115 103 115 L92 115 Q86 115 87 108 Z"),
    P("skin", "M140 64 L162 64 L170 120 Q170 124 165 124 L150 125 Q146 125 145 121 Z"),
    P("stroke", "M122 68 Q124 86 136 86 L140 68", 4),
    P("metal", "M200 48 L238 48 L238 60 L200 60 Z"),
    P("dark", "M232 46 L242 46 L242 62 L232 62 Z"),
    P("skin", "M72 40 L194 40 Q204 40 206 48 L206 64 Q206 68 202 68 L72 68 Q68 68 68 64 L68 44 Q68 40 72 40 Z"),
    P("dark", "M86 33 L178 33 L178 40 L86 40 Z"),
    P("detail", "M150 46 L196 46 M150 52 L196 52 M150 58 L196 58", 1.4),
    P("metal", "M120 50 L136 50 L136 56 L120 56 Z"),
  ],
  falke: [
    P("grip", "M92 66 L112 66 L102 106 Q100 111 94 110 L84 108 Q80 107 81 102 Z"),
    P("skin", "M122 66 L146 66 Q150 92 164 112 Q166 116 162 118 L146 124 Q142 125 140 121 Q126 98 122 66 Z"),
    P("stroke", "M112 70 Q114 84 124 84", 3.5),
    P("metal", "M206 50 L242 50 L242 57 L206 57 Z"),
    P("dark", "M236 47 L250 47 L250 60 L236 60 Z"),
    P("metal", "M220 40 L226 40 L226 50 L220 50 Z"),
    P("skin", "M12 52 Q12 48 18 47 L70 44 L70 70 L26 84 Q14 86 12 78 Z"),
    P("skin", "M70 40 L150 40 L150 66 L70 70 Z"),
    P("skin", "M150 44 L206 44 Q210 44 210 48 L210 60 Q210 64 206 64 L150 66 Z"),
    P("dark", "M80 33 L142 33 L142 40 L80 40 Z"),
    P("detail", "M158 50 L200 50 M158 56 L200 56", 1.6),
    P("detail", "M24 58 L62 56", 1.2),
  ],
  adler: [
    P("grip", "M88 68 L106 68 L96 98 Q94 102 89 101 L80 99 Z"),
    P("dark", "M118 66 L138 66 L138 84 L118 84 Z"),
    P("stroke", "M106 70 Q108 82 116 82", 3),
    P("metal", "M168 55 L246 56 L246 61 L168 63 Z"),
    P("dark", "M240 53 L252 53 L252 64 L240 64 Z"),
    P("skin", "M6 60 Q6 54 14 54 L66 50 L82 50 L82 72 L62 74 Q48 88 30 94 L14 94 Q6 94 6 86 Z"),
    P("skin", "M82 50 L170 51 L170 66 L82 72 Z"),
    P("dark", "M40 72 Q46 66 56 68 Q56 78 46 82 Q38 82 40 72 Z"),
    P("metal", "M108 42 L116 42 L116 51 L108 51 Z"),
    P("metal", "M144 42 L152 42 L152 51 L144 51 Z"),
    P("dark", "M94 30 L166 30 L166 42 L94 42 Z"),
    P("dark", "M82 27 Q82 25 85 25 L100 25 L100 46 L85 46 Q82 46 82 44 Z"),
    P("dark", "M160 23 L182 23 Q184 23 184 26 L184 46 Q184 49 182 49 L160 49 Z"),
    P("glass", "M180 27 L183 27 L183 45 L180 45 Z"),
    P("detail", "M100 36 L160 36", 1.4),
  ],
  keiler: [
    P("grip", "M86 66 L104 66 L94 96 Q92 100 87 99 L78 97 Z"),
    P("stroke", "M104 70 Q106 82 116 82", 3.5),
    P("metal", "M132 45 L246 45 L246 53 L132 53 Z"),
    P("metal", "M132 55 L228 55 L228 62 L132 62 Z"),
    P("dark", "M242 43 L250 43 L250 55 L242 55 Z"),
    P("skin", "M8 56 Q8 50 16 50 L74 46 L74 70 L24 86 Q10 88 8 78 Z"),
    P("skin", "M74 42 L134 42 L134 68 L74 70 Z"),
    P("skin", "M152 53 L206 53 Q212 60 206 70 L152 70 Q146 60 152 53 Z"),
    P("detail", "M160 56 L160 67 M168 56 L168 67 M176 56 L176 67 M184 56 L184 67 M192 56 L192 67", 1.6),
    P("dark", "M84 48 L126 48 L126 56 L84 56 Z"),
  ],
  klapp: [
    P("skin", "M124 54 L190 48 Q232 46 248 58 Q226 74 186 78 L124 76 Z"),
    P("detail", "M132 66 L196 62", 2),
    P("metal", "M18 66 Q16 56 28 54 L122 52 Q134 52 134 64 L134 70 Q134 82 122 82 L30 84 Q18 84 18 74 Z"),
    P("skin", "M34 62 L118 59 Q124 59 124 66 Q124 72 118 73 L34 75 Q28 75 28 68 Q28 62 34 62 Z"),
    P("dark", "M126 60 m-5 0 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0"),
    P("metal", "M130 48 L140 44 L144 50 L134 54 Z"),
  ],
  sichel: [
    P("metal", "M22 98 m-14 0 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0 Z M22 98 m-8 0 a8 8 0 1 1 16 0 a8 8 0 1 1 -16 0 Z"),
    P("grip", "M30 88 Q42 66 74 60 L118 58 Q128 62 122 76 L82 82 Q60 88 46 104 Q36 100 30 88 Z"),
    P("metal", "M112 52 L124 52 L126 82 L114 84 Z"),
    P("skin", "M122 58 Q176 34 220 52 Q244 64 246 92 Q232 74 198 70 Q164 70 126 80 Z"),
    P("detail", "M132 66 Q180 52 226 64", 1.8),
  ],
  kampf: [
    P("grip", "M24 54 Q18 64 24 74 L98 72 L98 56 Z"),
    P("detail", "M38 56 L38 72 M50 56 L50 72 M62 56 L62 72 M74 56 L74 72 M86 56 L86 72", 2),
    P("metal", "M10 56 Q6 64 10 72 L24 74 L24 54 Z"),
    P("metal", "M98 38 L112 38 L112 90 L98 90 Z"),
    P("skin", "M112 48 L198 48 L222 56 L252 60 Q234 78 196 80 L112 80 Z"),
    P("detail", "M120 58 L196 58", 2.2),
  ],
  falt: [
    P("skin", "M134 54 L212 54 Q240 56 252 64 Q238 76 210 76 L134 76 Z"),
    P("detail", "M142 66 L214 66", 1.8),
    P("metal", "M16 50 L136 50 L136 62 L16 62 Q8 56 16 50 Z"),
    P("metal", "M16 66 L136 66 L136 78 L16 78 Q8 72 16 66 Z"),
    P("dark", "M28 54 L56 54 Q58 56 56 58 L28 58 Q26 56 28 54 Z M66 54 L94 54 Q96 56 94 58 L66 58 Q64 56 66 54 Z M104 54 L126 54 Q128 56 126 58 L104 58 Q102 56 104 54 Z"),
    P("dark", "M28 70 L56 70 Q58 72 56 74 L28 74 Q26 72 28 70 Z M66 70 L94 70 Q96 72 94 74 L66 74 Q64 72 66 70 Z M104 70 L126 70 Q128 72 126 74 L104 74 Q102 72 104 70 Z"),
    P("metal", "M4 54 L16 54 L16 74 L4 74 Q0 64 4 54 Z"),
  ],
  handschuh: [
    P("grip", "M92 100 L164 100 L166 122 Q166 126 160 126 L96 126 Q90 126 90 122 Z"),
    P(
      "skin",
      "M96 102 L94 60 Q94 52 100 50 L104 50 L104 18 Q104 10 111 10 Q118 10 118 18 L118 46 L120 46 L120 10 Q120 3 127 3 Q134 3 134 10 L134 46 L136 46 L136 14 Q136 7 143 7 Q150 7 150 14 L150 48 L152 48 L152 26 Q152 19 158 19 Q165 19 165 26 L165 74 Q165 92 160 102 Z",
    ),
    P("skin", "M96 70 Q84 60 74 50 Q68 44 72 38 Q78 33 85 39 L100 54 Z"),
    P("dark", "M104 56 L160 56 L160 64 L104 64 Z"),
    P("detail", "M110 28 L110 40 M127 22 L127 40 M143 24 L143 40 M158 34 L158 44", 1.4),
    P("detail", "M100 80 Q130 88 162 80", 1.4),
  ],
};

// ------------------------------------------------------------------ Muster

/** Wo das Muster bei welchem Modelltyp sichtbar ist (x von–bis) – für Verläufe */
const SPAN: Record<string, [number, number]> = {
  pistole: [56, 212],
  revolver: [68, 228],
  mp: [68, 208],
  gewehr: [12, 212],
  sniper: [6, 172],
  schrot: [8, 214],
  messer: [118, 252],
  handschuhe: [70, 166],
};

function shift(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = c((n >> 16) & 255);
  const g = c((n >> 8) & 255);
  const b = c(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

function blob(r: () => number, cx: number, cy: number, rad: number): string {
  const n = 7;
  const pts: [number, number][] = [];
  const rot = r() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const rr = rad * (0.55 + r() * 0.75);
    pts.push([cx + Math.cos(a) * rr * 1.4, cy + Math.sin(a) * rr]);
  }
  let d = "";
  for (let i = 0; i < n; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    d += i === 0 ? `M${f(m[0])} ${f(m[1])}` : "";
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    d += ` Q${f(p2[0])} ${f(p2[1])} ${f((p2[0] + p3[0]) / 2)} ${f((p2[1] + p3[1]) / 2)}`;
  }
  return d + "Z";
}

/** Liefert [defs, Inhalt] des Musters über die volle Fläche W×H */
function pattern(kind: Pattern, c: string[], seed: number, uid: string, span: [number, number]): [string, string] {
  const r = rng(seed * 7919 + hashString(kind));
  const c0 = c[0];
  const c1 = c[1] ?? shift(c0, -0.15);
  const c2 = c[2] ?? shift(c0, 0.15);
  const c3 = c[3] ?? shift(c1, 0.1);
  let defs = "";
  let body = "";
  switch (kind) {
    case "lack": {
      const a = r() * 30;
      defs += `<linearGradient id="${uid}l" gradientTransform="rotate(${f(a)} .5 .5)"><stop offset="0" stop-color="${shift(c0, 0.12)}"/><stop offset=".5" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}l)"/>`;
      body += `<path d="M${f(40 + r() * 80)} 0 L${f(90 + r() * 80)} 0 L${f(20 + r() * 60)} ${H} L${f(-30 + r() * 40)} ${H}Z" fill="#fff" opacity=".08"/>`;
      break;
    }
    case "verlauf": {
      // Verlauf entlang der Waffe; die Muster-Nummer verschiebt die Übergänge („wie viel Pink?“)
      const [x0, x1] = span;
      const o1 = 0.25 + r() * 0.2;
      const o2 = 0.6 + r() * 0.2;
      const tilt = -14 + r() * 28;
      defs += `<linearGradient id="${uid}v" gradientUnits="userSpaceOnUse" x1="${x0}" y1="${H / 2 - tilt}" x2="${x1}" y2="${H / 2 + tilt}"><stop offset="0" stop-color="${c0}"/><stop offset="${f(o1 * 100) / 100}" stop-color="${c0}"/><stop offset="${f(((o1 + o2) / 2) * 100) / 100}" stop-color="${c1}"/><stop offset="${f(o2 * 100) / 100}" stop-color="${c2}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}v)"/>`;
      body += `<path d="M${f(x0 + (x1 - x0) * (0.2 + r() * 0.4))} 0 l40 0 l-50 ${H} l-40 0Z" fill="#fff" opacity=".12"/>`;
      break;
    }
    case "tarn": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      const cols = [c1, c2, c3];
      for (let i = 0; i < 46; i++) {
        body += `<path d="${blob(r, r() * W, r() * H, 7 + r() * 13)}" fill="${cols[i % 3]}"/>`;
      }
      break;
    }
    case "tiger": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      defs += `<radialGradient id="${uid}t"><stop offset="0" stop-color="${shift(c0, 0.18)}"/><stop offset="1" stop-color="${c0}" stop-opacity="0"/></radialGradient>`;
      body += `<ellipse cx="${f(r() * W)}" cy="${H / 2}" rx="110" ry="60" fill="url(#${uid}t)"/>`;
      let x = -20 + r() * 12;
      while (x < W + 20) {
        const w = 3 + r() * 6;
        const top = -10 + r() * 20;
        const len = 50 + r() * 90;
        const bend = -30 + r() * 60;
        const xs = x + 0.35 * len;
        body += `<path d="M${f(x)} ${f(top)} Q${f(xs + bend)} ${f(top + len / 2)} ${f(x + 0.25 * len)} ${f(top + len)} L${f(x + 0.25 * len + w * 0.3)} ${f(top + len)} Q${f(xs + bend + w * 1.6)} ${f(top + len / 2)} ${f(x + w)} ${f(top)}Z" fill="${c1}"/>`;
        if (r() < 0.5) {
          const y2 = H - r() * 30;
          body += `<path d="M${f(x + 6)} ${f(H + 10)} Q${f(x + 16 + bend / 3)} ${f(y2)} ${f(x + 30)} ${f(y2 - 30)} L${f(x + 32)} ${f(y2 - 28)} Q${f(x + 22)} ${f(y2 + 10)} ${f(x + 14)} ${f(H + 10)}Z" fill="${c1}"/>`;
        }
        x += 10 + r() * 16;
      }
      break;
    }
    case "digital": {
      const s = 8;
      const cols = [c0, c1, c2, c3];
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 70; i++) {
        const col = cols[1 + Math.floor(r() * 3)];
        let x = Math.floor(r() * (W / s));
        let y = Math.floor(r() * (H / s));
        const len = 3 + Math.floor(r() * 7);
        for (let k = 0; k < len; k++) {
          body += `<rect x="${x * s}" y="${y * s}" width="${s}" height="${s}" fill="${col}"/>`;
          if (r() < 0.5) x += r() < 0.5 ? 1 : -1;
          else y += r() < 0.5 ? 1 : -1;
        }
      }
      break;
    }
    case "carbon": {
      defs += `<pattern id="${uid}c" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${c0}"/><rect width="4" height="4" fill="${c1}"/><rect x="4" y="4" width="4" height="4" fill="${c1}"/><rect width="4" height="1" fill="#fff" opacity=".08"/></pattern>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}c)"/>`;
      if (c[2]) {
        const y = 20 + r() * 80;
        body += `<path d="M0 ${f(y)} L${W} ${f(y - 20 + r() * 40)}" stroke="${c[2]}" stroke-width="${f(4 + r() * 5)}"/>`;
      }
      defs += `<linearGradient id="${uid}cg" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}cg)"/>`;
      break;
    }
    case "spritzer": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 16; i++) {
        const col = i % 3 === 0 ? c2 : c1;
        const cx = r() * W;
        const cy = r() * H;
        const rad = 4 + r() * 12;
        body += `<path d="${blob(r, cx, cy, rad)}" fill="${col}"/>`;
        const sats = 4 + Math.floor(r() * 7);
        for (let k = 0; k < sats; k++) {
          const a = r() * Math.PI * 2;
          const dist = rad * (1.4 + r() * 2.4);
          body += `<circle cx="${f(cx + Math.cos(a) * dist * 1.3)}" cy="${f(cy + Math.sin(a) * dist)}" r="${f(0.8 + r() * 2.6)}" fill="${col}"/>`;
        }
      }
      break;
    }
    case "marmor": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 26; i++) {
        let y = r() * H;
        let d = `M-10 ${f(y)}`;
        for (let x = 0; x <= W + 20; x += 32) {
          y += -14 + r() * 28;
          d += ` S${f(x + 16)} ${f(y + (-12 + r() * 24))} ${f(x + 32)} ${f(y)}`;
        }
        const col = i % 4 === 0 ? c2 : c1;
        body += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${f(0.6 + r() * (i % 4 === 0 ? 2.4 : 5))}" opacity="${f(0.35 + r() * 0.55)}"/>`;
      }
      break;
    }
    case "galaxie": {
      defs += `<filter id="${uid}gb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 7; i++) {
        body += `<ellipse cx="${f(r() * W)}" cy="${f(r() * H)}" rx="${f(20 + r() * 40)}" ry="${f(10 + r() * 24)}" fill="${i % 2 ? c1 : c2}" opacity="${f(0.35 + r() * 0.4)}" filter="url(#${uid}gb)"/>`;
      }
      for (let i = 0; i < 90; i++) {
        const big = r() < 0.08;
        body += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(big ? 1.4 + r() : 0.3 + r() * 0.8)}" fill="#fff" opacity="${f(0.5 + r() * 0.5)}"/>`;
        if (big) {
          const x = r() * W;
          const y = r() * H;
          body += `<path d="M${f(x - 5)} ${f(y)} L${f(x + 5)} ${f(y)} M${f(x)} ${f(y - 5)} L${f(x)} ${f(y + 5)}" stroke="#fff" stroke-width=".8" opacity=".8"/>`;
        }
      }
      break;
    }
    case "flammen": {
      defs += `<linearGradient id="${uid}f" x1="0" x2="1"><stop offset="0" stop-color="${c2}"/><stop offset=".55" stop-color="${c1}"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 14; i++) {
        const y = -10 + r() * (H + 20);
        const len = 80 + r() * 150;
        const th = 8 + r() * 18;
        const wob = -20 + r() * 40;
        body += `<path d="M-10 ${f(y - th)} Q${f(len * 0.4)} ${f(y - th + wob)} ${f(len * 0.7)} ${f(y - th * 0.2 + wob)} Q${f(len * 0.85)} ${f(y + wob * 0.6)} ${f(len)} ${f(y - th * 0.4)} Q${f(len * 0.8)} ${f(y + th * 0.6)} ${f(len * 0.55)} ${f(y + th * 0.5)} Q${f(len * 0.3)} ${f(y + th)} -10 ${f(y + th)}Z" fill="url(#${uid}f)" opacity="${f(0.55 + r() * 0.45)}"/>`;
      }
      break;
    }
    case "welle": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      const amp = 6 + r() * 8;
      const len = 40 + r() * 30;
      const ph = r() * len;
      const cols = [c1, c2, c1];
      for (let i = 0; i < 9; i++) {
        const y = -8 + i * 17 + r() * 4;
        let d = `M${f(-ph - len)} ${f(y)}`;
        for (let x = -ph - len; x < W + len; x += len) d += ` q${f(len / 4)} ${f(-amp)} ${f(len / 2)} 0 t${f(len / 2)} 0`;
        body += `<path d="${d}" fill="none" stroke="${cols[i % 3]}" stroke-width="${f(3 + r() * 5)}" opacity="${f(0.6 + r() * 0.4)}"/>`;
      }
      break;
    }
    case "schaltkreis": {
      defs += `<filter id="${uid}sg" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/><g filter="url(#${uid}sg)">`;
      for (let i = 0; i < 26; i++) {
        let x = Math.round((r() * W) / 8) * 8;
        let y = Math.round((r() * H) / 8) * 8;
        let d = `M${x} ${y}`;
        for (let k = 0; k < 4; k++) {
          if (k % 2 === 0) x += (r() < 0.5 ? -1 : 1) * 8 * (2 + Math.floor(r() * 6));
          else y += (r() < 0.5 ? -1 : 1) * 8 * (1 + Math.floor(r() * 3));
          d += ` L${x} ${y}`;
        }
        const col = i % 5 === 0 ? c2 : c1;
        body += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.6"/><circle cx="${x}" cy="${y}" r="2.6" fill="${c0}" stroke="${col}" stroke-width="1.4"/>`;
      }
      body += `</g>`;
      break;
    }
    case "kristall": {
      const cols = [c0, c1, c2];
      const step = 22;
      const jit: number[][] = [];
      for (let gx = 0; gx <= W / step + 1; gx++) {
        jit[gx] = [];
        for (let gy = 0; gy <= H / step + 1; gy++) jit[gx][gy] = (r() - 0.5) * step * 0.8;
      }
      const pt = (gx: number, gy: number) => [gx * step + jit[gx][gy], gy * step - jit[gx][gy] * 0.7];
      for (let gx = 0; gx <= W / step; gx++) {
        for (let gy = 0; gy <= H / step; gy++) {
          const a = pt(gx, gy);
          const b = pt(gx + 1, gy);
          const cc = pt(gx, gy + 1);
          const d2 = pt(gx + 1, gy + 1);
          const c1x = cols[Math.floor(r() * 3)];
          const c2x = cols[Math.floor(r() * 3)];
          body += `<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}L${f(cc[0])} ${f(cc[1])}Z" fill="${shift(c1x, (r() - 0.5) * 0.2)}"/>`;
          body += `<path d="M${f(b[0])} ${f(b[1])}L${f(d2[0])} ${f(d2[1])}L${f(cc[0])} ${f(cc[1])}Z" fill="${shift(c2x, (r() - 0.5) * 0.2)}"/>`;
        }
      }
      body += `<path d="M0 ${H} L${W} 0" stroke="#fff" stroke-width="30" opacity=".07"/>`;
      break;
    }
    case "schuppen": {
      body += `<rect width="${W}" height="${H}" fill="${c2}"/>`;
      const s = 14;
      const ox = r() * s;
      defs += `<radialGradient id="${uid}s" cx=".5" cy=".2" r=".9"><stop offset="0" stop-color="${shift(c0, 0.12)}"/><stop offset=".6" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></radialGradient>`;
      for (let row = -1; row < H / (s * 0.6) + 1; row++) {
        const y = row * s * 0.6;
        for (let col = -1; col < W / s + 1; col++) {
          const x = col * s + (row % 2 ? s / 2 : 0) - ox;
          body += `<path d="M${f(x)} ${f(y)} Q${f(x)} ${f(y + s * 0.9)} ${f(x + s / 2)} ${f(y + s)} Q${f(x + s)} ${f(y + s * 0.9)} ${f(x + s)} ${f(y)}Z" fill="url(#${uid}s)" stroke="${c2}" stroke-width=".8"/>`;
        }
      }
      break;
    }
    case "neon": {
      defs += `<filter id="${uid}n" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/><g filter="url(#${uid}n)" fill="none" stroke-linecap="round" stroke-linejoin="round">`;
      for (let i = 0; i < 9; i++) {
        let x = -10;
        let y = r() * H;
        let d = `M${x} ${f(y)}`;
        while (x < W + 10) {
          x += 14 + r() * 26;
          y += -22 + r() * 44;
          y = Math.max(4, Math.min(H - 4, y));
          d += ` L${f(x)} ${f(y)}`;
        }
        body += `<path d="${d}" stroke="${i % 2 ? c1 : c2}" stroke-width="${f(1.2 + r() * 1.8)}"/>`;
      }
      body += `</g>`;
      break;
    }
  }
  return [defs, body];
}

// ------------------------------------------------------------------ Zusammenbau

const PAINT = {
  metal: "#7e8794",
  dark: "#24272d",
  grip: "#2e3138",
};

export interface ArtOptions {
  seed: number;
  wear: number;
  shimmer?: boolean;
}

/** Komplettes SVG eines Gegenstands */
export function itemSvg(skin: Skin, opt: ArtOptions): string {
  const uid = "k";
  const parts = SHAPES[skin.model];
  const r = rng(opt.seed * 31 + 7);
  const skinPaths = parts.filter((p) => p.p === "skin").map((p) => p.d);
  const [pdefs, pbody] = pattern(skin.pattern, skin.colors, opt.seed, uid, SPAN[MODELS[skin.model].kind]);
  const isKnife = MODELS[skin.model].kind === "messer";

  // Abnutzung: Kratzer + abgeplatzte Farbe (zeigt das Metall darunter)
  let wear = "";
  const w = opt.wear;
  const chips = Math.round(w * w * 60);
  for (let i = 0; i < chips; i++) {
    wear += `<path d="${blob(r, r() * W, r() * H, 1.2 + r() * (2 + w * 6))}" fill="#9aa3ae" opacity="${f(0.55 + r() * 0.4)}"/>`;
  }
  const scratches = Math.round(w * 50);
  for (let i = 0; i < scratches; i++) {
    const x = r() * W;
    const y = r() * H;
    const a = r() * Math.PI;
    const l = 3 + r() * 14;
    wear += `<path d="M${f(x)} ${f(y)} l${f(Math.cos(a) * l)} ${f(Math.sin(a) * l)}" stroke="#e8ecf0" stroke-width=".6" opacity="${f(0.25 + r() * 0.4)}"/>`;
  }
  const sat = f(1 - w * 0.45);

  const defs =
    `<clipPath id="${uid}clip">${skinPaths.map((d) => `<path d="${d}"/>`).join("")}</clipPath>` +
    `<linearGradient id="${uid}sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".3" stop-color="#fff" stop-opacity=".04"/><stop offset=".7" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>` +
    `<linearGradient id="${uid}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c3cad3"/><stop offset=".45" stop-color="${PAINT.metal}"/><stop offset="1" stop-color="#3d434c"/></linearGradient>` +
    `<linearGradient id="${uid}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4f58"/><stop offset="1" stop-color="#15171b"/></linearGradient>` +
    `<pattern id="${uid}g" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="${PAINT.grip}"/><circle cx="2" cy="2" r=".8" fill="#454a53"/></pattern>` +
    `<linearGradient id="${uid}holo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6ad5"/><stop offset=".25" stop-color="#ffe14d"/><stop offset=".5" stop-color="#5affd0"/><stop offset=".75" stop-color="#6ab0ff"/><stop offset="1" stop-color="#c06aff"/></linearGradient>` +
    `<filter id="${uid}sat"><feColorMatrix type="saturate" values="${sat}"/></filter>` +
    `<filter id="${uid}shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity=".55"/></filter>` +
    pdefs;

  const fillOf = (p: Part) =>
    p.p === "metal" ? `url(#${uid}m)` : p.p === "dark" ? `url(#${uid}d)` : p.p === "grip" ? `url(#${uid}g)` : "#9ee8ff";

  let under = "";
  let over = "";
  let outline = "";
  // Reihenfolge der Teile beibehalten: alles vor dem ersten Skin-Teil liegt darunter
  const firstSkin = parts.findIndex((p) => p.p === "skin");
  parts.forEach((p, i) => {
    if (p.p === "skin") {
      outline += `<path d="${p.d}"/>`;
      return;
    }
    if (p.p === "stroke") {
      const s = `<path d="${p.d}" fill="none" stroke="url(#${uid}m)" stroke-width="${p.w ?? 4}" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (i < firstSkin) under += s;
      else over += s;
      return;
    }
    if (p.p === "detail") {
      over += `<path d="${p.d}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="${p.w ?? 1.5}" stroke-linecap="round"/>`;
      return;
    }
    const s = `<path d="${p.d}" fill="${fillOf(p)}" fill-rule="evenodd" stroke="#0b0c0f" stroke-opacity=".7" stroke-width="1.2" stroke-linejoin="round"/>`;
    if (i < firstSkin) under += s;
    else over += s;
  });

  const shimmer = opt.shimmer
    ? `<rect width="${W}" height="${H}" fill="url(#${uid}holo)" opacity=".28" style="mix-blend-mode:color-dodge"/>`
    : "";
  // Klingen: polierte Schneide als heller Streifen
  const edge = isKnife ? `<rect y="${H * 0.62}" width="${W}" height="4" fill="#fff" opacity=".18"/>` : "";

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}"><defs>${defs}</defs>` +
    `<g filter="url(#${uid}shadow)">` +
    under +
    `<g clip-path="url(#${uid}clip)"><g filter="url(#${uid}sat)">${pbody}</g>${shimmer}${wear}${edge}<rect width="${W}" height="${H}" fill="url(#${uid}sh)"/></g>` +
    `<g fill="none" stroke="#0b0c0f" stroke-opacity=".75" stroke-width="1.4" stroke-linejoin="round">${outline}</g>` +
    over +
    `</g></svg>`
  );
}

/** Kiste als SVG (Bildinhalt) */
export function caseSvg(c: CaseDef): string {
  const [body, accent, glow] = c.colors;
  const id = "c";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150" width="400" height="300"><defs>` +
    `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shift(body, 0.14)}"/><stop offset="1" stop-color="${shift(body, -0.12)}"/></linearGradient>` +
    `<linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shift(body, 0.24)}"/><stop offset="1" stop-color="${shift(body, 0.02)}"/></linearGradient>` +
    `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shift(accent, 0.15)}"/><stop offset="1" stop-color="${shift(accent, -0.15)}"/></linearGradient>` +
    `<radialGradient id="${id}g"><stop offset="0" stop-color="${glow}" stop-opacity=".95"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>` +
    `<filter id="${id}s" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000" flood-opacity=".45"/></filter>` +
    `</defs>` +
    `<ellipse cx="100" cy="138" rx="78" ry="8" fill="#000" opacity=".25"/>` +
    `<g filter="url(#${id}s)">` +
    // Korpus
    `<path d="M24 62 L176 62 L170 132 Q169 136 164 136 L36 136 Q31 136 30 132 Z" fill="url(#${id}b)" stroke="#000" stroke-opacity=".5" stroke-width="2"/>` +
    // Deckel
    `<path d="M18 40 Q18 30 28 30 L172 30 Q182 30 182 40 L182 60 Q182 64 178 64 L22 64 Q18 64 18 60 Z" fill="url(#${id}l)" stroke="#000" stroke-opacity=".5" stroke-width="2"/>` +
    // Leuchtspalt
    `<rect x="22" y="62" width="156" height="5" fill="${glow}"/>` +
    `<ellipse cx="100" cy="64" rx="70" ry="10" fill="url(#${id}g)"/>` +
    // Beschläge
    `<path d="M32 30 L44 30 L44 136 L36 136 Q34 136 34 132 Z" fill="url(#${id}a)" opacity=".95"/>` +
    `<path d="M156 30 L168 30 L166 132 Q166 136 164 136 L156 136 Z" fill="url(#${id}a)" opacity=".95"/>` +
    `<rect x="18" y="44" width="164" height="7" fill="url(#${id}a)"/>` +
    `<rect x="31" y="118" width="138" height="6" fill="url(#${id}a)" opacity=".9"/>` +
    // Schloss
    `<rect x="86" y="54" width="28" height="30" rx="5" fill="url(#${id}a)" stroke="#000" stroke-opacity=".5" stroke-width="2"/>` +
    `<circle cx="100" cy="66" r="4.5" fill="#111"/><rect x="98" y="66" width="4" height="10" fill="#111"/>` +
    // Glanz
    `<path d="M24 34 L176 34" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>` +
    `</g>` +
    `<text x="100" y="108" font-size="26" text-anchor="middle">${c.emblem}</text>` +
    `</svg>`
  );
}

// ------------------------------------------------------------------ Cache (Blob-URLs)

const urlCache = new Map<string, string>();

function cachedUrl(key: string, make: () => string): string {
  let u = urlCache.get(key);
  if (!u) {
    u = URL.createObjectURL(new Blob([make()], { type: "image/svg+xml" }));
    urlCache.set(key, u);
  }
  return u;
}

export function itemUrl(skin: Skin, opt: ArtOptions): string {
  return cachedUrl(`${skin.id}|${opt.seed}|${opt.wear}|${opt.shimmer ? 1 : 0}`, () => itemSvg(skin, opt));
}

/** Vorschau eines Skins (fester Seed, kaum Abnutzung) – für Walze und Kisten-Inhalt */
export function previewUrl(skin: Skin): string {
  return itemUrl(skin, { seed: 500, wear: 0.03 });
}

export function caseUrl(id: string): string {
  const c = caseById(id);
  return c ? cachedUrl(`case|${id}`, () => caseSvg(c)) : "";
}
