/**
 * „Unter aller Sau“ – reine Regel-Helfer, genutzt von Server UND UI.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */
import { BLANK, blanksOf, cardError, cleanCardText, isMemeRef } from "../../shared/kiste";

export type Mode = "vote" | "judge";
export type PackId = "basis" | "versaut" | "schwarz" | "ekelig" | "deutsch" | "insider";

export const PACKS: Record<PackId, { name: string; icon: string; desc: string }> = {
  basis: { name: "Basis", icon: "🐷", desc: "Derber Alltag, peinliche Momente" },
  versaut: { name: "Versaut", icon: "🍆", desc: "Sex, Dates und Schweinkram" },
  schwarz: { name: "Schwarzer Humor", icon: "⚰️", desc: "Tod, Unglück, Krankheit" },
  ekelig: { name: "Ekelig", icon: "🤢", desc: "Klo, Körper, Gerüche" },
  deutsch: { name: "Typisch Deutsch", icon: "🥨", desc: "Behörden, Bahn, Spießer" },
  insider: { name: "Insider", icon: "🎯", desc: "Karten mit euren Namen" },
};
export const PACK_IDS = Object.keys(PACKS) as PackId[];

/** Platzhalter in Karten des Insider-Pakets → wird durch einen Spielernamen ersetzt */
export const NAME_TOKEN = "{name}";

export const HAND_SIZE = 10;
export const TARGET_MIN = 3;
export const TARGET_MAX = 15;
export const PICK_TIMES = [0, 45, 60, 90, 120, 180] as const;
/** Abstimmungszeit, wenn eine Bedenkzeit eingestellt ist */
export const VOTE_MS = 60_000;
export const JOKER_MAX_LEN = 100;
/** Anteil der Meme-Runden je Stufe (0 = aus … 3 = sehr oft) */
export const MEME_ROUND_SHARE = [0, 0.15, 0.35, 0.6] as const;
export const MEME_ROUND_NAMES = ["Aus", "Selten", "Oft", "Sehr oft"] as const;
export const MEME_HAND_MAX = 4;
/** Ungefähr jede wievielte Antwortkarte ein Joker ist */
export const JOKER_EVERY = 22;
/** Zusätzliche Bildunterschrift-Karten pro Spieler in einer Meme-Runde (nur für diese Runde) */
export const CAPTION_EXTRA = 3;
/** Anteil der Reaktionsfragen unter den Text-Fragen, wenn Meme-Karten auf der Hand sind */
export const REACTION_SHARE = 0.3;

export interface Settings {
  mode: Mode;
  /** Punkte zum Sieg */
  target: number;
  packs: PackId[];
  /** 0–3, siehe MEME_ROUND_SHARE */
  memeRounds: number;
  /** Meme-Karten auf der Hand (0–4) */
  memeHand: number;
  jokers: boolean;
  /** In Meme-Runden darf jeder statt einer Karte eine eigene Unterschrift tippen */
  memeFree: boolean;
  /** Bedenkzeit in Sekunden (0 = keine) */
  pickTime: number;
  /** Quellen aus dem Pool */
  useUploads: boolean;
  useImgflip: boolean;
  useCustom: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "vote",
  target: 7,
  packs: [...PACK_IDS],
  memeRounds: 2,
  memeHand: 2,
  jokers: true,
  memeFree: true,
  pickTime: 0,
  useUploads: true,
  useImgflip: true,
  useCustom: true,
};

/** Inhalt der Meme-Kiste, wie ihn der Host-Browser ins Spiel gibt (nur Verweise und Texte). */
export interface Pool {
  uploads: string[];
  imgflip: string[];
  qs: string[];
  as: string[];
}
export const EMPTY_POOL: Pool = { uploads: [], imgflip: [], qs: [], as: [] };
export const POOL_MAX = { uploads: 1500, imgflip: 200, qs: 400, as: 1200 } as const;

// ------------------------------------------------------------------ Karten

/** Fragekarte: Text mit 0–2 Lücken oder ein Meme-Bild (Antwort = Bildunterschrift) */
export type Question = { text: string; blanks: number } | { meme: string };
/** Antwortkarte (`cap` = Bildunterschrift, nur für die aktuelle Meme-Runde auf der Hand) */
export type Answer = { text: string; cap?: boolean } | { meme: string } | { joker: true };
/** Karte auf der Hand (mit fester ID, damit Züge eindeutig sind) */
export type HandCard = Answer & { id: number };
/** Gelegte Karte (Joker sind dann schon ausgefüllt) */
export type Played = { text: string; joker?: boolean } | { meme: string };

/** Wie viele Karten muss man auf diese Frage legen? */
export function needed(q: Question): number {
  return "meme" in q ? 1 : Math.max(1, q.blanks);
}

/** Dürfen Meme-Karten auf diese Frage gelegt werden? (nur bei Text-Fragen mit einer Lücke) */
export function memeAllowed(q: Question): boolean {
  return !("meme" in q) && needed(q) === 1;
}

/** Frage-Text aus dem Katalog in eine Fragekarte verwandeln */
export function textQuestion(text: string): Question {
  return { text, blanks: Math.min(2, blanksOf(text)) };
}

/** Text einer Antwort für den Satz (Punkt am Ende weg, damit der Satz weiterläuft) */
function answerText(p: Played): string {
  if ("meme" in p) return "[Bild]";
  return p.text.replace(/[.!]+$/, "");
}

/**
 * Fertiger Satz zum Vorlesen / Anzeigen: Lücken mit den Antworten füllen,
 * ohne Lücken die Antwort anhängen.
 */
export function fillSentence(q: Question, played: Played[]): string {
  if ("meme" in q) return played.map(answerText).join(" ");
  if (q.blanks === 0) return `${q.text} ${played.map(answerText).join(" – ")}`;
  const parts = q.text.split(BLANK);
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) out += (played[i - 1] ? answerText(played[i - 1]) : "…") + parts[i];
  return out;
}

/** Platzhalter {name} durch einen Namen ersetzen */
export function withName(text: string, name: string): string {
  return text.split(NAME_TOKEN).join(name);
}

// ------------------------------------------------------------------ Prüfungen

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** Prüft eine Einstellungs-Änderung des Hosts. Rückgabe: Fehlertext oder null. */
export function settingsPatchError(patch: unknown): string | null {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return "Ungültige Einstellung";
  const p = patch as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) {
    switch (k) {
      case "mode":
        if (v !== "vote" && v !== "judge") return "Unbekannter Modus";
        break;
      case "target":
        if (!isInt(v) || v < TARGET_MIN || v > TARGET_MAX) return "Ungültiges Punkte-Ziel";
        break;
      case "packs":
        if (!Array.isArray(v) || v.some((x) => !PACK_IDS.includes(x as PackId)) || new Set(v).size !== v.length) {
          return "Ungültige Pakete";
        }
        break;
      case "memeRounds":
        if (!isInt(v) || v < 0 || v >= MEME_ROUND_SHARE.length) return "Ungültige Meme-Runden";
        break;
      case "memeHand":
        if (!isInt(v) || v < 0 || v > MEME_HAND_MAX) return "Ungültige Zahl Meme-Karten";
        break;
      case "pickTime":
        if (!(PICK_TIMES as readonly number[]).includes(v as number)) return "Ungültige Bedenkzeit";
        break;
      case "jokers":
      case "memeFree":
      case "useUploads":
      case "useImgflip":
      case "useCustom":
        if (typeof v !== "boolean") return "Ungültige Einstellung";
        break;
      default:
        return "Unbekannte Einstellung";
    }
  }
  return null;
}

/** Gespeicherte/übertragene Einstellungen robust einlesen (fehlende Werte → Standard). */
export function readSettings(raw: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, packs: [...DEFAULT_SETTINGS.packs] };
  if (!raw || typeof raw !== "object") return s;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (settingsPatchError({ [k]: v }) === null) (s as unknown as Record<string, unknown>)[k] = v;
  }
  return s;
}

/**
 * Prüft den Pool, den der Host schickt. Liefert den bereinigten Pool oder einen Fehlertext.
 * Texte werden wie in der Kiste gesäubert; ungültige Einträge → Fehler (der Host-Browser
 * schickt nur, was er aus der Kiste geladen hat).
 */
export function readPool(raw: unknown): Pool | string {
  if (!raw || typeof raw !== "object") return "Ungültige Kiste";
  const r = raw as Record<string, unknown>;
  const out: Pool = { uploads: [], imgflip: [], qs: [], as: [] };
  for (const key of ["uploads", "imgflip"] as const) {
    const list = r[key];
    if (!Array.isArray(list) || list.length > POOL_MAX[key]) return "Ungültige Meme-Liste";
    for (const ref of list) {
      if (!isMemeRef(ref)) return "Ungültiges Meme";
      if (key === "uploads" ? !ref.startsWith("k:") : !ref.startsWith("i:")) return "Ungültiges Meme";
    }
    out[key] = [...new Set(list as string[])];
  }
  for (const key of ["qs", "as"] as const) {
    const list = r[key];
    if (!Array.isArray(list) || list.length > POOL_MAX[key]) return "Ungültige Kartenliste";
    for (const raw of list) {
      const text = cleanCardText(raw);
      if (cardError(key === "qs" ? "q" : "a", text)) return "Ungültige Karte in der Kiste";
      out[key].push(text);
    }
  }
  return out;
}

/** Mischen (Fisher-Yates) mit dem Zufall des Servers */
export function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
