/**
 * „Imposter“ – reine Regel-Helfer, genutzt von Server UND UI.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */
import { CATEGORY_NAMES, type Word } from "./words";

export type Mode = "klassisch" | "undercover" | "fragen" | "chaos";
export type Role = "crew" | "imposter" | "jester";

export const MODES: Record<Mode, { name: string; desc: string; note: string }> = {
  klassisch: {
    name: "Klassisch",
    desc: "Alle kennen das Wort, außer dem Imposter",
    note: "Alle bekommen dasselbe Wort, nur der Imposter nicht. Reihum nennt jeder einen Begriff dazu.",
  },
  undercover: {
    name: "Undercover",
    desc: "Imposter bekommt ein ähnliches Wort",
    note: "Der Imposter bekommt ein anderes Wort aus derselben Kategorie und weiß nicht, dass er der Imposter ist. Beschreibt vorsichtig!",
  },
  fragen: {
    name: "Fragen",
    desc: "Alle beantworten eine Frage, der Imposter eine andere",
    note: "Jeder tippt geheim seine Antwort ein. Der Imposter hat eine andere Frage bekommen und weiß das nicht. Danach werden alle Antworten gezeigt.",
  },
  chaos: {
    name: "Chaos",
    desc: "Zufällig viele Imposter, vielleicht keiner",
    note: "Die Zahl der Imposter ist zufällig: keiner, einer oder fast alle. Bei der Abstimmung könnt ihr auch „Niemand“ wählen.",
  },
};
export const MODE_IDS = Object.keys(MODES) as Mode[];

/** Name der Kategorie für eigene Wörter */
export const CUSTOM_CAT = "Eigene Wörter";

export interface Settings {
  mode: Mode;
  /** gewünschte Zahl Imposter (wird beim Start an die Spielerzahl angepasst) */
  imposters: number;
  jester: boolean;
  /** Imposter sieht die Kategorie */
  showCat: boolean;
  /** Imposter bekommt einen vagen Hinweis */
  hint: boolean;
  /** Enttarnter Imposter darf das Wort raten */
  lastChance: boolean;
  timerOn: boolean;
  /** Diskussionszeit in Sekunden */
  timer: number;
  /** gewählte Kategorien (eingebaute Namen und/oder CUSTOM_CAT) */
  cats: string[];
  /** eigene Wörter des Hosts */
  custom: Word[];
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "klassisch",
  imposters: 1,
  jester: false,
  showCat: true,
  hint: false,
  lastChance: true,
  timerOn: true,
  timer: 180,
  cats: [...CATEGORY_NAMES],
  custom: [],
};

export const TIMER_MIN = 30;
export const TIMER_MAX = 900;
export const TIMER_STEP = 30;
export const MAX_IMPOSTERS = 9;
export const MAX_CUSTOM_WORDS = 150;
export const MAX_WORD_LEN = 40;
export const MAX_CUSTOM_TEXT = 8000;
export const MAX_ANSWER_LEN = 60;
export const MAX_GUESS_LEN = 60;
/** Diskussions-Zeitzugabe des Hosts */
export const ADD_TIME_MS = 30_000;

/** Höchstzahl Imposter bei n Spielern: Die Crew muss immer in der Überzahl starten. */
export function maxImposters(n: number, jester: boolean): number {
  return Math.max(1, Math.min(MAX_IMPOSTERS, Math.floor((n - (jester ? 1 : 0) - 1) / 2)));
}

/** Jester erst ab 4 Spielern */
export const jesterAllowed = (n: number) => n >= 4;

/**
 * Eigene Wörter aus Freitext: eins pro Zeile oder mit Komma getrennt,
 * Hinweis optional mit „=“ oder „:“ (z. B. „Pizza = Italien“). Doppelte fliegen raus.
 */
export function parseCustomWords(text: string): Word[] {
  const out: Word[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[\n,]/)) {
    const s = part.trim();
    if (!s) continue;
    const [w0, ...rest] = s.split(/\s*[=:]\s*/);
    const w = w0.trim().slice(0, MAX_WORD_LEN);
    const h = rest.join(" ").trim().slice(0, MAX_WORD_LEN);
    const key = normalize(w);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ w, h });
    if (out.length >= MAX_CUSTOM_WORDS) break;
  }
  return out;
}

/** Eigene Wörter zurück in Text (zum Bearbeiten) */
export function customToText(words: Word[]): string {
  return words.map((x) => (x.h ? `${x.w} = ${x.h}` : x.w)).join("\n");
}

/** Für Vergleiche: klein, ohne Akzente/Satzzeichen, ß → ss, Umlaute → ae/oe/ue */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

/** Errät der Imposter das Wort eindeutig? (sonst entscheiden die anderen) */
export function guessMatches(guess: string, word: string): boolean {
  const g = normalize(guess);
  return g.length > 0 && g === normalize(word);
}

/** Zeit hübsch: 180 → "3:00" */
export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Prüft einen Teil-Einstellungs-Wunsch vom Client. Rückgabe: Fehlertext oder null. */
export function settingsPatchError(patch: unknown): string | null {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return "Ungültige Einstellungen";
  const p = patch as Record<string, unknown>;
  const keys = Object.keys(p);
  if (keys.length === 0) return "Keine Änderung";
  for (const k of keys) {
    const v = p[k];
    switch (k) {
      case "mode":
        if (!MODE_IDS.includes(v as Mode)) return "Unbekannter Modus";
        break;
      case "imposters":
        if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > MAX_IMPOSTERS) return "Ungültige Imposter-Zahl";
        break;
      case "jester":
      case "showCat":
      case "hint":
      case "lastChance":
      case "timerOn":
        if (typeof v !== "boolean") return "Ungültiger Schalter";
        break;
      case "timer":
        if (typeof v !== "number" || !Number.isInteger(v) || v < TIMER_MIN || v > TIMER_MAX || v % TIMER_STEP !== 0) {
          return "Ungültige Dauer";
        }
        break;
      case "cats": {
        if (!Array.isArray(v) || v.length > CATEGORY_NAMES.length + 1) return "Ungültige Kategorien";
        const allowed = [...CATEGORY_NAMES, CUSTOM_CAT];
        if (!v.every((c) => typeof c === "string" && allowed.includes(c))) return "Unbekannte Kategorie";
        if (new Set(v).size !== v.length) return "Kategorie doppelt";
        break;
      }
      default:
        return "Unbekannte Einstellung";
    }
  }
  return null;
}

/** Gespeicherte/übertragene Einstellungen robust einlesen (z. B. aus `carry`). */
export function readSettings(raw: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, cats: [...DEFAULT_SETTINGS.cats], custom: [] };
  if (typeof raw !== "object" || raw === null) return s;
  const r = raw as Record<string, unknown>;
  const { custom, ...rest } = r;
  for (const [k, v] of Object.entries(rest)) {
    if (settingsPatchError({ [k]: v }) === null) (s as unknown as Record<string, unknown>)[k] = v;
  }
  if (Array.isArray(custom)) {
    s.custom = parseCustomWords(
      custom
        .filter((x): x is Word => !!x && typeof x.w === "string" && typeof x.h === "string")
        .map((x) => (x.h ? `${x.w} = ${x.h}` : x.w).replace(/,/g, " "))
        .join("\n"),
    );
  }
  if (!s.custom.length) s.cats = s.cats.filter((c) => c !== CUSTOM_CAT);
  return s;
}
