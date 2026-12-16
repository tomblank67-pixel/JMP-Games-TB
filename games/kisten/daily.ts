/**
 * „Kistenrausch“ – Münzen im Konto: jeden Tag ein festes Tagesbudget (verfällt um Mitternacht)
 * plus ein Sparkonto aus Schnellverkäufen (bleibt). Ausgegeben wird zuerst das Tagesbudget.
 * Rein (Zeit kommt als Parameter) → vom Directory (Server) und vom Browser genutzt.
 * Der Tag wechselt um Mitternacht deutscher Zeit.
 */

import type { AlbumSummary } from "./album";

/** Tagesbudget in Cent (= 200 Münzen) */
export const DAILY_BUDGET = 20_000;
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

/** Abbuchen: erst Tagesbudget, dann Sparkonto. Liefert die neuen Werte oder null (zu wenig). */
export function spend(dailyLeft: number, bank: number, price: number): { dailyLeft: number; bank: number } | null {
  if (dailyLeft + bank < price) return null;
  const fromDaily = Math.min(dailyLeft, price);
  return { dailyLeft: dailyLeft - fromDaily, bank: bank - (price - fromDaily) };
}

/** API-Antworten der Tageskisten (Directory ↔ Browser) */
export interface DailyInfo {
  /** alles zusammen (Tag + gespart) */
  balance: number;
  /** davon noch vom heutigen Tagesbudget */
  daily: number;
  /** davon gespart (Schnellverkauf), verfällt nicht */
  bank: number;
  budget: number;
  resetAt: number;
  /** Anzahl Items im Inventar */
  items: number;
  itemsMax: number;
  /** ◆ Trumpf: vergebene Exemplare je Waffe (Server-weit) */
  trumps: { skin: string; taken: number }[];
  /** 📖 Sammelalbum des Kontos (Kurzfassung) */
  album: AlbumSummary;
}
