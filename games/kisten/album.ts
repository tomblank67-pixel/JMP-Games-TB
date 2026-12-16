/**
 * „Kistenrausch“ – 📖 Sammelalbum: welche Skins ein Konto schon einmal besessen hat.
 *
 * Gezählt wird jeder Skin, der je ins Inventar kam (Tageskiste, Glücksrad, Duell-Gewinn) –
 * Verkaufen nimmt ihn NICHT wieder aus dem Album. Gespeichert im Directory (Tabelle `kisten_album`).
 *
 * Eine Kiste ist „komplett“, wenn alle ihre Skins Standard … Legendär gesammelt sind; dafür gibt es
 * EINMAL Münzen aufs Sparkonto (abholen im Album). ★ Mythisch und ◆ Trumpf sind Bonus-Seiten
 * (zählen nicht zur Pflicht – sonst wäre keine Kiste je komplett).
 * Alle Kisten komplett → noch einmal ein großer Bonus („Meistersammler“).
 *
 * Rein (kein DOM, kein Zufall, keine Zeit) → Server UND Browser.
 */
import { CASES, SKINS, caseById, type CaseId, type Skin } from "./items";

/** Schlüssel für die Belohnung „alle Kisten komplett“ */
export const ALBUM_ALL = "*";
/** Belohnung für alle Kisten zusammen (Cent) = 5.000 🪙 */
export const ALBUM_ALL_BONUS = 500_000;
/** Belohnung je Kiste: Vielfaches des Kistenpreises (Werkstatt 150 🪙 … Drache 1.500 🪙) */
export const ALBUM_BONUS_FACTOR = 150;

export const albumBonus = (id: string): number => (id === ALBUM_ALL ? ALBUM_ALL_BONUS : (caseById(id)?.price ?? 0) * ALBUM_BONUS_FACTOR);

/** Pflicht-Seite einer Kiste: alle Skins Standard … Legendär */
export function albumSet(id: CaseId): Skin[] {
  return SKINS.filter((s) => s.case === id && s.rarity <= 3);
}
/** Bonus-Seite: ★ Mythisch einer Kiste */
export function mythicSet(id: CaseId): Skin[] {
  return SKINS.filter((s) => s.case === id && s.rarity === 4);
}
/** Pflicht-Skins über alle Kisten */
export const ALBUM_TOTAL = CASES.reduce((n, c) => n + albumSet(c.id).length, 0);
export const MYTHIC_TOTAL = CASES.reduce((n, c) => n + mythicSet(c.id).length, 0);

/** Kurzfassung fürs Konto (steckt in jeder /api/me/kisten-Antwort) */
export interface AlbumSummary {
  /** gesammelte Pflicht-Skins je Kiste */
  have: Record<string, number>;
  /** gesammelte ★ Mythisch-Skins je Kiste */
  mythic: Record<string, number>;
  /** gesammelte ◆ Trumpfwaffen */
  trumps: number;
  /** schon abgeholte Belohnungen (Kisten-IDs, ALBUM_ALL) */
  claimed: string[];
}

export function summarize(skinIds: Iterable<string>, claimed: string[]): AlbumSummary {
  const have: Record<string, number> = {};
  const mythic: Record<string, number> = {};
  let trumps = 0;
  const seen = new Set<string>();
  const byId = new Map(SKINS.map((s) => [s.id, s]));
  for (const id of skinIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const s = byId.get(id);
    if (!s) continue;
    if (s.rarity === 5) trumps++;
    else if (s.rarity === 4) mythic[s.case] = (mythic[s.case] ?? 0) + 1;
    else have[s.case] = (have[s.case] ?? 0) + 1;
  }
  return { have, mythic, trumps, claimed: [...claimed] };
}

export const caseComplete = (a: AlbumSummary, id: CaseId): boolean => (a.have[id] ?? 0) >= albumSet(id).length;
export const allComplete = (a: AlbumSummary): boolean => CASES.every((c) => caseComplete(a, c.id));
export const albumHave = (a: AlbumSummary): number => CASES.reduce((n, c) => n + Math.min(a.have[c.id] ?? 0, albumSet(c.id).length), 0);

/** Belohnungen, die jetzt abgeholt werden können */
export function claimable(a: AlbumSummary): string[] {
  const out: string[] = CASES.filter((c) => caseComplete(a, c.id) && !a.claimed.includes(c.id)).map((c) => c.id);
  if (allComplete(a) && !a.claimed.includes(ALBUM_ALL)) out.push(ALBUM_ALL);
  return out;
}

/** Darf diese Belohnung abgeholt werden? (Server prüft damit) */
export function canClaim(a: AlbumSummary, id: string): boolean {
  if (a.claimed.includes(id)) return false;
  if (id === ALBUM_ALL) return allComplete(a);
  const c = caseById(id);
  return !!c && caseComplete(a, c.id);
}
