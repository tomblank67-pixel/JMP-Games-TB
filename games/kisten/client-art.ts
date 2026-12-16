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
import { TRUMP_FX } from "./client-trump-art";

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
  wolf: [
    P("grip", "M66 66 L104 66 L94 118 Q92 124 85 124 L56 124 Q49 124 50 117 Z"),
    P("detail", "M64 80 L96 80 M62 92 L94 92 M60 104 L92 104", 1.3),
    P("stroke", "M104 72 Q106 94 128 94 L134 94 Q142 92 142 74", 4.5),
    P("dark", "M116 74 L122 74 Q124 86 116 90 Z"),
    P("dark", "M222 37 L234 37 L234 55 L222 55 Z"),
    P("skin", "M54 30 L214 30 Q224 30 226 38 L226 60 L54 60 Q50 60 50 56 L50 34 Q50 30 54 30 Z"),
    P("skin", "M56 60 L222 60 L222 70 L150 70 L146 75 L104 75 L100 70 L56 70 Z"),
    P("dark", "M150 37 L160 37 L160 51 L150 51 Z M168 37 L178 37 L178 51 L168 51 Z M186 37 L196 37 L196 51 L186 51 Z"),
    P("detail", "M62 34 L62 56 M68 34 L68 56 M74 34 L74 56 M80 34 L80 56", 1.6),
    P("metal", "M56 24 L68 24 L68 30 L56 30 Z"),
    P("metal", "M206 24 L214 24 L214 30 L206 30 Z"),
    P("detail", "M90 45 L140 45", 1.2),
  ],
  hornisse: [
    P("stroke", "M60 46 L18 46 L18 74 L30 74 L60 62", 5),
    P("grip", "M92 62 L112 62 L104 104 Q102 110 96 110 L86 108 Q81 107 82 101 Z"),
    P("stroke", "M112 66 Q114 82 124 84", 3.5),
    P("dark", "M208 38 L248 38 Q252 38 252 42 L252 54 Q252 58 248 58 L208 58 Z"),
    P("metal", "M198 42 L210 42 L210 54 L198 54 Z"),
    P("skin", "M62 36 L190 36 Q198 36 198 44 L198 58 L160 58 L150 92 L120 92 L112 62 L62 62 Q58 62 58 58 L58 40 Q58 36 62 36 Z"),
    P("skin", "M126 92 L146 92 L150 124 L132 126 Z"),
    P("dark", "M70 30 L180 30 L180 36 L70 36 Z"),
    P("detail", "M78 30 L78 36 M90 30 L90 36 M102 30 L102 36 M114 30 L114 36 M126 30 L126 36 M138 30 L138 36 M150 30 L150 36 M162 30 L162 36", 1.2),
    P("dark", "M120 16 L150 16 Q154 16 154 20 L154 30 L116 30 L116 20 Q116 16 120 16 Z"),
    P("glass", "M148 19 L151 19 L151 28 L148 28 Z"),
    P("detail", "M164 44 L192 44 M164 50 L192 50", 1.3),
  ],
  baer: [
    P("grip", "M70 68 L88 68 L80 104 Q78 108 73 107 L64 105 Z"),
    P("stroke", "M88 72 Q90 84 100 84", 3.5),
    P("stroke", "M214 60 L230 102 M222 60 L204 102", 3),
    P("metal", "M210 50 L246 50 L246 57 L210 57 Z"),
    P("dark", "M242 46 L254 46 L254 61 L242 61 Z"),
    P("skin", "M6 56 Q6 48 14 48 L60 46 L60 72 L20 84 Q8 86 6 76 Z"),
    P("skin", "M60 40 L150 40 L150 70 L60 72 Z"),
    P("skin", "M150 44 L212 45 L212 63 L150 66 Z"),
    P("dark", "M158 50 L166 50 L166 58 L158 58 Z M172 50 L180 50 L180 58 L172 58 Z M186 50 L194 50 L194 58 L186 58 Z M200 50 L206 50 L206 58 L200 58 Z"),
    P("dark", "M104 70 L140 70 L142 104 Q142 108 138 108 L108 108 Q104 108 104 104 Z"),
    P("detail", "M110 80 L136 80 M110 90 L136 90", 1.3),
    P("dark", "M94 28 L136 28 L140 41 L131 41 L129 34 L101 34 L99 41 L90 41 Z"),
    P("detail", "M18 60 L52 58", 1.2),
  ],
  dachs: [
    P("stroke", "M104 76 Q106 92 120 90", 3.5),
    P("metal", "M100 41 L109 41 L111 50 L100 50 Z"),
    P("metal", "M130 47 L214 47 Q219 47 219 52 L219 60 L130 61 Z"),
    P("metal", "M130 62 L219 62 L219 71 Q219 76 214 76 L130 76 Z"),
    P("dark", "M215 49 L222 49 L222 59 L215 59 Z M215 64 L222 64 L222 74 L215 74 Z"),
    P("skin", "M28 64 Q40 58 70 57 L100 58 L98 76 L66 80 Q48 94 38 110 Q32 118 22 114 Q12 109 17 98 Z"),
    P("skin", "M96 48 L132 48 L132 78 L96 78 Z"),
    P("skin", "M136 74 L198 74 Q203 82 197 90 L141 90 Q134 82 136 74 Z"),
    P("detail", "M144 79 L192 79 M144 85 L192 85", 1.2),
    P("detail", "M104 56 L126 56", 1.2),
  ],
  armbrust: [
    P("grip", "M80 66 L98 66 L90 100 Q88 104 83 103 L74 101 Z"),
    P("stroke", "M98 70 Q100 82 110 82", 3),
    P("skin", "M8 58 Q8 52 16 52 L120 50 L200 54 L200 64 L120 68 L60 70 L24 84 Q10 86 8 76 Z"),
    P("skin", "M188 58 Q196 30 218 9 L226 14 Q206 36 199 59 Z"),
    P("skin", "M188 60 Q196 90 218 113 L226 108 Q206 86 199 59 Z"),
    P("stroke", "M222 12 L150 58 L222 110", 1.4),
    P("metal", "M140 52 L236 52 L236 56 L140 56 Z"),
    P("dark", "M236 48 L250 54 L236 60 Z"),
    P("dark", "M100 38 L150 38 Q155 38 155 43 L155 47 L100 47 Z"),
    P("glass", "M150 40 L153 40 L153 45 L150 45 Z"),
    P("metal", "M192 52 L202 52 L202 66 L192 66 Z"),
  ],
  katana: [
    P("metal", "M2 59 L9 58 L9 70 L2 69 Z"),
    P("grip", "M8 58 L70 58 L70 70 L8 70 Q5 64 8 58 Z"),
    P("detail", "M14 58 L22 70 M22 58 L14 70 M30 58 L38 70 M38 58 L30 70 M46 58 L54 70 M54 58 L46 70", 1.3),
    P("dark", "M70 46 Q76 44 81 46 L81 82 Q76 84 70 82 Z"),
    P("metal", "M81 54 L91 54 L91 74 L81 74 Z"),
    P("skin", "M90 54 Q170 50 230 37 Q248 33 255 41 Q246 57 228 63 Q170 75 90 74 Z"),
    P("detail", "M96 68 Q170 64 240 50", 1.4),
  ],
  kralle: [
    P("metal", "M26 86 m-14 0 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0 Z M26 86 m-8 0 a8 8 0 1 1 16 0 a8 8 0 1 1 -16 0 Z"),
    P("grip", "M34 78 Q60 60 100 58 L118 58 L118 74 L98 76 Q66 80 46 98 Q38 92 34 78 Z"),
    P("metal", "M114 52 L124 52 L124 80 L114 80 Z"),
    P("skin", "M124 56 Q190 48 228 70 Q248 84 244 112 Q230 88 196 80 Q160 74 124 78 Z"),
    P("detail", "M132 66 Q190 60 232 82", 1.6),
  ],
  beil: [
    P("grip", "M10 66 Q10 60 16 60 L168 58 L168 70 L16 72 Q10 72 10 66 Z"),
    P("detail", "M30 60 L30 72 M44 60 L44 72 M58 60 L58 72", 1.2),
    P("skin", "M160 50 L198 50 Q214 28 238 12 Q252 40 249 64 Q252 90 238 116 Q214 100 198 78 L160 78 Z"),
    P("metal", "M150 52 L168 52 L168 76 L150 76 Z"),
    P("detail", "M234 18 Q246 64 234 110", 2),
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
  mg: [6, 212],
  armbrust: [8, 226],
  schwert: [90, 254],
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
    case "pixel": {
      // 8-Bit-Blöcke: zwei Wellenfelder + Rauschen → Farbstufen
      const s = 8;
      const cols = [c0, c1, c2, c3];
      const a = 0.05 + r() * 0.05;
      const b = 0.08 + r() * 0.08;
      const p1 = r() * 10;
      const p2 = r() * 10;
      for (let y = 0; y < H; y += s) {
        for (let x = 0; x < W; x += s) {
          const v = Math.sin(x * a + p1) + Math.cos(y * b + p2 + x * 0.01) + (r() - 0.5) * 0.9;
          const i = Math.max(0, Math.min(3, Math.floor((v + 2.4) / 1.2)));
          body += `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${cols[i]}"/>`;
        }
      }
      for (let i = 0; i < 14; i++) {
        body += `<rect x="${Math.floor(r() * (W / s)) * s + 2}" y="${Math.floor(r() * (H / s)) * s + 2}" width="3" height="3" fill="#fff" opacity=".5"/>`;
      }
      break;
    }
    case "holz": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      const knots: [number, number][] = [];
      for (let i = 0; i < 2; i++) knots.push([30 + r() * (W - 60), 20 + r() * (H - 40)]);
      for (let i = 0; i < 34; i++) {
        let y = (i / 34) * H + r() * 3;
        let d = `M-10 ${f(y)}`;
        for (let x = 0; x <= W + 20; x += 16) {
          let bend = 0;
          for (const [kx, ky] of knots) {
            const dx = (x - kx) / 26;
            bend += (y < ky ? -1 : 1) * 9 * Math.exp(-dx * dx) * Math.exp(-Math.pow((y - ky) / 18, 2));
          }
          d += ` L${f(x)} ${f(y + bend + (r() - 0.5) * 1.2)}`;
        }
        body += `<path d="${d}" fill="none" stroke="${i % 5 === 0 ? c2 : c1}" stroke-width="${f(0.6 + r() * 1.8)}" opacity="${f(0.45 + r() * 0.45)}"/>`;
      }
      for (const [kx, ky] of knots) {
        for (let k = 0; k < 4; k++) body += `<ellipse cx="${f(kx)}" cy="${f(ky)}" rx="${10 - k * 2.2}" ry="${5 - k}" fill="none" stroke="${c1}" stroke-width="1.2" opacity=".8"/>`;
        body += `<ellipse cx="${f(kx)}" cy="${f(ky)}" rx="2.2" ry="1.2" fill="${c1}"/>`;
      }
      break;
    }
    case "bluete": {
      defs += `<linearGradient id="${uid}bl" x1="0" x2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${shift(c0, 0.1)}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}bl)"/>`;
      // Zweige
      for (let i = 0; i < 3; i++) {
        let x = -10;
        let y = r() * H;
        let d = `M${f(x)} ${f(y)}`;
        while (x < W) {
          x += 24 + r() * 30;
          y += -18 + r() * 36;
          d += ` Q${f(x - 12)} ${f(y - 10 + r() * 20)} ${f(x)} ${f(y)}`;
        }
        body += `<path d="${d}" fill="none" stroke="${c2}" stroke-width="${f(2 + r() * 2)}" stroke-linecap="round"/>`;
      }
      // Blüten (5 Blätter)
      for (let i = 0; i < 22; i++) {
        const cx = r() * W;
        const cy = r() * H;
        const rad = 4 + r() * 6;
        const rot = r() * 72;
        let petals = "";
        for (let k = 0; k < 5; k++) {
          petals += `<ellipse cx="0" cy="${f(-rad * 0.62)}" rx="${f(rad * 0.42)}" ry="${f(rad * 0.62)}" transform="rotate(${k * 72})"/>`;
        }
        body += `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${f(rot)})" fill="${c1}">${petals}<circle r="${f(rad * 0.22)}" fill="${c3 === c1 ? "#fff6c0" : c3}"/></g>`;
      }
      for (let i = 0; i < 26; i++) {
        body += `<ellipse cx="${f(r() * W)}" cy="${f(r() * H)}" rx="2.4" ry="1.3" fill="${c1}" opacity=".75" transform="rotate(${f(r() * 180)} ${f(r() * W)} ${f(r() * H)})"/>`;
      }
      break;
    }
    case "zebra": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      let x = -30 + r() * 10;
      while (x < W + 20) {
        const w = 5 + r() * 7;
        const wob = 6 + r() * 10;
        const ph = r() * 6;
        let left = `M${f(x)} -5`;
        let right = "";
        for (let y = -5; y <= H + 5; y += 11) {
          const dx = Math.sin(y * 0.06 + ph) * wob + y * 0.25;
          left += ` L${f(x + dx)} ${y}`;
          right = ` L${f(x + dx + w * (0.6 + 0.5 * Math.sin(y * 0.09 + ph)))} ${y}` + right;
        }
        body += `<path d="${left}${right}Z" fill="${c1}"/>`;
        x += w + 7 + r() * 9;
      }
      break;
    }
    case "eis": {
      defs += `<linearGradient id="${uid}e" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset=".45" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}e)"/>`;
      // Risse (verzweigt)
      const crack = (x: number, y: number, a: number, len: number, depth: number): void => {
        let d = `M${f(x)} ${f(y)}`;
        for (let k = 0; k < 5; k++) {
          a += (r() - 0.5) * 0.9;
          x += Math.cos(a) * len / 5;
          y += Math.sin(a) * len / 5;
          d += ` L${f(x)} ${f(y)}`;
          if (depth > 0 && r() < 0.3) crack(x, y, a + (r() < 0.5 ? 0.9 : -0.9), len * 0.5, depth - 1);
        }
        body += `<path d="${d}" fill="none" stroke="#fff" stroke-width="${f(0.5 + depth * 0.5)}" opacity="${f(0.5 + depth * 0.15)}"/>`;
      };
      for (let i = 0; i < 5; i++) crack(r() * W, r() * H, r() * Math.PI * 2, 90 + r() * 60, 2);
      // Eiskristalle
      for (let i = 0; i < 9; i++) {
        const x = r() * W;
        const y = r() * H;
        const s = 3 + r() * 5;
        let d = "";
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          d += `M${f(x - Math.cos(a) * s)} ${f(y - Math.sin(a) * s)} L${f(x + Math.cos(a) * s)} ${f(y + Math.sin(a) * s)} `;
        }
        body += `<path d="${d}" stroke="#fff" stroke-width=".9" opacity=".85"/>`;
      }
      body += `<path d="M${f(r() * 80)} 0 l60 0 l-90 ${H} l-60 0Z" fill="#fff" opacity=".14"/>`;
      break;
    }
    case "blitz": {
      defs += `<filter id="${uid}bz" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
      defs += `<radialGradient id="${uid}bc"><stop offset="0" stop-color="${c1}" stop-opacity=".45"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 3; i++) body += `<ellipse cx="${f(r() * W)}" cy="${f(r() * H)}" rx="70" ry="40" fill="url(#${uid}bc)"/>`;
      body += `<g filter="url(#${uid}bz)" fill="none" stroke-linejoin="bevel">`;
      const bolt = (x: number, y: number, dx: number, n: number, w: number): void => {
        let d = `M${f(x)} ${f(y)}`;
        for (let k = 0; k < n; k++) {
          x += dx * (6 + r() * 10) + (r() - 0.5) * 16;
          y += 8 + r() * 10;
          d += ` L${f(x)} ${f(y)}`;
          if (w > 1 && r() < 0.25) bolt(x, y, -dx, 3, w * 0.5);
        }
        body += `<path d="${d}" stroke="${w > 1 ? c2 : c1}" stroke-width="${f(w)}"/>`;
      };
      for (let i = 0; i < 4; i++) bolt(r() * W, -6, r() < 0.5 ? 1 : -1, 9, 2.4);
      body += `</g>`;
      break;
    }
    case "waben": {
      defs += `<filter id="${uid}wg" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      const s = 9;
      const hw = s * Math.sqrt(3);
      const ox = r() * hw;
      let lines = "";
      let lit = "";
      for (let row = -1; row < H / (s * 1.5) + 1; row++) {
        for (let col = -1; col < W / hw + 1; col++) {
          const cx = col * hw + (row % 2 ? hw / 2 : 0) - ox;
          const cy = row * s * 1.5;
          let d = "";
          for (let k = 0; k < 6; k++) {
            const a = Math.PI / 6 + (k * Math.PI) / 3;
            d += `${k ? "L" : "M"}${f(cx + Math.cos(a) * (s - 1.2))} ${f(cy + Math.sin(a) * (s - 1.2))}`;
          }
          lines += `<path d="${d}Z"/>`;
          if (r() < 0.12) lit += `<path d="${d}Z" fill="${c2}" opacity="${f(0.5 + r() * 0.5)}"/>`;
        }
      }
      body += `<g fill="${shift(c0, 0.06)}" stroke="${c1}" stroke-width="1.3">${lines}</g><g filter="url(#${uid}wg)">${lit}</g>`;
      break;
    }
    case "gravur": {
      // poliertes Edelmetall mit Ranken-Gravur
      defs += `<linearGradient id="${uid}gv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shift(c1, 0.25)}"/><stop offset=".35" stop-color="${c1}"/><stop offset=".55" stop-color="${c0}"/><stop offset="1" stop-color="${shift(c0, -0.2)}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#${uid}gv)"/>`;
      const spiral = (cx: number, cy: number, rad: number, dir: number, rot: number): string => {
        let d = "";
        for (let t = 0; t <= 1.001; t += 0.05) {
          const a = rot + dir * t * Math.PI * 3.2;
          const rr = rad * (1 - t * 0.85);
          d += `${t ? "L" : "M"}${f(cx + Math.cos(a) * rr)} ${f(cy + Math.sin(a) * rr)}`;
        }
        return d;
      };
      let g = "";
      for (let x = -20 + r() * 20; x < W + 20; x += 34) {
        const up = (Math.round(x / 34) % 2) ? 1 : -1;
        const cy = H / 2 + up * (10 + r() * 6);
        g += `<path d="${spiral(x, cy, 14 + r() * 4, up, r() * 6)}"/>`;
        g += `<path d="M${f(x - 17)} ${f(H / 2)} Q${f(x)} ${f(H / 2 + up * 30)} ${f(x + 17)} ${f(H / 2)}"/>`;
        g += `<path d="M${f(x + 6)} ${f(cy - up * 14)} q6 ${-up * 8} 14 ${-up * 4} q-6 ${up * 6} -14 ${up * 4}Z" fill="${c2}" fill-opacity=".55"/>`;
      }
      for (let i = 0; i < 3; i++) {
        const y = 14 + i * 50 + r() * 8;
        g += `<path d="M0 ${f(y)} L${W} ${f(y)}" stroke-dasharray="2 3"/>`;
      }
      body += `<g fill="none" stroke="${c2}" stroke-width="1.4" stroke-linecap="round" opacity=".85">${g}</g>`;
      body += `<g fill="none" stroke="#fff" stroke-width=".7" opacity=".35" transform="translate(.8 .8)">${g}</g>`;
      body += `<path d="M${f(30 + r() * 120)} 0 l26 0 l-40 ${H} l-26 0Z" fill="#fff" opacity=".22"/>`;
      break;
    }
    case "aurora": {
      defs += `<filter id="${uid}au" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>`;
      defs += `<linearGradient id="${uid}a1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}" stop-opacity="0"/><stop offset=".5" stop-color="${c1}"/><stop offset="1" stop-color="${c2}" stop-opacity=".2"/></linearGradient>`;
      defs += `<linearGradient id="${uid}a2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c2}" stop-opacity="0"/><stop offset=".6" stop-color="${c2}"/><stop offset="1" stop-color="${c3}" stop-opacity="0"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 90; i++) body += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.5 + r() * 1)}" fill="#fff" opacity="${f(0.5 + r() * 0.5)}"/>`;
      body += `<g filter="url(#${uid}au)">`;
      for (let i = 0; i < 5; i++) {
        let d = "";
        const y0 = 8 + r() * 90;
        const pts: string[] = [];
        for (let x = -20; x <= W + 20; x += 20) pts.push(`${x} ${f(y0 + Math.sin(x * 0.03 + i * 2 + r()) * 14)}`);
        d = `M${pts.join(" L")} L${W + 20} ${f(y0 + 14 + r() * 10)} L-20 ${f(y0 + 14 + r() * 10)}Z`;
        body += `<path d="${d}" fill="url(#${uid}a${(i % 2) + 1})" opacity="${f(0.6 + r() * 0.4)}"/>`;
      }
      body += `</g>`;
      for (let i = 0; i < 40; i++) {
        const x = r() * W;
        body += `<path d="M${f(x)} ${f(r() * 30)} l0 ${f(30 + r() * 50)}" stroke="${i % 2 ? c1 : c2}" stroke-width=".8" opacity=".35"/>`;
      }
      break;
    }
    case "federn": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      defs += `<linearGradient id="${uid}fe" gradientUnits="userSpaceOnUse" x1="${span[0]}" x2="${span[1]}"><stop offset="0" stop-color="${c0}"/><stop offset=".5" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`;
      const s = 18;
      for (let row = -1; row < H / (s * 0.55) + 1; row++) {
        const y = row * s * 0.55;
        for (let col = W / s + 1; col > -2; col--) {
          const x = col * s + (row % 2 ? s / 2 : 0);
          body += `<path d="M${f(x)} ${f(y)} Q${f(x - s * 0.9)} ${f(y - s * 0.45)} ${f(x - s * 1.5)} ${f(y)} Q${f(x - s * 0.9)} ${f(y + s * 0.45)} ${f(x)} ${f(y)}Z" fill="url(#${uid}fe)" stroke="${shift(c0, -0.2)}" stroke-width=".7"/>`;
          body += `<path d="M${f(x)} ${f(y)} L${f(x - s * 1.4)} ${f(y)}" stroke="${c2}" stroke-width=".6" opacity=".8"/>`;
        }
      }
      break;
    }
    case "aquarell": {
      defs += `<filter id="${uid}aq" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves="2" seed="${seed % 97}"/><feDisplacementMap in="SourceGraphic" scale="14"/><feGaussianBlur stdDeviation="1.6"/></filter>`;
      body += `<rect width="${W}" height="${H}" fill="${c0}"/><g filter="url(#${uid}aq)">`;
      const cols = [c1, c2, c3];
      for (let i = 0; i < 12; i++) {
        body += `<path d="${blob(r, r() * W, r() * H, 14 + r() * 22)}" fill="${cols[i % 3]}" opacity="${f(0.35 + r() * 0.4)}" stroke="${shift(cols[i % 3], -0.15)}" stroke-width="1.4"/>`;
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
  /** ◆ Trumpf-Effekte bewegen sich (aus bei „weniger Bewegung“) */
  anim?: boolean;
}

/** Komplettes SVG eines Gegenstands */
export function itemSvg(skin: Skin, opt: ArtOptions): string {
  const uid = "k";
  const parts = SHAPES[skin.model];
  const r = rng(opt.seed * 31 + 7);
  const skinPaths = parts.filter((p) => p.p === "skin").map((p) => p.d);
  const [pdefs, pbody] = pattern(skin.pattern, skin.colors, opt.seed, uid, SPAN[MODELS[skin.model].kind]);
  const isKnife = MODELS[skin.model].kind === "messer" || MODELS[skin.model].kind === "schwert";
  const fx = TRUMP_FX[skin.id];
  const anim = !!opt.anim;
  const metal = fx?.metal ?? ["#c3cad3", PAINT.metal, "#3d434c"];
  const dark = fx?.dark ?? ["#4a4f58", "#15171b"];
  const grip = fx?.grip ?? [PAINT.grip, "#454a53"];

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
    `<linearGradient id="${uid}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${metal[0]}"/><stop offset=".45" stop-color="${metal[1]}"/><stop offset="1" stop-color="${metal[2]}"/></linearGradient>` +
    `<linearGradient id="${uid}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dark[0]}"/><stop offset="1" stop-color="${dark[1]}"/></linearGradient>` +
    `<pattern id="${uid}g" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="${grip[0]}"/><circle cx="2" cy="2" r=".8" fill="${grip[1]}"/></pattern>` +
    `<linearGradient id="${uid}holo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6ad5"/><stop offset=".25" stop-color="#ffe14d"/><stop offset=".5" stop-color="#5affd0"/><stop offset=".75" stop-color="#6ab0ff"/><stop offset="1" stop-color="#c06aff"/></linearGradient>` +
    `<filter id="${uid}sat"><feColorMatrix type="saturate" values="${sat}"/></filter>` +
    `<filter id="${uid}shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity=".55"/></filter>` +
    pdefs +
    (fx?.defs ?? "");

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

  // ◆ Trumpf hat eigene Effekte statt Regenbogen-Schimmer (der würde die Farben verfälschen)
  const shimmer = opt.shimmer && !fx
    ? `<rect width="${W}" height="${H}" fill="url(#${uid}holo)" opacity=".28" style="mix-blend-mode:color-dodge"/>`
    : "";
  // Klingen: polierte Schneide als heller Streifen
  const edge = isKnife ? `<rect y="${H * 0.62}" width="${W}" height="4" fill="#fff" opacity=".18"/>` : "";

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}"><defs>${defs}</defs>` +
    (fx ? fx.under(anim) : "") +
    `<g filter="url(#${uid}shadow)">` +
    under +
    `<g clip-path="url(#${uid}clip)"><g filter="url(#${uid}sat)">${pbody}</g>${fx ? fx.inClip(anim) : ""}${shimmer}${wear}${edge}<rect width="${W}" height="${H}" fill="url(#${uid}sh)"/></g>` +
    `<g fill="none" stroke="#0b0c0f" stroke-opacity=".75" stroke-width="1.4" stroke-linejoin="round">${outline}</g>` +
    over +
    `</g>` +
    (fx ? fx.over(anim) : "") +
    `</svg>`
  );
}

/** Themen-Deko einer Kiste (über dem Grundkörper) */
function decor(theme: CaseDef["decor"]): string {
  switch (theme) {
    case "frost":
      return (
        `<path d="M20 40 Q22 24 40 26 Q60 18 80 26 Q100 16 122 25 Q146 17 162 26 Q182 22 181 40 L181 36 Q170 32 150 34 L50 34 Q30 32 20 40Z" fill="#f4fbff"/>` +
        [30, 46, 58, 72, 120, 134, 148, 164].map((x, i) => `<path d="M${x - 4} 66 L${x + 4} 66 L${x} ${78 + (i % 3) * 7}Z" fill="#dff6ff" opacity=".95"/>`).join("") +
        `<g stroke="#fff" stroke-width="1.6" opacity=".9"><path d="M60 92 l0 18 M51 101 l18 0 M54 95 l12 12 M66 95 l-12 12"/><path d="M146 98 l0 12 M140 104 l12 0"/></g>`
      );
    case "tiefsee":
      return (
        [[40, 96, 5], [52, 84, 3], [150, 100, 6], [160, 86, 3.5], [144, 80, 2.5], [60, 112, 2.5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#9ffcff" stroke-width="1.5" opacity=".85"/>`).join("") +
        `<path d="M24 136 Q30 116 40 124 Q44 110 52 122 Q58 112 62 136Z" fill="#ff6a8a"/><path d="M140 136 Q146 120 154 128 Q160 116 168 130 L170 136Z" fill="#ffb86a"/>` +
        `<path d="M172 70 Q196 74 190 96 Q186 112 174 108 Q186 100 180 88 Q176 80 170 82Z" fill="#7a4dff" opacity=".9"/>`
      );
    case "pharao":
      return (
        `<rect x="44" y="92" width="112" height="16" fill="#1d3b8a" opacity=".9"/>` +
        `<g fill="none" stroke="#ffd36b" stroke-width="1.6" stroke-linecap="round">` +
        // Ankh, Pyramide, Sonnenscheibe, Auge, Welle, Ankh
        `<ellipse cx="54" cy="97" rx="3" ry="3.4"/><path d="M54 100.5 L54 106 M50 101.5 L58 101.5"/>` +
        `<path d="M66 106 L72.5 95 L79 106Z"/>` +
        `<circle cx="91" cy="100" r="4.2" fill="#ffd36b"/>` +
        `<path d="M101 100 Q107 94 113 100 Q107 105 101 100Z"/><circle cx="107" cy="100" r="1.4" fill="#ffd36b"/>` +
        `<path d="M120 102 l3 -3 l3 3 l3 -3 l3 3"/>` +
        `<ellipse cx="144" cy="97" rx="3" ry="3.4"/><path d="M144 100.5 L144 106 M140 101.5 L148 101.5"/>` +
        `</g>` +
        `<path d="M10 140 Q60 120 110 134 Q150 126 192 140Z" fill="#e8c27a"/>`
      );
    case "sakura":
      return (
        `<path d="M14 30 Q50 12 90 22 Q120 10 150 18" stroke="#3a1a1a" stroke-width="4" fill="none" stroke-linecap="round"/>` +
        [[40, 18], [70, 20], [104, 14], [132, 16], [154, 98], [56, 104], [168, 120], [36, 120]].map(([x, y], i) =>
          `<g transform="translate(${x} ${y}) rotate(${i * 23})" fill="#ffb7d5">${[0, 72, 144, 216, 288].map((a) => `<ellipse cy="-4" rx="2.8" ry="4.2" transform="rotate(${a})"/>`).join("")}<circle r="1.6" fill="#fff3a0"/></g>`).join("")
      );
    case "arcade":
      return (
        `<g fill="#39ff88">${Array.from({ length: 19 }, (_, i) => `<rect x="${22 + i * 8}" y="${i % 2 ? 127 : 129}" width="6" height="4"/>`).join("")}</g>` +
        `<g fill="#ff3ea5"><rect x="50" y="94" width="6" height="6"/><rect x="56" y="88" width="6" height="6"/><rect x="62" y="94" width="6" height="6"/><rect x="56" y="100" width="6" height="6"/></g>` +
        `<text x="150" y="108" fill="#ffe14d" font-size="11" font-family="monospace" font-weight="900" text-anchor="middle">1UP</text>`
      );
    case "gewitter":
      return (
        `<path d="M70 70 L92 92 L82 96 L108 128 L76 102 L86 98 L62 74Z" fill="#fff7a0" stroke="#ffe14d" stroke-width="1.5"/>` +
        `<g stroke="#9ad0ff" stroke-width="1.5" opacity=".7">${[30, 46, 126, 140, 160].map((x) => `<path d="M${x} 6 l-4 14"/>`).join("")}</g>` +
        `<path d="M20 22 Q30 6 50 12 Q62 0 80 10 Q96 2 104 16 Q90 26 60 22 Q36 28 20 22Z" fill="#46506a"/>`
      );
  }
  return "";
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
    // Pharao: das Hieroglyphen-Band ersetzt das Emblem
    (c.decor === "pharao" ? "" : `<text x="100" y="108" font-size="26" text-anchor="middle">${c.emblem}</text>`) +
    decor(c.decor) +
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

/** Bewegung erlaubt? (Trumpf-Effekte) */
const motionOk = (): boolean => {
  const mm = (globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
  return typeof mm !== "function" || !mm("(prefers-reduced-motion: reduce)").matches;
};

export function itemUrl(skin: Skin, opt: ArtOptions): string {
  const anim = opt.anim ?? motionOk();
  return cachedUrl(`${skin.id}|${opt.seed}|${opt.wear}|${opt.shimmer ? 1 : 0}|${anim ? 1 : 0}`, () => itemSvg(skin, { ...opt, anim }));
}

/** Vorschau eines Skins (fester Seed, kaum Abnutzung) – für Walze und Kisten-Inhalt */
export function previewUrl(skin: Skin): string {
  return itemUrl(skin, { seed: 500, wear: 0.03 });
}

export function caseUrl(id: string): string {
  const c = caseById(id);
  return c ? cachedUrl(`case|${id}`, () => caseSvg(c)) : "";
}
