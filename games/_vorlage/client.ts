/**
 * VORLAGE-SPIEL „Wer klickt zuerst“ – Client-UI.
 *
 * Bekommt nur die eigene Sicht (View) vom Server und schickt Züge (Move).
 * Keine Regeln hier – der Server entscheidet.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import type { Move, View } from "./server";

const CSS = `
.vorlage { display: grid; gap: var(--space-4); }
.vorlage-btn {
  min-height: 40vh; font-size: 2rem; font-weight: 800;
  border-radius: var(--radius-lg); border: none; color: var(--on-accent);
  background: var(--accent); touch-action: manipulation; user-select: none;
  -webkit-user-select: none; transition: transform .05s;
}
.vorlage-btn:active { transform: scale(.97); }
.vorlage-btn:disabled { background: var(--surface-2); color: var(--muted); }
.vorlage-row { display: grid; grid-template-columns: 7rem 1fr auto; gap: var(--space-2); align-items: center; }
.vorlage-bar { height: .75rem; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.vorlage-bar > span { display: block; height: 100%; background: var(--accent); transition: width .2s; }
`;

export default defineClient<View, Move>((root, api) => {
  injectStyle("vorlage", CSS);

  const button = h(
    "button",
    { class: "vorlage-btn", type: "button", onclick: () => api.sendMove({ type: "click" }) },
    "TIPP!",
  );
  const progress = h("div", { class: "card stack" });
  root.append(h("div", { class: "vorlage" }, button, progress));

  return {
    update({ view, players, you }) {
      const name = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
      button.disabled = view.winner !== null;
      button.textContent = view.winner ? "Vorbei" : `TIPP! (${view.myClicks}/${view.target})`;

      const bar = (pct: number) => h("div", { class: "vorlage-bar" }, h("span", { style: `width:${pct}%` }));
      replace(
        progress,
        h(
          "div",
          { class: "vorlage-row" },
          h("strong", null, name(you)),
          bar((view.myClicks / view.target) * 100),
          h("span", null, String(view.myClicks)),
        ),
        view.opponents.map((o) =>
          h(
            "div",
            { class: "vorlage-row" },
            h("span", null, name(o.id)),
            bar(o.quarters * 25),
            // Genauen Stand der Gegner kennen wir nicht – der Server verrät ihn nicht.
            h("span", { class: "muted" }, "?"),
          ),
        ),
      );
    },
  };
});
