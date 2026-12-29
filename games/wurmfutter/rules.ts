/**
 * „StöffStöff“ – Einstellungen und Aufstellung (rein, von Server UND Browser genutzt).
 * Die Kampf-Regeln selbst stehen in logic.ts und laufen nur im Browser.
 */

export type Modus = "arena" | "rennen";
/** duell = 1 gegen 1 · drei = 1 gegen 1 gegen 1 · alle = zu viert jeder gegen jeden · team = 2 gegen 2 */
export type Wer = "duell" | "drei" | "alle" | "team";
export type Karte = "bad" | "bau" | "all" | "kol" | "sch" | "wald" | "geist" | "drache" | "samurai" | "gold";
/** Wer sitzt auf freien Plätzen? leer = niemand (wenn es ohne geht) */
export type Bots = "leer" | "leicht" | "mittel" | "schwer";
export type Waffe = "wechsel" | "degen" | "bogen" | "lasso" | "stoss";
export type Haar = "mix" | "glatze" | "iro" | "afro" | "locken" | "cap" | "hoerner" | "vokuhila";

export interface Config {
  modus: Modus;
  wer: Wer;
  karte: Karte;
  /** Besonderheit der Karte (Abrissbirne, wenig Schwerkraft, Kronleuchter, Zauberpilz, Riesenwelle, Drachenfeuer, Papierwände, Wasserfontänen) */
  extra: boolean;
  /** Punkte bis zum Sieg, 0 = endlos (Host beendet) */
  punkte: number;
  bots: Bots;
}

export interface Look {
  waffe: Waffe;
  haar: Haar;
}

/** Platz in der Vorbereitung: Spieler-ID oder null (frei → Bot) */
export type Seats = (string | null)[];

/** Eine Figur der laufenden Partie */
export interface Fig {
  /** Spieler-ID oder null = Bot */
  id: string | null;
  waffe: Waffe;
  haar: Haar;
  /** Platz (0–3) – bestimmt Farbe und Team */
  platz: number;
}

export const SEATS = 4;
export const PUNKTE = [5, 10, 20, 0];

export const KARTEN: { id: Karte; name: string; extra: string | null; info: string }[] = [
  { id: "bad", name: "Schwimmbad", extra: null, info: "Sprungbretter und tiefes Wasser" },
  { id: "bau", name: "Baustelle", extra: "Abrissbirne", info: "Gerüste und fahrende Bühnen" },
  { id: "all", name: "Weltraum", extra: "Wenig Schwerkraft", info: "Über Planeten hoch hinaus" },
  { id: "kol", name: "Kolosseum", extra: null, info: "Keine Löcher, nur Kampf" },
  { id: "sch", name: "Schloss", extra: "Kronleuchter", info: "Triff die Kette, dann kracht es" },
  { id: "wald", name: "Hexenwald", extra: "Zauberpilz", info: "Spring auf den großen Pilz" },
  { id: "geist", name: "Geisterschiff", extra: "Riesenwelle", info: "Glocke? Dann hoch in die Masten!" },
  { id: "drache", name: "Drachenhöhle", extra: "Drachenfeuer", info: "Runter von der Etage, die glüht!" },
  { id: "samurai", name: "Samurai-Tempel", extra: "Papierwände", info: "Dahinter sieht man nur Schatten" },
  { id: "gold", name: "El Dorado", extra: "Wasserfontänen", info: "Stell dich drauf, wenn es blubbert" },
];
export const WAFFEN: { id: Waffe; name: string }[] = [
  { id: "wechsel", name: "Mix" },
  { id: "degen", name: "Degen" },
  { id: "bogen", name: "Bogen" },
  { id: "lasso", name: "Lasso" },
  { id: "stoss", name: "Stoß" },
];
export const HAARE: { id: Haar; name: string }[] = [
  { id: "mix", name: "Bei jedem Leben neu" },
  { id: "glatze", name: "Glatze" },
  { id: "iro", name: "Irokese" },
  { id: "afro", name: "Afro" },
  { id: "locken", name: "Taper Fade mit Locken" },
  { id: "cap", name: "Protz-Cap" },
  { id: "hoerner", name: "Teufelshörner" },
  { id: "vokuhila", name: "Vokuhila" },
];
export const WER_NAME: Record<Wer, string> = { duell: "1 gegen 1", drei: "1 gegen 1 gegen 1", alle: "Jeder gegen jeden", team: "2 gegen 2" };
/** Kurz für die Knöpfe */
export const WER_KURZ: Record<Wer, string> = { duell: "1v1", drei: "1v1v1", alle: "Zu viert", team: "2v2" };
export const BOT_NAME: Record<Bots, string> = { leer: "Keine", leicht: "Leicht", mittel: "Mittel", schwer: "Schwer" };

/** Farbe (Nummer in FIGUR.COL) je Platz: im Team haben beide dieselbe, Pink gegen Gelb */
export const farbe = (platz: number, team: boolean): number => (team ? [0, 0, 1, 1][platz] : platz);
export const FARBNAME = ["Pink", "Gelb", "Blau", "Grün", "Lila", "Orange"];

export const DEFAULT_LOOK: Look = { waffe: "wechsel", haar: "mix" };

/** Vorauswahl nach Zahl der Leute: allein oder zu zweit 1 gegen 1, zu dritt 1 gegen 1 gegen 1, zu viert alle gegen alle */
export function defaultConfig(players: number): Config {
  return { modus: "arena", wer: players <= 2 ? "duell" : players === 3 ? "drei" : "alle", karte: "bad", extra: true, punkte: 10, bots: "leicht" };
}

/** Im Rennen zählt immer 1 gegen 1 */
export const werOf = (c: Config): Wer => (c.modus === "rennen" ? "duell" : c.wer);
/** Wie viele Plätze gibt es in diesem Modus? */
export const plaetze = (c: Config): number => ({ duell: 2, drei: 3, alle: SEATS, team: SEATS })[werOf(c)];
/** Geht es ohne Bots? (2 gegen 2 braucht vier Figuren, sonst mindestens zwei) */
export const ohneBots = (c: Config, humans: number): boolean =>
  c.bots === "leer" && (werOf(c) === "team" ? humans >= 4 : humans >= 2);

export function configError(raw: unknown, players: number, base: Config): string | null {
  if (!raw || typeof raw !== "object") return "Ungültige Einstellung";
  const c = raw as Record<string, unknown>;
  if (c.modus !== undefined && c.modus !== "arena" && c.modus !== "rennen") return "Unbekannter Modus";
  if (c.wer !== undefined && (typeof c.wer !== "string" || !Object.hasOwn(WER_NAME, c.wer))) return "Unbekannter Modus";
  if (c.karte !== undefined && !KARTEN.some((k) => k.id === c.karte)) return "Unbekannte Karte";
  if (c.extra !== undefined && typeof c.extra !== "boolean") return "Ungültige Einstellung";
  if (c.punkte !== undefined && !PUNKTE.includes(c.punkte as number)) return "Ungültige Punktzahl";
  if (c.bots !== undefined && (typeof c.bots !== "string" || !Object.hasOwn(BOT_NAME, c.bots))) return "Unbekannte Bot-Stufe";
  if (players > plaetze(mergeConfig(base, c as Partial<Config>))) return "Dafür seid ihr zu viele";
  return null;
}

export function mergeConfig(base: Config, c: Partial<Config>): Config {
  return {
    modus: c.modus ?? base.modus,
    wer: c.wer ?? base.wer,
    karte: c.karte ?? base.karte,
    extra: c.extra ?? base.extra,
    punkte: c.punkte ?? base.punkte,
    bots: c.bots ?? base.bots,
  };
}

export function lookError(raw: unknown): string | null {
  const l = raw as Partial<Look> | null;
  if (!l || typeof l !== "object") return "Ungültige Auswahl";
  if (!WAFFEN.some((w) => w.id === l.waffe)) return "Unbekannte Waffe";
  if (!HAARE.some((x) => x.id === l.haar)) return "Unbekannte Frisur";
  return null;
}

/** Alle Spieler auf erlaubte Plätze setzen; wer schon richtig sitzt, bleibt sitzen. */
export function arrange(seats: Seats, ids: string[], n: number): Seats {
  const out: Seats = Array.from({ length: SEATS }, (_, i) => {
    const id = seats[i] ?? null;
    return i < n && id !== null && ids.includes(id) && seats.indexOf(id) === i ? id : null;
  });
  for (const id of ids) {
    if (out.includes(id)) continue;
    const free = out.findIndex((s, i) => i < n && s === null);
    if (free >= 0) out[free] = id;
  }
  return out;
}

/** Aufstellung beim Start: Plätze → Figuren */
export function lineup(c: Config, seats: Seats, looks: Record<string, Look>): Fig[] {
  const humans = seats.filter((s) => s !== null).length;
  const skip = ohneBots(c, humans);
  const figs: Fig[] = [];
  for (let i = 0; i < plaetze(c); i++) {
    const id = seats[i];
    if (id === null && skip) continue;
    const look = (id !== null && looks[id]) || DEFAULT_LOOK;
    figs.push({ id, waffe: look.waffe, haar: look.haar, platz: i });
  }
  return figs;
}

/** Team je Figur ([0,0,1,1]) oder null = jeder für sich */
export const teamOf = (c: Config, figs: Fig[]): number[] | null =>
  werOf(c) === "team" ? figs.map((f) => (f.platz < 2 ? 0 : 1)) : null;

/** Punkte einer Figur; im Team zählt die Summe */
export function pointsOf(score: number[], team: number[] | null, i: number): number {
  return team ? score.reduce((sum, v, k) => sum + (team[k] === team[i] ? v : 0), 0) : score[i];
}

/** Figuren mit den meisten Punkten (im Team das ganze Team), [] = Gleichstand */
export function leaders(score: number[], team: number[] | null): number[] {
  const pts = score.map((_, i) => pointsOf(score, team, i));
  const top = Math.max(...pts);
  const best = pts.flatMap((p, i) => (p === top ? [i] : []));
  if (team) return best.every((i) => team[i] === team[best[0]]) ? best : [];
  return best.length === 1 ? best : [];
}
