/**
 * Kuizzler – reine Regeln, die Server UND UI nutzen.
 * Kein DOM, keine Cloudflare-APIs, kein Zufall, keine Zeit, nichts Geheimes
 * (der Fragenkatalog mit Lösungen liegt NUR in ./questions und wird nur vom Server importiert).
 */

// ------------------------------------------------------------------ Kategorien

export const CATEGORIES = [
  { id: "geo", label: "Geografie", icon: "🌍" },
  { id: "hist", label: "Geschichte", icon: "📜" },
  { id: "sci", label: "Wissenschaft & Technik", icon: "🔬" },
  { id: "nature", label: "Natur & Tiere", icon: "🌿" },
  { id: "culture", label: "Film, Musik & Kunst", icon: "🎬" },
  { id: "sport", label: "Sport & Spiele", icon: "⚽" },
  { id: "food", label: "Essen & Trinken", icon: "🍕" },
  { id: "space", label: "Weltall", icon: "🚀" },
  { id: "body", label: "Körper & Gesundheit", icon: "🫀" },
  { id: "lit", label: "Sprache & Literatur", icon: "📚" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const CATEGORY_IDS: readonly string[] = CATEGORIES.map((c) => c.id);
export const categoryLabel = (id: string): string => CATEGORIES.find((c) => c.id === id)?.label ?? "Allgemein";

// ------------------------------------------------------------------ Fragen

/** Eintrag im Katalog (Server): MC mit richtiger + 3 falschen Antworten oder Schätzfrage */
export interface RawQuestion {
  id: string;
  cat: CategoryId;
  type: "mc" | "est";
  text: string;
  fact?: string;
  // Multiple Choice
  correct?: string;
  wrong?: string[];
  // Schätzfrage
  answer?: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Ab dieser Abweichung gibt es 0 Punkte (linear dazwischen) */
  tolerance?: number;
  /** Jahreszahl → ohne Tausenderpunkt anzeigen */
  isYear?: boolean;
}

/** Frage, wie sie während des Spiels an EIN Handy geht – ohne Lösung */
export interface PublicQuestion {
  id: string;
  category: string;
  type: "mc" | "est";
  text: string;
  /** MC: gemischte Antworten */
  options?: string[];
  /** Schätzfrage: Regler */
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  isYear?: boolean;
}

/** Frage mit Auflösung (erst in der Auswertung sichtbar) */
export interface SolvedQuestion extends PublicQuestion {
  /** MC: Index der richtigen Antwort in `options` */
  correctIndex?: number;
  /** Schätzfrage: richtige Zahl */
  answer?: number;
  tolerance?: number;
  fact?: string;
}

export interface Answer {
  /** MC: Index der Antwort · Schätzfrage: Zahl · null = keine Antwort */
  value: number | null;
  timedOut: boolean;
  points: number;
  /** „Treffer“: MC richtig bzw. Schätzung ≥ HIT_THRESHOLD Punkte */
  hit: boolean;
}

// ------------------------------------------------------------------ Ablauf

export const QUESTIONS_PER_GAME = 10;
/** Sekunden pro Frage; 0 = entspannt (kein Countdown) */
export const TIME_OPTIONS = [0, 10, 15, 20, 30, 60] as const;
export const DEFAULT_SECONDS = 20;
/** Spieler pro Handy (der Handy-Besitzer + Mitspieler zum Weiterreichen) */
export const MAX_PER_DEVICE = 8;
/** Höchstzahl Teilnehmer insgesamt (Balken passen noch nebeneinander) */
export const MAX_CONTESTANTS = 12;
export const MAX_NAME_LENGTH = 16;
/** Pause nach dem Einloggen einer Antwort, bevor die nächste Frage startet */
export const NEXT_QUESTION_DELAY_MS = 900;
/** Kulanz für Antworten kurz nach Ablauf der Zeit (Netzlaufzeit) */
export const LATE_GRACE_MS = 1500;

// ------------------------------------------------------------------ Punkte

export const MAX_POINTS = 100;
export const HIT_THRESHOLD = 70;

/** MC: richtig = 100. Schätzung: exakt = 100, ab `tolerance` Abweichung = 0, linear dazwischen. */
export function scoreAnswer(q: SolvedQuestion, value: number | null): { points: number; hit: boolean } {
  if (value === null || !Number.isFinite(value)) return { points: 0, hit: false };
  if (q.type === "mc") {
    const hit = value === q.correctIndex;
    return { points: hit ? MAX_POINTS : 0, hit };
  }
  const diff = Math.abs(value - (q.answer ?? 0));
  if (diff <= (q.step ?? 1) / 2) return { points: MAX_POINTS, hit: true };
  const points = Math.max(0, Math.round(MAX_POINTS * (1 - diff / (q.tolerance ?? 1))));
  return { points, hit: points >= HIT_THRESHOLD };
}

/** Schätzwert auf den Regler einrasten */
export function snapEstimate(q: PublicQuestion, value: number): number {
  const step = q.step ?? 1;
  const min = q.min ?? 0;
  const max = q.max ?? 0;
  const snapped = Math.round((value - min) / step) * step + min;
  // Fließkomma-Reste (0,1 + 0,2 …) abschneiden
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))));
}

export const sumPoints = (answers: Answer[] | undefined): number => (answers ?? []).reduce((s, a) => s + a.points, 0);
