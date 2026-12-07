/**
 * VORLAGE-SPIEL „Wer klickt zuerst“ – Server-Logik.
 *
 * Regeln: Wer zuerst TARGET-mal klickt, gewinnt.
 * Zur Demonstration von „Sicht pro Spieler“: Du siehst deinen eigenen
 * Zählerstand exakt, von den Gegnern nur einen groben Fortschritt (in Vierteln).
 *
 * Kopiere diesen Ordner als Startpunkt für ein neues Spiel.
 */
import { defineGame } from "../types";

export const TARGET = 15;

/** Geheimer, vollständiger Zustand – verlässt nie den Server. */
export interface State {
  clicks: Record<string, number>;
  winner: string | null;
}

/** Ein Zug vom Client. */
export interface Move {
  type: "click";
}

/** Was EIN Spieler zu sehen bekommt. */
export interface View {
  target: number;
  myClicks: number;
  /** Gegner: nur grober Fortschritt 0–4 (Viertel), nicht der genaue Stand */
  opponents: { id: string; quarters: number }[];
  winner: string | null;
}

export default defineGame<State, Move, View>({
  meta: {
    id: "_vorlage",
    name: "Wer klickt zuerst",
    description: `Testspiel: Wer zuerst ${TARGET}-mal tippt, gewinnt.`,
    icon: "👆",
    minPlayers: 2,
    maxPlayers: 4,
    // Nur Vorlage + Testspiel für scripts/smoke-test.mjs → nicht in der Spieleliste.
    // ⚠ Beim Kopieren für ein neues Spiel diese Zeile LÖSCHEN, sonst ist es unsichtbar!
    hidden: true,
  },

  setup(ctx) {
    const clicks: Record<string, number> = {};
    for (const p of ctx.players) clicks[p.id] = 0;
    return { clicks, winner: null };
  },

  validateMove(state, playerId, move) {
    // 1. Form prüfen – `move` kommt ungeprüft aus dem Netz
    if (typeof move !== "object" || move === null || (move as Move).type !== "click") {
      return "Unbekannter Zug";
    }
    // 2. Regeln prüfen
    if (state.winner) return "Das Spiel ist schon vorbei";
    if (!(playerId in state.clicks)) return "Du spielst nicht mit";
    return null;
  },

  applyMove(state, playerId) {
    state.clicks[playerId] = (state.clicks[playerId] ?? 0) + 1;
    if (state.clicks[playerId] >= TARGET) state.winner = playerId;
    return state;
  },

  getView(state, playerId) {
    return {
      target: TARGET,
      myClicks: state.clicks[playerId] ?? 0,
      opponents: Object.entries(state.clicks)
        .filter(([id]) => id !== playerId)
        .map(([id, n]) => ({ id, quarters: Math.floor((n / TARGET) * 4) })),
      winner: state.winner,
    };
  },

  getResult(state, ctx) {
    if (!state.winner) return null;
    const name = ctx.players.find((p) => p.id === state.winner)?.name ?? "?";
    return { winners: [state.winner], message: `${name} war am schnellsten!` };
  },
});
