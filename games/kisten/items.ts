/**
 * „Kistenrausch“ – Katalog: Seltenheiten, Waffenmodelle, Skins, Kisten, Zustände, Werte.
 *
 * Rein (kein DOM, kein Zufall, keine Zeit) → Server UND Browser nutzen diese Datei.
 * Nichts davon ist geheim: Inhalt und Chancen jeder Kiste darf jeder sehen.
 *
 * Alle Namen sind frei erfunden. Skin-Farben sind Bildinhalt (wie Malfarben) – deshalb feste Hex-Werte.
 */

// ------------------------------------------------------------------ Seltenheit

export interface Rarity {
  name: string;
  /** Wahrscheinlichkeit pro Kiste */
  chance: number;
  /** Wert-Faktor relativ zum Kistenpreis */
  factor: number;
  /** CSS-Farbe (nur Design-Variablen) */
  css: string;
}

/** 0 = Standard … 4 = Mythisch (★ Messer/Handschuhe) */
export const RARITIES: Rarity[] = [
  { name: "Standard", chance: 0.7992, factor: 0.25, css: "var(--fun-5)" },
  { name: "Selten", chance: 0.1598, factor: 1, css: "var(--fun-6)" },
  { name: "Episch", chance: 0.032, factor: 3.5, css: "color-mix(in srgb, var(--fun-1) 55%, var(--fun-6))" },
  { name: "Legendär", chance: 0.0064, factor: 12, css: "var(--fun-1)" },
  { name: "★ Mythisch", chance: 0.0026, factor: 40, css: "var(--fun-3)" },
];

/** Ab dieser Seltenheit gilt ein Drop als „krass“ (Banner für alle, Konfetti). */
export const SAVE_MIN_RARITY = 3;
/** Höchstzahl Items im Inventar (Konto) – Tageskisten werden darüber abgelehnt, Duell-Gewinne verkauft */
export const INVENTORY_MAX = 500;
/** Schnellverkauf: Anteil vom Wert, der als Münzen gutgeschrieben wird */
export const SELL_RATE = 0.9;

// ------------------------------------------------------------------ Modelle

export type ModelKind = "pistole" | "revolver" | "mp" | "gewehr" | "sniper" | "schrot" | "messer" | "handschuhe";

export interface Model {
  name: string;
  kind: ModelKind;
}

export const MODELS = {
  kobra: { name: "Kobra-9", kind: "pistole" },
  bulle: { name: "Bulldog .44", kind: "revolver" },
  wespe: { name: "Wespe MP", kind: "mp" },
  falke: { name: "Falke AR", kind: "gewehr" },
  adler: { name: "Adler LR", kind: "sniper" },
  keiler: { name: "Keiler 12", kind: "schrot" },
  klapp: { name: "Klappmesser", kind: "messer" },
  sichel: { name: "Sichelmesser", kind: "messer" },
  kampf: { name: "Kampfmesser", kind: "messer" },
  falt: { name: "Faltmesser", kind: "messer" },
  handschuh: { name: "Sporthandschuhe", kind: "handschuhe" },
} satisfies Record<string, Model>;

export type ModelId = keyof typeof MODELS;
const GOLD_MODELS: ModelId[] = ["klapp", "sichel", "kampf", "falt", "handschuh"];

// ------------------------------------------------------------------ Muster

export type Pattern =
  | "lack"
  | "verlauf"
  | "tarn"
  | "tiger"
  | "digital"
  | "carbon"
  | "spritzer"
  | "marmor"
  | "galaxie"
  | "flammen"
  | "welle"
  | "schaltkreis"
  | "kristall"
  | "schuppen"
  | "neon";

export interface Skin {
  /** eindeutig, z. B. "neon.falke.synthwelle" */
  id: string;
  model: ModelId;
  /** Name des Skins (ohne Modell) */
  name: string;
  pattern: Pattern;
  colors: string[];
  rarity: number;
  case: CaseId;
}

// ------------------------------------------------------------------ Kisten

export type CaseId = "werkstatt" | "dschungel" | "neon" | "galaxie" | "drache";

export interface CaseDef {
  id: CaseId;
  name: string;
  /** Preis in Cent (Anzeige: Münzen mit zwei Nachkommastellen) */
  price: number;
  /** Farben der Kiste (Bildinhalt): Korpus, Akzent, Leuchten */
  colors: [string, string, string];
  emblem: string;
}

export const CASES: CaseDef[] = [
  { id: "werkstatt", name: "Werkstatt-Kiste", price: 100, colors: ["#5b636e", "#ff8a2b", "#ffd27a"], emblem: "🔧" },
  { id: "dschungel", name: "Dschungel-Kiste", price: 250, colors: ["#2f5a2a", "#9cc46b", "#e8ff9a"], emblem: "🌴" },
  { id: "neon", name: "Neon-Kiste", price: 250, colors: ["#241a4a", "#ff3ea5", "#00e5ff"], emblem: "🌃" },
  { id: "galaxie", name: "Galaxie-Kiste", price: 500, colors: ["#141a4a", "#7a2cff", "#8aa4ff"], emblem: "🌌" },
  { id: "drache", name: "Drachen-Kiste", price: 1000, colors: ["#5a1010", "#ffb000", "#ffe066"], emblem: "🐉" },
];

export const CASE_IDS = CASES.map((c) => c.id);
export const caseById = (id: string): CaseDef | undefined => CASES.find((c) => c.id === id);

type Row = [ModelId, string, Pattern, string[]];

/** [Standard, Selten, Episch, Legendär] je Kiste + drei Mythisch-Oberflächen für alle Messer/Handschuhe */
const CONTENT: Record<CaseId, { tiers: Row[][]; gold: [string, Pattern, string[]][] }> = {
  werkstatt: {
    tiers: [
      [
        ["kobra", "Grundierung", "lack", ["#7d8590", "#5b626b"]],
        ["keiler", "Sandstrahl", "tarn", ["#c2b280", "#a8966a", "#8d7b55", "#d8c99a"]],
        ["wespe", "Betonwald", "digital", ["#8a8f94", "#6e7378", "#a3a8ad", "#5a5f64"]],
        ["falke", "Ölzeug", "carbon", ["#3e4a3d", "#2b3329", "#56634f"]],
        ["adler", "Rostspur", "marmor", ["#8b4a2b", "#b5673a", "#5a2e1a"]],
      ],
      [
        ["bulle", "Kupferdraht", "schaltkreis", ["#2d2a26", "#d4874a", "#f0b27a"]],
        ["wespe", "Warnweste", "tiger", ["#ffb020", "#222222"]],
        ["kobra", "Blaupause", "welle", ["#1d4e89", "#3f7cc4", "#cfe3ff"]],
        ["keiler", "Schweißnaht", "spritzer", ["#333a40", "#ff8a2b", "#ffd27a"]],
      ],
      [
        ["falke", "Funkenflug", "flammen", ["#1b1b1f", "#ff6a1a", "#ffd23f"]],
        ["adler", "Chromkern", "verlauf", ["#e8edf2", "#8796a8", "#3c4654"]],
        ["bulle", "Hydraulik", "carbon", ["#20242a", "#3a414b", "#ff9f1c"]],
      ],
      [
        ["falke", "Goldschmied", "kristall", ["#7a5a12", "#e0b23c", "#fff0a8"]],
        ["wespe", "Hochofen", "verlauf", ["#ff3d00", "#ffb300", "#2a0a00"]],
      ],
    ],
    gold: [
      ["Schmiedeglut", "verlauf", ["#ff5a00", "#ffcc33", "#3a1a00"]],
      ["Damast", "marmor", ["#4a4f57", "#a7b0bc", "#20242a"]],
      ["Blankstahl", "lack", ["#c8d0da", "#8a96a6"]],
    ],
  },
  dschungel: {
    tiers: [
      [
        ["kobra", "Moosbett", "tarn", ["#4b5d3a", "#6b7f4a", "#2f3b25", "#8a9a5b"]],
        ["falke", "Lianen", "welle", ["#2e4a2a", "#4f7a3a", "#9cc46b"]],
        ["keiler", "Sumpf", "marmor", ["#3b4a32", "#5c6b45", "#2a3322"]],
        ["wespe", "Farn", "tarn", ["#5c7a3a", "#2e4a1f", "#9cbf5a", "#3f5a2a"]],
        ["adler", "Borke", "schuppen", ["#5a3d24", "#7a5533", "#3a2715"]],
      ],
      [
        ["bulle", "Laubfrosch", "spritzer", ["#3bbf4a", "#1e7a2a", "#ffd23f"]],
        ["kobra", "Ozelot", "tiger", ["#d9a440", "#2a1a0a"]],
        ["falke", "Dschungelfieber", "digital", ["#2f6b2f", "#4f9a3a", "#a3d35a", "#1f3f1f"]],
        ["adler", "Pfeilgift", "verlauf", ["#1fd17a", "#1a6bff", "#0a0f2a"]],
      ],
      [
        ["keiler", "Tukan", "kristall", ["#ff8a00", "#ffd000", "#101010"]],
        ["wespe", "Königstiger", "tiger", ["#ff7a1a", "#111111"]],
        ["kobra", "Smaragdader", "marmor", ["#0b3d2a", "#1fae6a", "#c9ffe3"]],
      ],
      [
        ["falke", "Jaguarkönig", "schuppen", ["#ffb000", "#5a2a00", "#1a0a00"]],
        ["adler", "Regenwaldgeist", "galaxie", ["#04150c", "#1fd17a", "#9cff57"]],
      ],
    ],
    gold: [
      ["Tigerauge", "tiger", ["#ffb000", "#1a0f00"]],
      ["Smaragd", "kristall", ["#003d24", "#00a86b", "#7dffc4"]],
      ["Waldläufer", "tarn", ["#3a5a2a", "#6b8a3a", "#1f2f15", "#a8b86a"]],
    ],
  },
  neon: {
    tiers: [
      [
        ["wespe", "Leuchtstreifen", "welle", ["#1b1f3a", "#2d3570", "#4dabf7"]],
        ["kobra", "Nachtbus", "digital", ["#202436", "#2f3550", "#5a6290", "#151826"]],
        ["keiler", "Asphalt", "carbon", ["#1a1c22", "#2a2d36", "#4d5260"]],
        ["adler", "Regennacht", "marmor", ["#151a2e", "#2a3560", "#6a7bd0"]],
        ["bulle", "Hinterhof", "tarn", ["#2a2a3a", "#3d3d55", "#1a1a26", "#50506a"]],
      ],
      [
        ["falke", "Synthwelle", "verlauf", ["#ff3ea5", "#7a3cff", "#1a0b3a"]],
        ["kobra", "Datenstrom", "schaltkreis", ["#0b1026", "#00e5ff", "#7af7ff"]],
        ["wespe", "Glitch", "digital", ["#ff2e88", "#00e5ff", "#120a24", "#ffffff"]],
        ["keiler", "Leuchtfarbe", "spritzer", ["#14142a", "#39ff88", "#ff3ea5"]],
      ],
      [
        ["adler", "Hologramm", "neon", ["#05060f", "#00e5ff", "#ff3ea5"]],
        ["bulle", "Laserlicht", "neon", ["#0a0512", "#b14dff", "#39ff88"]],
        ["falke", "Cyberkatze", "tiger", ["#ff3ea5", "#0b0b1a"]],
      ],
      [
        ["wespe", "Überladung", "schaltkreis", ["#06000f", "#ff2bd6", "#ffe14d"]],
        ["falke", "Neonkönig", "neon", ["#000000", "#ffe14d", "#00e5ff"]],
      ],
    ],
    gold: [
      ["Prisma", "verlauf", ["#ff3ea5", "#ffe14d", "#00e5ff"]],
      ["Lichtspur", "neon", ["#05060f", "#00e5ff", "#ff3ea5"]],
      ["Matrix", "schaltkreis", ["#000a05", "#39ff88", "#b8ffd0"]],
    ],
  },
  galaxie: {
    tiers: [
      [
        ["kobra", "Mondstaub", "marmor", ["#6b6f7a", "#9aa0ad", "#3e424b"]],
        ["keiler", "Krater", "tarn", ["#5a5d66", "#7a7e88", "#3c3f46", "#8e929c"]],
        ["wespe", "Orbit", "welle", ["#151935", "#2a3170", "#8a93ff"]],
        ["falke", "Asteroid", "kristall", ["#3a3d45", "#5d616b", "#8b909b"]],
        ["adler", "Sternenstaub", "galaxie", ["#0b0f2a", "#3a4aa8", "#8aa4ff"]],
      ],
      [
        ["bulle", "Polarlicht", "verlauf", ["#1fe0a0", "#3a7bff", "#7a2cff"]],
        ["kobra", "Komet", "galaxie", ["#0a0a1a", "#4dabf7", "#ffffff"]],
        ["wespe", "Roter Planet", "spritzer", ["#a8401a", "#e07a3a", "#3a1206"]],
        ["falke", "Saturnring", "welle", ["#d9b26a", "#8a6a3a", "#f4e1b0"]],
      ],
      [
        ["adler", "Supernova", "galaxie", ["#12001f", "#ff5a2a", "#ffd23f"]],
        ["keiler", "Ereignishorizont", "verlauf", ["#000000", "#3a0ca3", "#f72585"]],
        ["bulle", "Meteorschauer", "flammen", ["#0b0b23", "#4dabf7", "#e0f4ff"]],
      ],
      [
        ["falke", "Andromeda", "galaxie", ["#05001a", "#b14dff", "#ff6ad5"]],
        ["kobra", "Kosmischer Ozean", "marmor", ["#04102e", "#1a7bff", "#8ff0ff"]],
      ],
    ],
    gold: [
      ["Kosmos", "galaxie", ["#05001a", "#7a2cff", "#ff6ad5"]],
      ["Saphir", "marmor", ["#001a5a", "#1a6bff", "#b8d8ff"]],
      ["Nebelschleier", "verlauf", ["#7a2cff", "#ff6ad5", "#ffd0a0"]],
    ],
  },
  drache: {
    tiers: [
      [
        ["kobra", "Asche", "marmor", ["#3a3735", "#5a5552", "#222020"]],
        ["keiler", "Höhlenstein", "tarn", ["#4a4440", "#6a625c", "#2e2a27", "#7d746d"]],
        ["wespe", "Lavagestein", "spritzer", ["#2a2522", "#5a2a1a", "#ff6a1a"]],
        ["falke", "Rauchzeichen", "welle", ["#2b2b30", "#4a4a52", "#8a8a95"]],
        ["adler", "Bronzeschild", "lack", ["#8a5a2a", "#c08040"]],
      ],
      [
        ["bulle", "Drachenschuppe", "schuppen", ["#1a5a3a", "#2fa86a", "#0a2a1a"]],
        ["kobra", "Glutherz", "flammen", ["#1a0a05", "#ff3d00", "#ffb300"]],
        ["wespe", "Jadeklaue", "kristall", ["#0a4a3a", "#1fae8a", "#9fffe0"]],
        ["adler", "Rubinader", "marmor", ["#3a0010", "#d0103a", "#ff9aaa"]],
      ],
      [
        ["falke", "Feueratem", "flammen", ["#120400", "#ff2a00", "#ffe14d"]],
        ["keiler", "Goldhort", "schuppen", ["#ffcc33", "#a8740a", "#4a2f00"]],
        ["bulle", "Sturmschwinge", "verlauf", ["#5a00ff", "#00d0ff", "#ffffff"]],
      ],
      [
        ["adler", "Drachenkönig", "schuppen", ["#ff3d00", "#7a0000", "#ffd23f"]],
        ["falke", "Kaiserdrache", "kristall", ["#b00020", "#ffcc33", "#fff4c0"]],
      ],
    ],
    gold: [
      ["Rubin", "kristall", ["#5a0010", "#ff1a4a", "#ffb0c0"]],
      ["Drachenblut", "flammen", ["#1a0000", "#c00010", "#ff8a00"]],
      ["Goldschuppe", "schuppen", ["#ffe066", "#c08a00", "#5a3a00"]],
    ],
  },
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-");

export const SKINS: Skin[] = [];
for (const c of CASES) {
  const content = CONTENT[c.id];
  content.tiers.forEach((rows, rarity) => {
    for (const [model, name, pattern, colors] of rows) {
      SKINS.push({ id: `${c.id}.${model}.${slug(name)}`, model, name, pattern, colors, rarity, case: c.id });
    }
  });
  for (const [name, pattern, colors] of content.gold) {
    for (const model of GOLD_MODELS) {
      SKINS.push({ id: `${c.id}.${model}.${slug(name)}`, model, name, pattern, colors, rarity: 4, case: c.id });
    }
  }
}

const skinMap = new Map(SKINS.map((s) => [s.id, s]));
export const skinById = (id: string): Skin | undefined => skinMap.get(id);

/** Inhalt einer Kiste nach Seltenheit (Index 0–4) */
export function caseContents(id: CaseId): Skin[][] {
  const tiers: Skin[][] = [[], [], [], [], []];
  for (const s of SKINS) if (s.case === id) tiers[s.rarity].push(s);
  return tiers;
}

export const fullName = (s: Skin): string =>
  `${s.rarity === 4 ? "★ " : ""}${MODELS[s.model].name} | ${s.name}`;

// ------------------------------------------------------------------ Zustand (Abnutzung)

export interface Condition {
  name: string;
  short: string;
  /** Obergrenze des Abnutzungswerts (exklusiv; letzte = 1) */
  max: number;
  /** Wie oft dieser Zustand gezogen wird */
  weight: number;
  mult: number;
}

export const CONDITIONS: Condition[] = [
  { name: "Fabrikneu", short: "FN", max: 0.07, weight: 0.12, mult: 1.6 },
  { name: "Kaum benutzt", short: "KB", max: 0.15, weight: 0.22, mult: 1.25 },
  { name: "Gebraucht", short: "GB", max: 0.38, weight: 0.38, mult: 1 },
  { name: "Abgenutzt", short: "AB", max: 0.45, weight: 0.12, mult: 0.85 },
  { name: "Ramponiert", short: "RP", max: 1, weight: 0.16, mult: 0.7 },
];

export function conditionOf(wear: number): Condition {
  return CONDITIONS.find((c) => wear < c.max) ?? CONDITIONS[CONDITIONS.length - 1];
}

export const SHIMMER_CHANCE = 0.1;
export const SHIMMER_MULT = 1.8;

// ------------------------------------------------------------------ Drop + Wert

export interface Drop {
  /** laufende Nummer in der Partie */
  id: number;
  skin: string;
  /** Abnutzung 0–1 (3 Nachkommastellen) */
  wear: number;
  /** Muster-Nummer 1–1000 (verschiebt das Muster) */
  seed: number;
  /** ✦ Schimmer-Variante */
  shimmer: boolean;
  /** Wert in Cent */
  value: number;
  case: CaseId;
  /** Serverzeit, zu der die Walze losläuft */
  at: number;
}

/** Fester Pseudo-Zufall aus einem Text (FNV-1a) – z. B. Wertschwankung pro Skin */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function dropValue(skin: Skin, wear: number, shimmer: boolean): number {
  const price = caseById(skin.case)?.price ?? 100;
  const spread = 0.7 + (hashString(skin.id) % 1000) / 1000 * 0.7; // 0,7 … 1,4
  const v = price * RARITIES[skin.rarity].factor * spread * conditionOf(wear).mult * (shimmer ? SHIMMER_MULT : 1);
  return Math.max(1, Math.round(v));
}

/** Kiste öffnen: würfelt Seltenheit, Skin, Abnutzung, Muster, Schimmer. `rnd` liefert [0,1). */
export function rollDrop(caseId: CaseId, rnd: () => number, id: number, at: number): Drop {
  let r = rnd();
  let rarity = 0;
  for (let i = RARITIES.length - 1; i >= 0; i--) {
    if (r < RARITIES[i].chance) {
      rarity = i;
      break;
    }
    r -= RARITIES[i].chance;
  }
  return rollOfRarity(caseId, rarity, rnd, id, at);
}

/** Ein Item fester Seltenheit aus einer Kiste (z. B. Glücksrad-Gewinn) */
export function rollOfRarity(caseId: CaseId, rarity: number, rnd: () => number, id: number, at: number): Drop {
  const pool = caseContents(caseId)[rarity];
  const skin = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];

  let w = rnd();
  let cond = 0;
  for (let i = 0; i < CONDITIONS.length; i++) {
    if (w < CONDITIONS[i].weight || i === CONDITIONS.length - 1) {
      cond = i;
      break;
    }
    w -= CONDITIONS[i].weight;
  }
  const lo = cond === 0 ? 0 : CONDITIONS[cond - 1].max;
  const hi = CONDITIONS[cond].max;
  const wear = Math.min(hi - 0.001, Math.round((lo + rnd() * (hi - lo)) * 1000) / 1000);
  const seed = 1 + Math.floor(rnd() * 1000);
  const shimmer = rnd() < SHIMMER_CHANCE;
  return { id, skin: skin.id, wear, seed, shimmer, value: dropValue(skin, wear, shimmer), case: caseId, at };
}

/** Cent → „12,34“ */
export function money(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const euros = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "−" : ""}${euros},${String(abs % 100).padStart(2, "0")}`;
}

/** Fürs Inventar: was im Konto gespeichert wird (Drop ohne laufende Nummer) */
export type SavedDrop = Omit<Drop, "id">;

export function isSavedDrop(x: unknown): x is SavedDrop {
  const d = x as SavedDrop;
  return (
    !!d &&
    typeof d === "object" &&
    typeof d.skin === "string" &&
    !!skinById(d.skin) &&
    typeof d.wear === "number" &&
    typeof d.seed === "number" &&
    typeof d.value === "number"
  );
}

/** Wert neu aus dem Katalog berechnen (nie dem gespeicherten `value` blind trauen) */
export function savedValue(d: SavedDrop): number {
  const skin = skinById(d.skin);
  return skin ? dropValue(skin, d.wear, d.shimmer) : 0;
}

/** Schnellverkauf-Erlös in Cent */
export const sellValue = (d: SavedDrop): number => Math.max(1, Math.round(savedValue(d) * SELL_RATE));
