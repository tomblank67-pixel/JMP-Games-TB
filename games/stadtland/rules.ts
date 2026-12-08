/**
 * „Stadt, Land, Fluss“ – reine Regel-Helfer, genutzt von Server UND UI.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */

// ------------------------------------------------------------------ Kategorien

export interface Cat {
  /** fortlaufende ID (für Umschalten/Löschen) */
  id: number;
  name: string;
  /** in dieser Partie aktiv */
  on: boolean;
  /** Wer sie vorgeschlagen hat (null = eingebaut / Host) */
  by: string | null;
}

export type PresetId = "klassik" | "party" | "gaming";

export const PRESETS: Record<PresetId, { name: string; icon: string; cats: string[] }> = {
  klassik: { name: "Klassik", icon: "📚", cats: ["Stadt", "Land", "Fluss", "Name", "Tier", "Beruf", "Pflanze"] },
  party: {
    name: "Party & Lustig",
    icon: "🎉",
    cats: [
      "Ausrede beim Zuspätkommen",
      "Trennungsgrund",
      "Dinge im Kühlschrank",
      "Schimpfwort (harmlos)",
      "Superkraft",
      "Promi",
      "Film/Serie",
    ],
  },
  gaming: { name: "Gaming & Popkultur", icon: "🎮", cats: ["Videospiel", "Film/Serie", "Marke", "Song/Band", "Essen/Getränk"] },
};
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

/** Schnell-Ideen zum Antippen im Kategorien-Manager */
export const IDEAS = [
  "Insider-Begriff",
  "Döner-Zutat",
  "Grund für Polizeikontrolle",
  "Sportart",
  "Getränk",
  "Obst/Gemüse",
  "Körperteil",
  "Hobby",
  "Kleidungsstück",
  "Musikinstrument",
  "Comicfigur",
  "Automarke",
  "Ding im Badezimmer",
  "Was man im Urlaub einpackt",
  "Schlechter Bandname",
  "Spitzname für den Chef",
];

export const CAT_MAX_LEN = 32;
export const MAX_CATS = 40;
export const MIN_ACTIVE = 3;
export const MAX_ACTIVE = 12;
export const ANSWER_MAX_LEN = 40;

// ------------------------------------------------------------------ Einstellungen

export interface Settings {
  rounds: number;
  /** Sekunden pro Runde; 0 = Stopp-Modus (kein Timer) */
  timer: number;
  /** Endspurt nach „STOPP!“ in Sekunden */
  endspurt: number;
  /** Q, X, Y weglassen */
  noHard: boolean;
  /** STOPP erst, wenn alle eigenen Felder voll sind (Host darf immer) */
  stopAll: boolean;
  /** Mitspieler dürfen Kategorien vorschlagen */
  suggest: boolean;
}

export const ROUND_OPTIONS = [3, 5, 7, 10];
export const TIMER_OPTIONS = [45, 60, 90, 120, 0];
export const ENDSPURT_OPTIONS = [5, 10];
export const HARD_LETTERS = ["Q", "X", "Y"];
export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export const DEFAULT_SETTINGS: Settings = { rounds: 5, timer: 60, endspurt: 5, noHard: true, stopAll: true, suggest: true };

/** Dauer der Buchstaben-Ziehung (Animation) */
export const SPIN_MS = 3400;
/** Nachfrist nach Ablauf: Browser schicken ihre letzten Eingaben */
export const COLLECT_MS = 2500;

export function letterPool(s: Settings): string[] {
  return s.noHard ? ALPHABET.filter((l) => !HARD_LETTERS.includes(l)) : ALPHABET;
}

export function settingsPatchError(patch: unknown): string | null {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return "Ungültige Einstellungen";
  const p = patch as Record<string, unknown>;
  const keys = Object.keys(p);
  if (!keys.length) return "Keine Änderung";
  for (const k of keys) {
    const v = p[k];
    switch (k) {
      case "rounds":
        if (!ROUND_OPTIONS.includes(v as number)) return "Ungültige Rundenzahl";
        break;
      case "timer":
        if (!TIMER_OPTIONS.includes(v as number)) return "Ungültige Zeit";
        break;
      case "endspurt":
        if (!ENDSPURT_OPTIONS.includes(v as number)) return "Ungültiger Endspurt";
        break;
      case "noHard":
      case "stopAll":
      case "suggest":
        if (typeof v !== "boolean") return "Ungültiger Schalter";
        break;
      default:
        return "Unbekannte Einstellung";
    }
  }
  return null;
}

export function readSettings(raw: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== "object" || raw === null) return s;
  for (const [k, v] of Object.entries(raw)) {
    if (settingsPatchError({ [k]: v }) === null) (s as unknown as Record<string, unknown>)[k] = v;
  }
  return s;
}

/** Kategorienamen säubern: Leerraum zusammenfassen, kürzen. "" = ungültig */
export function cleanCatName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, CAT_MAX_LEN);
}

export function defaultCats(): Cat[] {
  return PRESETS.klassik.cats.map((name, i) => ({ id: i + 1, name, on: true, by: null }));
}

/** Kategorien aus `carry` robust einlesen */
export function readCats(raw: unknown): Cat[] {
  if (!Array.isArray(raw)) return defaultCats();
  const out: Cat[] = [];
  const seen = new Set<string>();
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    const name = typeof r.name === "string" ? cleanCatName(r.name) : "";
    const key = normalize(name);
    if (!key || seen.has(key) || !Number.isInteger(r.id)) continue;
    seen.add(key);
    out.push({ id: r.id as number, name, on: r.on === true, by: typeof r.by === "string" ? r.by : null });
    if (out.length >= MAX_CATS) break;
  }
  return out.length ? out : defaultCats();
}

// ------------------------------------------------------------------ Antworten vergleichen

/** Für Vergleiche: klein, ohne Akzente/Satzzeichen, ß → ss, Ä → a */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

const ARTICLE = /^(der|die|das|den|dem|ein|eine|einen|the|a|an|le|la|les|el|il)\s+/i;

/** Schlüssel einer Antwort (ohne Artikel) – gleicher Schlüssel = gleiche Antwort */
export function answerKey(text: string): string {
  const t = text.trim();
  const stripped = t.replace(ARTICLE, "");
  return normalize(stripped) || normalize(t);
}

/** Beginnt die Antwort mit dem Buchstaben? (Artikel werden übersprungen, Ä zählt als A) */
export function startsWithLetter(text: string, letter: string): boolean {
  const l = letter.toLowerCase();
  const t = text.trim();
  if (!t) return false;
  if (normalize(t).startsWith(l)) return true;
  return answerKey(t).startsWith(l);
}

// ------------------------------------------------------------------ Punkte

export type Status = "ok" | "empty" | "letter" | "veto";

export interface Scored {
  id: string;
  text: string;
  status: Status;
  /** 0 = einzigartig, sonst Nummer der Gruppe gleicher Antworten (1, 2, …) */
  group: number;
  pts: number;
}

/** Wie viele Zweifel streichen eine Antwort? Mehrheit der anderen Spieler. */
export function vetoesNeeded(players: number): number {
  return Math.floor(Math.max(1, players - 1) / 2) + 1;
}

/**
 * Punkte einer Kategorie.
 *  20 = einzige gültige Antwort · 10 = gültig und einzigartig · 5 = doppelt · 0 = leer/falsch/gestrichen
 */
export function scoreCategory(
  entries: { id: string; text: string }[],
  letter: string,
  vetoCount: (id: string) => number,
  players: number,
): Scored[] {
  const need = vetoesNeeded(players);
  const rows: Scored[] = entries.map(({ id, text }) => {
    const t = text.trim();
    const status: Status = !t ? "empty" : !startsWithLetter(t, letter) ? "letter" : vetoCount(id) >= need ? "veto" : "ok";
    return { id, text: t, status, group: 0, pts: 0 };
  });
  const valid = rows.filter((r) => r.status === "ok");
  const byKey = new Map<string, Scored[]>();
  for (const r of valid) {
    const k = answerKey(r.text);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(r);
  }
  let g = 0;
  for (const list of byKey.values()) {
    if (list.length > 1) {
      g++;
      for (const r of list) r.group = g;
    }
  }
  for (const r of valid) r.pts = valid.length === 1 ? 20 : r.group ? 5 : 10;
  return rows;
}

export const fmtSecs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}`);
