/**
 * „Letzte Karte“ – reine Regel-Helfer, von Server UND Client genutzt.
 * Kein DOM, keine Cloudflare-APIs, kein Zufall, keine Zeit.
 */

export const COLORS = ["orange", "gruen", "blau", "lila"] as const;
export type Color = (typeof COLORS)[number];

export const COLOR_NAMES: Record<Color, string> = {
  orange: "Orange",
  gruen: "Grün",
  blau: "Blau",
  lila: "Lila",
};

/** Kartenarten. Zahlen "0"…"9", Aktionen und Farbwahl-Karten (`wild`). */
export type Kind =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "skip" // Aussetzen
  | "rev" // Richtungswechsel
  | "plus2" // Zwei ziehen
  | "wild" // Farbwahl
  | "plus4" // Farbwahl + Vier ziehen
  // ---- Zusatzkarten (optional)
  | "swap" // Handtausch (farbig)
  | "bomb" // Farbbombe (farbig)
  | "all1" // Alle +1 (farbig)
  | "storm"; // Wirbelsturm (Farbwahl)

export interface Card {
  /** eindeutig innerhalb einer Partie */
  id: number;
  /** Farbe oder "wild" (schwarze Farbwahl-Karten) */
  c: Color | "wild";
  k: Kind;
}

export const WILD_KINDS: Kind[] = ["wild", "plus4", "storm"];
export const isWild = (k: Kind) => WILD_KINDS.includes(k);
export const isNumber = (k: Kind) => /^[0-9]$/.test(k);

/** Zusatzkarten, die der Host vor dem Start zuschalten kann */
export const EXTRAS = ["swap", "bomb", "all1", "storm"] as const;
export type Extra = (typeof EXTRAS)[number];

export const EXTRA_INFO: Record<Extra, { name: string; icon: string; text: string }> = {
  swap: { name: "Handtausch", icon: "🔁", text: "Tausche deine Hand mit einem Mitspieler deiner Wahl." },
  bomb: { name: "Farbbombe", icon: "💥", text: "Wirf alle Karten dieser Farbe aus deiner Hand gleich mit ab." },
  all1: { name: "Alle +1", icon: "🎁", text: "Alle anderen ziehen eine Karte." },
  storm: {
    name: "Wirbelsturm",
    icon: "🌪️",
    text: "Farbwahl – und alle Handkarten werden eingesammelt, gemischt und neu verteilt.",
  },
};

export const TIMERS = [0, 30, 60] as const;
export type Timer = (typeof TIMERS)[number];

export interface Options {
  /** +2/+4 dürfen weitergegeben (gestapelt) werden */
  stack: boolean;
  /** Bedenkzeit pro Zug in Sekunden (0 = aus) */
  timer: Timer;
  /** zugeschaltete Zusatzkarten */
  extras: Extra[];
}

export const DEFAULT_OPTIONS: Options = { stack: true, timer: 60, extras: [] };

export const HAND_SIZE = 7;
/** Wie viele Karten es kostet, wenn man beim „Letzte Karte!“-Vergessen erwischt wird */
export const CAUGHT_PENALTY = 2;

/** Kartenstapel (ungemischt) für die gewählten Optionen. */
export function buildDeck(extras: readonly Extra[]): Card[] {
  const deck: Card[] = [];
  let id = 0;
  const add = (c: Card["c"], k: Kind, n = 1) => {
    for (let i = 0; i < n; i++) deck.push({ id: id++, c, k });
  };
  for (const c of COLORS) {
    add(c, "0");
    for (let n = 1; n <= 9; n++) add(c, String(n) as Kind, 2);
    add(c, "skip", 2);
    add(c, "rev", 2);
    add(c, "plus2", 2);
    if (extras.includes("swap")) add(c, "swap");
    if (extras.includes("bomb")) add(c, "bomb");
    if (extras.includes("all1")) add(c, "all1");
  }
  add("wild", "wild", 4);
  add("wild", "plus4", 4);
  if (extras.includes("storm")) add("wild", "storm", 2);
  return deck;
}

/** Wie viele Karten eine Strafkarte verteilt (0 = keine Strafkarte). */
export function penaltyOf(k: Kind): number {
  return k === "plus2" ? 2 : k === "plus4" ? 4 : 0;
}

/**
 * Darf `card` auf `top` (aktuelle Farbe `color`) gelegt werden?
 * `pending` = offene Strafkarten (nur > 0, wenn Stapeln an ist).
 */
export function canPlay(card: Card, top: Card, color: Color, pending: number): boolean {
  if (pending > 0) {
    // Nur weitergeben: +2 auf +2, +4 auf +2 oder +4
    if (card.k === "plus4") return true;
    return card.k === "plus2" && top.k === "plus2";
  }
  if (card.c === "wild") return true;
  return card.c === color || card.k === top.k;
}

/** Kurzname für Anzeigen und Meldungen */
export function cardLabel(card: Card): string {
  const names: Partial<Record<Kind, string>> = {
    skip: "Aussetzen",
    rev: "Richtungswechsel",
    plus2: "+2",
    wild: "Farbwahl",
    plus4: "Farbwahl +4",
    swap: "Handtausch",
    bomb: "Farbbombe",
    all1: "Alle +1",
    storm: "Wirbelsturm",
  };
  const name = names[card.k] ?? card.k;
  return card.c === "wild" ? name : `${COLOR_NAMES[card.c]} ${name}`;
}

/** Sortierung der Hand: nach Farbe, dann Art */
const KIND_ORDER: Kind[] = [
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "skip", "rev", "plus2", "swap", "bomb", "all1", "wild", "plus4", "storm",
];
export function sortHand(hand: Card[]): Card[] {
  const ci = (c: Card["c"]) => (c === "wild" ? 99 : COLORS.indexOf(c));
  return [...hand].sort((a, b) => ci(a.c) - ci(b.c) || KIND_ORDER.indexOf(a.k) - KIND_ORDER.indexOf(b.k) || a.id - b.id);
}
