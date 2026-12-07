/**
 * „Werwolf“ – reine Regel-Helfer und Tabellen (Server UND Browser).
 * Kein DOM, keine Zeit, kein Zufall, nichts Geheimes.
 */

export type RoleId = "dorf" | "wolf" | "seherin" | "hexe" | "jaeger" | "amor";
export type Team = "dorf" | "wolf" | "solo";
/** Wer moderiert: die App (Nacht Schritt für Schritt) oder ein Mensch (Spielleiter = Host) */
export type Mode = "app" | "leiter";
/** Tages-Abstimmung: live im Raum (Host trägt ein) oder auf jedem Handy */
export type VoteMode = "live" | "digital";
export type NightStep = "amor" | "wolves" | "seherin" | "hexe";
export type Winner = "dorf" | "wolf" | "paar" | "none";

export interface RoleInfo {
  name: string;
  /** Artikel + Name für Sätze („die Seherin“) */
  the: string;
  team: Team;
  /** Kurzbeschreibung auf der Karte */
  desc: string;
  /** Emoji für kleine Listen */
  icon: string;
}

export const ROLES: Record<RoleId, RoleInfo> = {
  dorf: {
    name: "Dorfbewohner",
    the: "ein Dorfbewohner",
    team: "dorf",
    desc: "Keine Sonderkraft – nur dein Bauchgefühl. Finde die Wölfe in der Diskussion.",
    icon: "🏡",
  },
  wolf: {
    name: "Werwolf",
    the: "ein Werwolf",
    team: "wolf",
    desc: "Wählt nachts gemeinsam mit dem Rudel ein Opfer. Tagsüber: unschuldig wirken.",
    icon: "🐺",
  },
  seherin: {
    name: "Seherin",
    the: "die Seherin",
    team: "dorf",
    desc: "Blickt jede Nacht in die Kugel und erkennt, ob ein Spieler ein Werwolf ist.",
    icon: "🔮",
  },
  hexe: {
    name: "Hexe",
    the: "die Hexe",
    team: "dorf",
    desc: "Ein Heiltrank rettet das Opfer der Nacht, ein Gifttrank tötet – je einmal im Spiel.",
    icon: "🧪",
  },
  jaeger: {
    name: "Jäger",
    the: "der Jäger",
    team: "dorf",
    desc: "Scheidet er aus, reißt er mit seinem letzten Schuss noch jemanden mit.",
    icon: "🏹",
  },
  amor: {
    name: "Amor",
    the: "Amor",
    team: "dorf",
    desc: "Verliebt in der ersten Nacht zwei Spieler. Stirbt einer, stirbt auch der andere.",
    icon: "💘",
  },
};

export const SPECIALS = ["seherin", "hexe", "jaeger", "amor"] as const;
export type Special = (typeof SPECIALS)[number];

export const TEAM_LABEL: Record<Team, string> = { dorf: "Dorf", wolf: "Werwolf", solo: "Solo" };

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 14;

/** Zeitlimits (ms) – damit die Nacht nie hängen bleibt, wenn jemand weg ist */
export const STEP_MS: Record<NightStep, number> = { amor: 90_000, wolves: 120_000, seherin: 75_000, hexe: 75_000 };
export const HUNTER_MS = 90_000;
/** Scheinbare Dauer eines Schritts, dessen Rolle schon tot ist (verrät sonst den Tod) */
export const FAKE_MIN_MS = 7_000;
export const FAKE_SPAN_MS = 6_000;

export interface Settings {
  mode: Mode;
  /** 0 = automatisch passend zur Spielerzahl */
  wolves: number;
  seherin: boolean;
  hexe: boolean;
  jaeger: boolean;
  amor: boolean;
  vote: VoteMode;
  /** Rolle eines Ausgeschiedenen allen zeigen */
  revealDead: boolean;
  /** Ausgeschiedene dürfen alle Rollen sehen (Geisterblick) */
  ghosts: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "app",
  wolves: 0,
  seherin: true,
  hexe: true,
  jaeger: true,
  amor: false,
  vote: "live",
  revealDead: true,
  ghosts: true,
};

/** Empfohlene Wolfszahl für `m` Rollen-Spieler */
export function autoWolves(m: number): number {
  return m <= 6 ? 1 : m <= 9 ? 2 : m <= 12 ? 3 : 4;
}

/** Höchstzahl Wölfe: das Dorf muss am Anfang klar in der Überzahl sein */
export function maxWolves(m: number): number {
  return Math.max(1, Math.floor((m - 1) / 2));
}

/** Zahl der Spieler mit Rolle (beim Spielleiter-Modus ist der Host ohne Karte) */
export function rolePlayers(n: number, mode: Mode): number {
  return mode === "leiter" ? n - 1 : n;
}

export function wolfCount(s: Settings, m: number): number {
  return Math.min(s.wolves > 0 ? s.wolves : autoWolves(m), maxWolves(m));
}

/** Rollen-Liste der Partie (ungemischt) oder Fehlertext */
export function buildDeck(s: Settings, n: number): RoleId[] | string {
  const m = rolePlayers(n, s.mode);
  if (m < 4) return s.mode === "leiter" ? "Mit Spielleiter braucht ihr mindestens 5 Leute (4 mit Karte)" : "Zu wenige Spieler";
  const wolves = wolfCount(s, m);
  const specials = SPECIALS.filter((r) => s[r]);
  if (wolves + specials.length > m) return "Zu viele Sonderrollen für so wenige Spieler";
  const deck: RoleId[] = [];
  for (let i = 0; i < wolves; i++) deck.push("wolf");
  deck.push(...specials);
  while (deck.length < m) deck.push("dorf");
  return deck;
}

/** Einstellungen aus unbekannten Daten lesen (carryOver) */
export function readSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const b = (k: keyof Settings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (DEFAULT_SETTINGS[k] as boolean));
  return {
    mode: r.mode === "leiter" ? "leiter" : "app",
    wolves: Number.isInteger(r.wolves) && (r.wolves as number) >= 0 && (r.wolves as number) <= 6 ? (r.wolves as number) : 0,
    seherin: b("seherin"),
    hexe: b("hexe"),
    jaeger: b("jaeger"),
    amor: b("amor"),
    vote: r.vote === "digital" ? "digital" : "live",
    revealDead: b("revealDead"),
    ghosts: b("ghosts"),
  };
}

/** Prüft einen Einstellungs-Patch vom Client. Fehlertext oder null. */
export function patchError(patch: unknown): string | null {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return "Ungültige Einstellung";
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    switch (k) {
      case "mode":
        if (v !== "app" && v !== "leiter") return "Ungültiger Modus";
        break;
      case "vote":
        if (v !== "live" && v !== "digital") return "Ungültige Abstimmung";
        break;
      case "wolves":
        if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 6) return "Ungültige Wolfszahl";
        break;
      case "seherin":
      case "hexe":
      case "jaeger":
      case "amor":
      case "revealDead":
      case "ghosts":
        if (typeof v !== "boolean") return "Ungültiger Wert";
        break;
      default:
        return "Unbekannte Einstellung";
    }
  }
  return null;
}

/** Reihenfolge der Nachtschritte (nur Rollen, die im Spiel sind) */
export function nightSteps(roles: RoleId[], firstNight: boolean): NightStep[] {
  const has = (r: RoleId) => roles.includes(r);
  const out: NightStep[] = [];
  if (firstNight && has("amor")) out.push("amor");
  out.push("wolves");
  if (has("seherin")) out.push("seherin");
  if (has("hexe")) out.push("hexe");
  return out;
}

/** Erzähltext für jeden Nachtschritt – sehen alle */
export const STEP_TEXT: Record<NightStep, { title: string; line: string }> = {
  amor: { title: "Amor erwacht", line: "Ein Pfeil schwirrt durch die Nacht … zwei Herzen schlagen bald im Gleichtakt." },
  wolves: { title: "Die Werwölfe erwachen", line: "Leises Knurren im Unterholz. Das Rudel sucht sein Opfer." },
  seherin: { title: "Die Seherin erwacht", line: "Nebel wabert in der Kristallkugel. Wessen Seele zeigt sie heute?" },
  hexe: { title: "Die Hexe erwacht", line: "Im Kessel blubbert es. Heilen, vergiften – oder abwarten?" },
};

export const WIN_TEXT: Record<Winner, string> = {
  dorf: "Das Dorf hat gewonnen!",
  wolf: "Die Werwölfe haben das Dorf übernommen!",
  paar: "Die Liebe siegt – das Liebespaar gewinnt!",
  none: "Niemand hat überlebt …",
};

/**
 * Siegbedingung prüfen.
 * @param alive  lebende Spieler-IDs
 * @param isWolf Rollen-Prüfung
 * @param lovers Liebespaar (oder null)
 */
export function checkWinner(alive: string[], isWolf: (id: string) => boolean, lovers: [string, string] | null): Winner | null {
  if (!alive.length) return "none";
  if (lovers && isWolf(lovers[0]) !== isWolf(lovers[1]) && alive.length === 2 && lovers.every((id) => alive.includes(id))) {
    return "paar";
  }
  const wolves = alive.filter(isWolf).length;
  if (wolves === 0) return "dorf";
  if (wolves >= alive.length - wolves) return "wolf";
  return null;
}

/** Häufigstes Ziel einer Abstimmung; Gleichstand → alle besten */
export function topTargets(votes: Record<string, string>): { top: string[]; best: number } {
  const count = new Map<string, number>();
  for (const t of Object.values(votes)) count.set(t, (count.get(t) ?? 0) + 1);
  let best = 0;
  for (const c of count.values()) best = Math.max(best, c);
  return { top: [...count.entries()].filter(([, c]) => c === best && best > 0).map(([t]) => t), best };
}
