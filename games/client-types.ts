/**
 * CLIENT-INTERFACE, das jede Spiel-UI (games/<id>/client.ts) implementiert.
 *
 * Die UI bekommt nur die Sicht (V), die der Server per `getView` für diesen
 * Spieler berechnet hat, und schickt Züge (M) über `api.sendMove`.
 * Die UI entscheidet NIE selbst über Regeln – der Server prüft jeden Zug.
 */
import type { GameResult } from "./types";
import type { PublicPlayer, RoomPhase } from "../shared/protocol";

export interface GameUIState<V> {
  /** Deine Sicht auf das Spiel (Ergebnis von getView) */
  view: V;
  /** Deine öffentliche Spieler-ID */
  you: string;
  players: PublicPlayer[];
  phase: RoomPhase; // "playing" oder "finished"
  result: GameResult | null;
}

export interface GameUIApi<M> {
  /** Zug an den Server senden. Ungültige Züge beantwortet der Server mit einer Fehlermeldung. */
  sendMove(move: M): void;
  /** Kurze Meldung unten einblenden. */
  toast(message: string): void;
  /** URL einer Datei, die das Spiel per `getAsset` ausliefert (siehe games/types.ts). */
  assetUrl(key: string): string;
  /**
   * Echtzeit-Daten an Mitspieler schicken (an `to` oder alle anderen), z. B. Ballposition.
   * Wird NICHT gespeichert und nicht geprüft – nur für flüchtige Daten, nie für Spielstände.
   * Max. ~4 KB (RELAY_MAX_BYTES). Empfang über `GameUI.relay`.
   */
  relay(data: unknown, to?: string): void;
}

export interface GameUI<V> {
  /** Wird bei jeder Zustandsänderung mit dem neuen Stand aufgerufen. */
  update(state: GameUIState<V>): void;
  /** Aufräumen (Timer, Event-Listener), wenn der Spieler den Raum verlässt. */
  destroy?(): void;
  /** Echtzeit-Daten eines Mitspielers (gesendet per `api.relay`). Ungeprüft! */
  relay?(from: string, data: unknown): void;
}

/**
 * Eine Spiel-UI ist eine Funktion, die in `root` rendert.
 * Sie wird einmal pro Partie erzeugt, `update` dann bei jeder Änderung aufgerufen.
 */
export type GameUIFactory<V, M> = (root: HTMLElement, api: GameUIApi<M>) => GameUI<V>;

/** Hilfsfunktion für Typinferenz: `export default defineClient<View, Move>((root, api) => ...)` */
export function defineClient<V, M>(factory: GameUIFactory<V, M>): GameUIFactory<V, M> {
  return factory;
}
