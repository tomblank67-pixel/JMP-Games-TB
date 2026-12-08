/**
 * „Kistenrausch“ – Tageskisten: jedes Konto hat pro Tag ein festes Budget.
 * Rein (Zeit kommt als Parameter) → vom Directory (Server) und vom Browser genutzt.
 * Der Tag wechselt um Mitternacht deutscher Zeit.
 */

/** Tagesbudget in Cent (= 100 Münzen) */
export const DAILY_BUDGET = 10_000;
/** Mindestabstand zwischen zwei Tageskisten eines Kontos (Server) */
export const DAILY_MIN_GAP_MS = 700;

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parts(ms: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(ms))) out[p.type] = p.value;
  return out;
}

/** „2026-12-08“ – Kalendertag in Deutschland */
export function berlinDay(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Zeitpunkt der nächsten Mitternacht in Deutschland (auf ±1 h genau an Umstellungstagen) */
export function nextReset(ms: number): number {
  const p = parts(ms);
  const sinceMidnight = (Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000 + (ms % 1000);
  return ms - sinceMidnight + 24 * 3600 * 1000;
}

/** API-Antworten der Tageskisten (Directory ↔ Browser) */
export interface DailyInfo {
  balance: number;
  budget: number;
  resetAt: number;
}
