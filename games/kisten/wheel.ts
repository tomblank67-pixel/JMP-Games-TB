/**
 * „Kistenrausch“ – Glücksrad (Items verwerten).
 * Man wirft Items aus dem Inventar ein; je höher ihr Gesamtwert, desto größer die Felder
 * für Mythisch/Legendär/Episch auf dem Rad. Der Rest ist ein Trostpreis.
 * Gewinne kommen aus der Drachen-Kiste (die wertvollsten Items).
 * Rein → Server (Directory würfelt) UND Browser (zeigt das Rad mit denselben Chancen).
 *
 * Erwartungswert ≈ 75 % vom Einsatz (Schnellverkauf bringt 90 %) → kein Münzen-Drucken,
 * aber die Chance auf einen großen Treffer.
 */
import { CONDITIONS, SHIMMER_CHANCE, SHIMMER_MULT, caseContents, dropValue, type CaseId } from "./items";

export const WHEEL_MIN_ITEMS = 2;
export const WHEEL_MAX_ITEMS = 30;
/** Mindest-Einsatz in Cent (sonst wäre der Trostpreis mehr wert als der Einsatz) */
export const WHEEL_MIN_STAKE = 300;
/** aus dieser Kiste kommen Mythisch/Legendär/Episch-Gewinne */
export const WHEEL_PRIZE_CASE: CaseId = "drache";
/** aus dieser Kiste kommt der Trostpreis (Standard) */
export const WHEEL_CONSOLATION_CASE: CaseId = "werkstatt";

/** Felder des Rads (Reihenfolge im Uhrzeigersinn ab 12 Uhr). rarity = gewonnene Seltenheit */
export const WHEEL_TIERS = [
  { rarity: 4, label: "★ Mythisch", share: 0.42, cap: 0.4 },
  { rarity: 3, label: "Legendär", share: 0.22, cap: 0.3 },
  { rarity: 2, label: "Episch", share: 0.08, cap: 0.25 },
] as const;

/** Durchschnittlicher Wert eines Items dieser Seltenheit in einer Kiste (inkl. Zustand + Schimmer) */
function avgValue(caseId: CaseId, rarity: number): number {
  const condMult = CONDITIONS.reduce((s, c) => s + c.weight * c.mult, 0);
  const shim = 1 - SHIMMER_CHANCE + SHIMMER_CHANCE * SHIMMER_MULT;
  const pool = caseContents(caseId)[rarity];
  // Abnutzung 0,2 = „Gebraucht“ → Zustandsfaktor 1; der Mittelwert der Zustände kommt über condMult
  const base = pool.reduce((s, sk) => s + dropValue(sk, 0.2, false), 0) / pool.length;
  return base * condMult * shim;
}

const AVG: Record<number, number> = Object.fromEntries(WHEEL_TIERS.map((t) => [t.rarity, avgValue(WHEEL_PRIZE_CASE, t.rarity)]));

/** Chancen je Feld (gleiche Reihenfolge wie WHEEL_TIERS) + Trostpreis; Summe = 1 */
export function wheelChances(stake: number): { tiers: number[]; consolation: number } {
  const v = Math.max(0, stake);
  const tiers = WHEEL_TIERS.map((t) => Math.min(t.cap, (t.share * v) / AVG[t.rarity]));
  return { tiers, consolation: Math.max(0, 1 - tiers.reduce((a, b) => a + b, 0)) };
}

/** Wo landet der Zeiger? r ∈ [0,1) → Seltenheit des Gewinns (0 = Trostpreis) */
export function wheelOutcome(stake: number, r: number): number {
  const { tiers } = wheelChances(stake);
  let acc = 0;
  for (let i = 0; i < tiers.length; i++) {
    acc += tiers[i];
    if (r < acc) return WHEEL_TIERS[i].rarity;
  }
  return 0;
}

/** Erwarteter Gewinnwert (für Tests) */
export function wheelExpected(stake: number): number {
  const { tiers, consolation } = wheelChances(stake);
  return tiers.reduce((s, p, i) => s + p * AVG[WHEEL_TIERS[i].rarity], 0) + consolation * avgValue(WHEEL_CONSOLATION_CASE, 0);
}
