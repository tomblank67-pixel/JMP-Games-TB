/**
 * „Letzte Karte“ – Client-UI.
 *
 * Phasen (aus der View):
 *   prep → Spielprinzip + Regeln, Zusatzkarten & Optionen (Host stellt ein), „Los“
 *   play → Mitspieler-Leiste, Tisch (Nachzieh-/Ablagestapel), Status + Bedenkzeit, eigene Hand
 *   done → wie play, aber gesperrt (Ergebnis zeigt der Rahmen)
 *
 * Keine Regeln hier: Was legbar ist, schickt der Server mit (`view.playable`).
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import {
  COLORS,
  COLOR_NAMES,
  EXTRAS,
  EXTRA_INFO,
  HAND_SIZE,
  TIMERS,
  buildDeck,
  cardLabel,
  type Card,
  type Color,
  type Kind,
  type Options,
} from "./rules";
import type { LogEntry, Move, View } from "./server";

const COLOR_VAR: Record<Color, string> = {
  orange: "var(--fun-2)",
  gruen: "var(--fun-4)",
  blau: "var(--fun-5)",
  lila: "var(--fun-6)",
};

const SYMBOL: Partial<Record<Kind, string>> = {
  skip: "⊘",
  rev: "⇄",
  plus2: "+2",
  wild: "✦",
  plus4: "+4",
  swap: "🔁",
  bomb: "💥",
  all1: "🎁",
  storm: "🌪️",
};

const CSS = `
.lk { display: grid; gap: var(--space-3); user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent; }
.lk button { touch-action: manipulation; }

/* ---------- Karte */
.lk-card { --cc: var(--accent); position: relative; aspect-ratio: 5 / 7; border-radius: 10px;
  background: var(--cc); border: 3px solid var(--surface); box-shadow: 0 2px 6px rgb(0 0 0 / .18);
  color: var(--on-accent); container-type: inline-size; overflow: hidden; display: grid; place-items: center;
  font-weight: 900; line-height: 1; text-shadow: 0 2px 0 rgb(0 0 0 / .22); padding: 0; font-family: inherit; }
.lk-card::before { content: ""; position: absolute; inset: 9% 11%; border-radius: 8px;
  border: 2px dashed color-mix(in srgb, var(--on-accent) 55%, transparent);
  background: color-mix(in srgb, var(--on-accent) 14%, transparent); }
.lk-mid { position: relative; font-size: 46cqw; }
.lk-mid.sym { font-size: 40cqw; }
.lk-corner { position: absolute; font-size: 20cqw; left: 7%; top: 4%; }
.lk-corner.b { left: auto; top: auto; right: 7%; bottom: 4%; transform: rotate(180deg); }
.lk-card.wild { background: var(--surface); color: var(--text); text-shadow: none;
  border-color: var(--border); }
.lk-card.wild::before { border: none; inset: 0;
  background: linear-gradient(135deg, var(--fun-2) 0 25%, var(--fun-4) 25% 50%, var(--fun-5) 50% 75%, var(--fun-6) 75%);
  -webkit-mask: linear-gradient(135deg, transparent 32%, #000 32% 68%, transparent 68%);
          mask: linear-gradient(135deg, transparent 32%, #000 32% 68%, transparent 68%); opacity: .9; }
.lk-card.wild .lk-mid { background: var(--surface); border-radius: 999px; padding: 10cqw 12cqw; }
.lk-card.back { background: repeating-linear-gradient(45deg, var(--accent) 0 8px,
  color-mix(in srgb, var(--accent) 70%, var(--surface)) 8px 16px); }
.lk-card.back::before { inset: 14%; border-style: solid; }
.lk-card.back .lk-mid { font-size: 30cqw; }

/* ---------- Mitspieler */
.lk-seats { display: flex; gap: var(--space-2); overflow-x: auto; scrollbar-width: none; padding: 2px 2px 4px; }
.lk-seats::-webkit-scrollbar { display: none; }
.lk-seat { flex: none; display: grid; gap: 2px; justify-items: center; min-width: 4.6rem; max-width: 7rem;
  padding: var(--space-2); border-radius: var(--radius); background: var(--glass); border: 2px solid transparent;
  box-shadow: var(--shadow); }
.lk-seat.turn { border-color: var(--accent); }
.lk-seat.me .lk-seat-name { color: var(--accent); }
.lk-seat-name { font-weight: 800; font-size: .85rem; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lk-seat-name .off { opacity: .5; }
.lk-seat-count { font-size: .85rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.lk-seat .badge.last { background: var(--warning); color: var(--on-accent); font-weight: 800; }
.lk-seat .btn { min-height: 36px; padding: 0 var(--space-2); font-size: .8rem; background: var(--danger);
  color: var(--on-accent); border-color: var(--danger); animation: lk-pulse .7s ease-in-out infinite alternate; }

/* ---------- Tisch */
.lk-table { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); align-items: center;
  justify-items: center; padding: var(--space-4); border-radius: var(--radius-lg); background: var(--ground);
  border: 4px solid var(--ground-edge); box-shadow: var(--shadow); }
.lk-pile { width: min(28vw, 112px); display: grid; gap: var(--space-1); justify-items: center; }
.lk-pile > .lk-card, .lk-pile > button { width: 100%; }
.lk-drawbtn { border: none; background: none; padding: 0; cursor: pointer; display: block; }
.lk-drawbtn:disabled { cursor: default; }
.lk-drawbtn:not(:disabled) .lk-card { animation: lk-bob 1s ease-in-out infinite alternate; }
.lk-pile-label { font-size: .8rem; font-weight: 700; color: var(--on-accent); text-shadow: 0 1px 2px rgb(0 0 0 / .4); }
.lk-discard { position: relative; width: 100%; aspect-ratio: 5 / 7; }
.lk-discard .lk-card { position: absolute; inset: 0; }
.lk-discard .top.fresh { animation: lk-land .35s cubic-bezier(.2, 1.3, .5, 1); }
.lk-colorring { position: absolute; inset: -8px; border-radius: 16px; border: 5px solid var(--cur);
  box-shadow: 0 0 14px var(--cur); pointer-events: none; }
.lk-dir { position: absolute; top: var(--space-2); left: 50%; transform: translateX(-50%); font-size: 1.3rem;
  color: var(--on-accent); text-shadow: 0 1px 2px rgb(0 0 0 / .4); }
.lk-pending { position: absolute; bottom: var(--space-2); left: 50%; transform: translateX(-50%);
  background: var(--danger); color: var(--on-accent); font-weight: 900; border-radius: 999px; padding: 2px var(--space-3); }

/* ---------- Status + Aktionen */
.lk-status { display: grid; gap: var(--space-2); padding: var(--space-3); }
.lk-status-text { font-weight: 800; text-align: center; }
.lk-status-text.mine { color: var(--accent); }
.lk-bar { height: .45rem; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.lk-bar > span { display: block; height: 100%; background: var(--success); transform-origin: left; }
.lk-bar.low > span { background: var(--danger); }
.lk-actions { display: grid; grid-template-columns: 1fr 1fr auto; gap: var(--space-2); }
.lk-actions .btn { padding: 0 var(--space-2); }
.lk-last { background: var(--warning); color: var(--on-accent); border-color: var(--warning); font-weight: 900; }
.lk-last.urgent { animation: lk-pulse .6s ease-in-out infinite alternate; }
.lk-log { display: grid; gap: 2px; font-size: .85rem; color: var(--muted); }
.lk-log > div:last-child { color: var(--text); font-weight: 600; }

/* ---------- Hand */
.lk-hand { display: grid; grid-template-columns: repeat(auto-fill, minmax(58px, 1fr)); gap: var(--space-2);
  padding: var(--space-3); }
.lk-hand .lk-card { cursor: pointer; transition: transform .12s, opacity .12s; }
.lk-hand.myturn .lk-card.no { opacity: .4; }
.lk-hand .lk-card.ok { transform: translateY(-4px); box-shadow: 0 0 0 3px var(--accent), 0 6px 12px rgb(0 0 0 / .2); }
.lk-hand .lk-card.drawn { box-shadow: 0 0 0 3px var(--warning), 0 6px 12px rgb(0 0 0 / .2); }
.lk-hand .lk-card:active { transform: scale(.95); }
.lk-hand-head { display: flex; justify-content: space-between; align-items: center; }

/* ---------- Vorbereitung */
.lk-rules ol { margin: 0; padding-left: 1.2rem; display: grid; gap: var(--space-2); }
.lk-rules p { margin: 0; }
.lk-rules h3 { margin: var(--space-2) 0 0; font-size: 1rem; }
.lk-opt { display: grid; grid-template-columns: 3rem 1fr auto; gap: var(--space-3); align-items: center; }
.lk-opt .lk-card { width: 3rem; }
.lk-opt strong { display: block; }
.lk-toggle { min-width: 4.5rem; }
.lk-toggle[aria-pressed="true"], .lk-seg .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent);
  border-color: var(--accent); }
.lk-seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.lk-preview { display: flex; gap: var(--space-2); justify-content: center; }
.lk-preview .lk-card { width: 3.4rem; }
.lk-preview .lk-card:nth-child(odd) { transform: rotate(-6deg); }
.lk-preview .lk-card:nth-child(even) { transform: rotate(5deg) translateY(4px); }

/* ---------- Auswahl-Fenster */
.lk-dialog { max-height: calc(100dvh - 2rem - env(safe-area-inset-top)); overflow-y: auto; overscroll-behavior: contain; }
.lk-colors { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
.lk-colors button { min-height: 5rem; border-radius: var(--radius); border: 3px solid var(--surface);
  color: var(--on-accent); font-weight: 900; font-size: 1.1rem; text-shadow: 0 1px 2px rgb(0 0 0 / .3); }

@keyframes lk-land { from { transform: translateY(-40px) scale(1.25) rotate(-12deg); opacity: .3; } to { transform: none; opacity: 1; } }
@keyframes lk-bob { from { transform: translateY(0); } to { transform: translateY(-5px); } }
@keyframes lk-pulse { from { transform: scale(1); } to { transform: scale(1.06); } }
@media (prefers-reduced-motion: reduce) {
  .lk-discard .top.fresh, .lk-drawbtn:not(:disabled) .lk-card, .lk-last.urgent, .lk-seat .btn { animation: none; }
}
`;

/** Eine Karte als Element (Button, wenn `onclick` gesetzt ist) */
function cardEl(card: Pick<Card, "c" | "k">, onclick?: () => void): HTMLElement {
  const sym = SYMBOL[card.k];
  const text = sym ?? card.k;
  const short = card.k === "storm" || card.k === "swap" || card.k === "bomb" || card.k === "all1" ? "" : text;
  const wild = card.c === "wild";
  const attrs: Record<string, unknown> = {
    class: `lk-card${wild ? " wild" : ""}`,
    style: wild ? "" : `--cc:${COLOR_VAR[card.c as Color]}`,
    "aria-label": cardLabel({ id: 0, ...card }),
  };
  const kids = [
    h("span", { class: "lk-corner" }, short),
    h("span", { class: `lk-mid${sym ? " sym" : ""}` }, text),
    h("span", { class: "lk-corner b" }, short),
  ];
  if (onclick) return h("button", { ...attrs, type: "button", onclick }, ...kids);
  return h("div", attrs, ...kids);
}

function backEl(label: string): HTMLElement {
  return h("div", { class: "lk-card back", "aria-hidden": "true" }, h("span", { class: "lk-mid" }, label));
}

/** Spielprinzip + Regeln (Vorbereitung und „?“-Fenster) */
function rulesEl(opts: Options, showExtras: boolean): HTMLElement {
  const deckSize = buildDeck(opts.extras).length;
  return h(
    "div",
    { class: "lk-rules stack" },
    h("p", null, h("strong", null, "Spielprinzip: "), "Werde als Erstes alle deine Handkarten los!"),
    h(
      "ol",
      null,
      h("li", null, `Jeder bekommt ${HAND_SIZE} Karten, eine Zahlenkarte wird aufgedeckt. Wer anfängt, entscheidet das Los.`),
      h("li", null, "Wer dran ist, legt eine Karte, die in ", h("strong", null, "Farbe"), " oder ", h("strong", null, "Zahl/Symbol"), " zur obersten Karte passt. Farbwahl-Karten passen immer."),
      h("li", null, "Kannst oder willst du nicht legen, tipp auf den Stapel und ziehe eine Karte. Passt sie, darfst du sie sofort legen – sonst ist der Nächste dran."),
      h("li", null, h("strong", null, "⊘ Aussetzen: "), "der Nächste ist übersprungen. ", h("strong", null, "⇄ Richtungswechsel: "), "die Reihenfolge dreht sich um (zu zweit: wie Aussetzen)."),
      h("li", null, h("strong", null, "+2: "), "der Nächste zieht 2. ", h("strong", null, "✦ Farbwahl: "), "du bestimmst die neue Farbe. ", h("strong", null, "+4: "), "Farbwahl und der Nächste zieht 4."),
      h(
        "li",
        null,
        opts.stack
          ? "Strafen weitergeben ist an: Auf +2 darfst du +2 oder +4 legen, auf +4 nur +4 – die Strafe wächst. Wer nicht weitergibt, zieht alles und setzt aus."
          : "Strafen weitergeben ist aus: Wer +2/+4 abbekommt, zieht sofort und setzt aus.",
      ),
      h("li", null, h("strong", null, "Letzte Karte! "), "Hast du nur noch 2 Karten, tipp auf „Letzte Karte!“, bevor du legst. Vergessen? Bis zum nächsten Zug kann dich jeder mit „Erwischt!“ erwischen – dann ziehst du 2. Nachholen geht, solange dich keiner erwischt hat."),
      opts.timer > 0 && h("li", null, `Bedenkzeit: ${opts.timer} Sekunden pro Zug. Läuft sie ab, wird automatisch gezogen.`),
      h("li", null, "Wer zuerst keine Karten mehr hat, gewinnt die Runde."),
    ),
    showExtras &&
      opts.extras.length > 0 &&
      h(
        "div",
        { class: "stack" },
        h("h3", null, "Zusatzkarten in diesem Spiel"),
        opts.extras.map((e) => h("p", null, `${EXTRA_INFO[e].icon} `, h("strong", null, `${EXTRA_INFO[e].name}: `), EXTRA_INFO[e].text)),
      ),
    h("p", { class: "small muted" }, `Im Spiel: ${deckSize} Karten in den Farben ${COLORS.map((c) => COLOR_NAMES[c]).join(", ")}.`),
  );
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("letzte-karte", CSS);

  let state: GameUIState<View> | null = null;
  let shownPhase = "";
  let clockOffset = 0;
  let lastSeq = -1;
  let lastTopId = -1;
  let wasMyTurn = false;
  let timerIv = 0;
  let closeDialog: (() => void) | null = null;

  const container = h("div", { class: "lk" });
  root.append(container);
  const nameOf = (id: string, players: PublicPlayer[]) => players.find((p) => p.id === id)?.name ?? "?";

  function dialog(content: HTMLElement) {
    closeDialog?.();
    const close = modal(h("div", { class: "card lk-dialog" }, content));
    closeDialog = () => {
      close();
      closeDialog = null;
    };
  }

  function showRules() {
    if (!state) return;
    dialog(
      h(
        "div",
        { class: "stack" },
        h("h2", { class: "h2" }, "🃏 So geht's"),
        rulesEl(state.view.options, true),
        h("button", { class: "btn btn-primary", type: "button", onclick: () => closeDialog?.() }, "Verstanden"),
      ),
    );
  }

  // ================================================================ Vorbereitung

  const prep = (() => {
    const stackBtns = [true, false].map((value) =>
      h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "stack", value }) }, value ? "An" : "Aus"),
    );
    const timerBtns = TIMERS.map((value) =>
      h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "timer", value }) }, value ? `${value} s` : "Aus"),
    );
    const extraBtns = new Map<string, HTMLButtonElement>();
    const extraRows = EXTRAS.map((e) => {
      const info = EXTRA_INFO[e];
      const btn = h("button", { class: "btn btn-small lk-toggle", type: "button" }, "Aus");
      btn.onclick = () => api.sendMove({ type: "extra", extra: e, value: btn.getAttribute("aria-pressed") !== "true" });
      extraBtns.set(e, btn);
      const sample = cardEl({ c: e === "storm" ? "wild" : COLORS[EXTRAS.indexOf(e) % COLORS.length], k: e });
      return h("div", { class: "lk-opt" }, sample, h("div", null, h("strong", null, info.name), h("span", { class: "small muted" }, info.text)), btn);
    });
    const rulesBox = h("div");
    const goBtn = h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "go" }) }, "🃏 Karten austeilen");
    const waitText = h("p", { class: "muted center" });
    const optsHint = h("p", { class: "small muted" });

    const el = h(
      "div",
      { class: "stack" },
      h(
        "section",
        { class: "card stack" },
        h(
          "div",
          { class: "lk-preview" },
          cardEl({ c: "orange", k: "7" }),
          cardEl({ c: "gruen", k: "skip" }),
          cardEl({ c: "wild", k: "plus4" }),
          cardEl({ c: "blau", k: "rev" }),
          cardEl({ c: "lila", k: "plus2" }),
        ),
        h("h2", { class: "h2 center" }, "Letzte Karte"),
        rulesBox,
      ),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "label" }, "Zusatzkarten"),
        optsHint,
        extraRows,
      ),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "label" }, "Strafen weitergeben (+2 auf +2, +4 auf +4)"),
        h("div", { class: "lk-seg", style: "grid-template-columns: 1fr 1fr" }, stackBtns),
        h("p", { class: "label" }, "Bedenkzeit pro Zug"),
        h("div", { class: "lk-seg" }, timerBtns),
      ),
      goBtn,
      waitText,
    );

    function update(s: GameUIState<View>) {
      const v = s.view;
      const host = v.hostId === s.you;
      replace(rulesBox, rulesEl(v.options, false));
      stackBtns.forEach((b, i) => {
        b.setAttribute("aria-pressed", String(v.options.stack === (i === 0)));
        b.disabled = !host;
      });
      timerBtns.forEach((b, i) => {
        b.setAttribute("aria-pressed", String(v.options.timer === TIMERS[i]));
        b.disabled = !host;
      });
      for (const [e, b] of extraBtns) {
        const on = v.options.extras.includes(e as (typeof EXTRAS)[number]);
        b.setAttribute("aria-pressed", String(on));
        b.textContent = on ? "An" : "Aus";
        b.disabled = !host;
      }
      optsHint.textContent = host
        ? "Misch Extra-Karten in den Stapel – für mehr Chaos."
        : "Der Host wählt, welche Extra-Karten mitspielen.";
      goBtn.hidden = !host;
      waitText.textContent = host
        ? `${s.players.length} Spieler sind dabei – du teilst aus.`
        : `Warte, bis ${nameOf(v.hostId ?? "", s.players)} austeilt …`;
    }
    return { el, update };
  })();

  // ================================================================ Partie

  const seatsEl = h("div", { class: "lk-seats" });
  const drawBtn = h("button", { class: "lk-drawbtn", type: "button", "aria-label": "Karte ziehen", onclick: () => onDraw() });
  const drawLabel = h("span", { class: "lk-pile-label" });
  const discardEl = h("div", { class: "lk-discard" });
  const colorLabel = h("span", { class: "lk-pile-label" });
  const dirEl = h("div", { class: "lk-dir", "aria-hidden": "true" });
  const pendingEl = h("div", { class: "lk-pending" });
  const table = h(
    "section",
    { class: "lk-table" },
    h("div", { class: "lk-pile" }, drawBtn, drawLabel),
    h("div", { class: "lk-pile" }, discardEl, colorLabel),
    dirEl,
    pendingEl,
  );
  const statusText = h("div", { class: "lk-status-text" });
  const bar = h("div", { class: "lk-bar" }, h("span"));
  const actionBtn = h("button", { class: "btn", type: "button", onclick: () => onDraw() });
  const lastBtn = h("button", { class: "btn lk-last", type: "button", onclick: () => api.sendMove({ type: "last" }) }, "☝️ Letzte Karte!");
  const helpBtn = h("button", { class: "btn", type: "button", "aria-label": "Regeln", onclick: () => showRules() }, "❔");
  const logEl = h("div", { class: "lk-log", "aria-live": "polite" });
  const handEl = h("div", { class: "lk-hand" });
  const handCount = h("span", { class: "small muted" });
  const playEl = h(
    "div",
    { class: "lk" },
    seatsEl,
    table,
    h("section", { class: "card lk-status" }, statusText, bar, h("div", { class: "lk-actions" }, actionBtn, lastBtn, helpBtn), logEl),
    h("section", { class: "card" }, h("div", { class: "lk-hand-head", style: "padding: var(--space-2) var(--space-3) 0" }, h("span", { class: "label" }, "Deine Karten"), handCount), handEl),
  );

  function onDraw() {
    const v = state?.view;
    if (!v || !isMyTurn()) return;
    if (v.drawn !== null) api.sendMove({ type: "pass" });
    else api.sendMove({ type: "draw" });
  }

  const isMyTurn = () => !!state && state.phase === "playing" && state.view.phase === "play" && state.view.turn === state.you;

  function onCard(card: Card) {
    const s = state;
    if (!s || !isMyTurn()) return;
    const v = s.view;
    if (!v.playable.includes(card.id)) {
      api.toast(v.pending > 0 ? `Leg +2/+4 drauf oder nimm ${v.pending} Karten` : "Die passt nicht");
      return;
    }
    const others = v.seats.filter((x) => x.id !== s.you);
    if (card.c === "wild") {
      pickColor((color) => api.sendMove({ type: "play", card: card.id, color }));
      return;
    }
    if (card.k === "swap" && others.length > 1 && v.hand.length > 1) {
      dialog(
        h(
          "div",
          { class: "stack" },
          h("h2", { class: "h2" }, "🔁 Mit wem tauschst du?"),
          others.map((o) =>
            h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: () => {
                  closeDialog?.();
                  api.sendMove({ type: "play", card: card.id, target: o.id });
                },
              },
              `${nameOf(o.id, s.players)} – ${o.count} ${o.count === 1 ? "Karte" : "Karten"}`,
            ),
          ),
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => closeDialog?.() }, "Abbrechen"),
        ),
      );
      return;
    }
    api.sendMove({ type: "play", card: card.id });
  }

  function pickColor(done: (c: Color) => void) {
    dialog(
      h(
        "div",
        { class: "stack" },
        h("h2", { class: "h2" }, "Welche Farbe?"),
        h(
          "div",
          { class: "lk-colors" },
          COLORS.map((c) =>
            h(
              "button",
              {
                type: "button",
                style: `background:${COLOR_VAR[c]}`,
                onclick: () => {
                  closeDialog?.();
                  done(c);
                },
              },
              COLOR_NAMES[c],
            ),
          ),
        ),
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => closeDialog?.() }, "Abbrechen"),
      ),
    );
  }

  function logText(e: LogEntry, players: PublicPlayer[], you: string): string {
    const n = (id: string | undefined) => (id === you ? "Du" : nameOf(id ?? "", players));
    const p = n(e.p);
    switch (e.t) {
      case "start":
        return `Los geht's! ${p} ${e.p === you ? "fängst" : "fängt"} an.`;
      case "play": {
        let t = `${p}: ${e.card ? cardLabel(e.card) : "Karte"}`;
        if (e.color) t += ` → ${COLOR_NAMES[e.color]}`;
        if (e.target) t += ` – tauscht mit ${n(e.target) === "Du" ? "dir" : n(e.target)}`;
        if (e.count) t += ` (+${e.count} ${e.count === 1 ? "Karte" : "Karten"} mit abgeworfen)`;
        return t;
      }
      case "draw":
        return e.count ? `${p} ${e.p === you ? "ziehst" : "zieht"} eine Karte` : `${p}: Stapel leer`;
      case "penalty":
        return `${p} ${e.p === you ? "ziehst" : "zieht"} ${e.count} Strafkarten 😬`;
      case "pass":
        return `${p} passt`;
      case "last":
        return `${p}: „Letzte Karte!“ ☝️`;
      case "caught":
        return `${p} ${e.p === you ? "erwischst" : "erwischt"} ${n(e.target) === "Du" ? "dich" : n(e.target)} – +${e.count}!`;
      case "timeout":
        return `⏰ Zeit um für ${n(e.p) === "Du" ? "dich" : p}`;
      case "win":
        return `🏆 ${p} ${e.p === you ? "hast" : "hat"} gewonnen!`;
    }
  }

  function tickTimer() {
    const v = state?.view;
    const fill = bar.firstElementChild as HTMLElement;
    if (!v || v.deadline === null || v.phase !== "play" || state?.phase !== "playing") {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const total = v.options.timer * 1000;
    const left = Math.max(0, v.deadline - (Date.now() + clockOffset));
    fill.style.transform = `scaleX(${total ? left / total : 0})`;
    bar.classList.toggle("low", left < 10_000);
  }

  function updatePlay(s: GameUIState<View>) {
    const v = s.view;
    const playing = s.phase === "playing" && v.phase === "play";
    const mine = isMyTurn();

    // Mitspieler
    replace(
      seatsEl,
      v.seats.map((seat) => {
        const p = s.players.find((x) => x.id === seat.id);
        const me = seat.id === s.you;
        return h(
          "div",
          { class: `lk-seat${seat.id === v.turn ? " turn" : ""}${me ? " me" : ""}` },
          h("span", { class: "lk-seat-name" }, me ? "Du" : (p?.name ?? "?"), p && !p.connected ? h("span", { class: "off" }, " 💤") : null),
          h("span", { class: "lk-seat-count" }, `🂠 ${seat.count}`),
          seat.called && seat.count <= 2 && h("span", { class: "badge last" }, "Letzte!"),
          seat.exposed &&
            !me &&
            playing &&
            h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "catch", target: seat.id }) }, "Erwischt!"),
        );
      }),
    );
    seatsEl.querySelector(".turn")?.scrollIntoView({ block: "nearest", inline: "nearest" });

    // Tisch
    replace(drawBtn, backEl(String(v.drawCount)));
    drawBtn.disabled = !mine;
    drawLabel.textContent = mine ? (v.pending > 0 ? `${v.pending} nehmen` : v.drawn !== null ? "" : "Ziehen") : "Stapel";
    if (v.top) {
      const topCard = cardEl(v.top);
      topCard.classList.add("top");
      if (v.top.id !== lastTopId && lastTopId !== -1) topCard.classList.add("fresh");
      lastTopId = v.top.id;
      const ring = h("div", { class: "lk-colorring", style: `--cur:${COLOR_VAR[v.color]}` });
      replace(discardEl, topCard, ring);
    }
    colorLabel.textContent = `Farbe: ${COLOR_NAMES[v.color]}`;
    dirEl.textContent = v.dir === 1 ? "↻" : "↺";
    pendingEl.hidden = v.pending === 0;
    pendingEl.textContent = `+${v.pending} offen`;

    // Status
    const turnName = v.turn ? nameOf(v.turn, s.players) : "";
    statusText.classList.toggle("mine", mine);
    statusText.textContent = !playing
      ? v.winner === s.you
        ? "🏆 Du hast gewonnen!"
        : v.winner
          ? `🏆 ${nameOf(v.winner, s.players)} hat gewonnen`
          : "Runde vorbei"
      : mine
        ? v.pending > 0
          ? `Du bist dran – leg +2/+4 drauf oder nimm ${v.pending}`
          : v.drawn !== null
            ? "Gezogene Karte legen oder weiter?"
            : "Du bist dran!"
        : `${turnName} ist dran …`;

    actionBtn.disabled = !mine;
    actionBtn.className = `btn${mine ? " btn-primary" : ""}`;
    actionBtn.textContent = mine && v.drawn !== null ? "Weiter ➜" : mine && v.pending > 0 ? `${v.pending} nehmen` : "Ziehen";

    const meSeat = v.seats.find((x) => x.id === s.you);
    const canCall = playing && !!meSeat && ((meSeat.count === 2 && !meSeat.called) || meSeat.exposed);
    lastBtn.disabled = !canCall;
    lastBtn.classList.toggle("urgent", canCall && (mine || !!meSeat?.exposed));

    replace(
      logEl,
      v.log.slice(-3).map((e) => h("div", null, logText(e, s.players, s.you))),
    );

    // Hand
    handEl.classList.toggle("myturn", mine);
    handCount.textContent = `${v.hand.length} ${v.hand.length === 1 ? "Karte" : "Karten"}`;
    replace(
      handEl,
      v.hand.map((c) => {
        const el = cardEl(c, () => onCard(c));
        if (mine) el.classList.add(v.playable.includes(c.id) ? "ok" : "no");
        if (c.id === v.drawn) el.classList.add("drawn");
        if (!playing) (el as HTMLButtonElement).disabled = true;
        return el;
      }),
    );

    // Neue Ereignisse: Meldungen + Vibration
    const fresh = v.log.filter((e) => e.n > lastSeq);
    if (lastSeq >= 0) {
      for (const e of fresh) {
        if (e.t === "caught" && e.target === s.you) api.toast(`Erwischt! ${nameOf(e.p, s.players)} hat's gesehen – +${e.count}`);
        if (e.t === "penalty" && e.p === s.you) navigator.vibrate?.([30, 40, 30]);
      }
    }
    lastSeq = v.log.length ? v.log[v.log.length - 1].n : lastSeq;
    if (mine && !wasMyTurn) navigator.vibrate?.(60);
    if (!mine && wasMyTurn) closeDialog?.(); // z. B. Farbwahl offen, Zeit abgelaufen
    wasMyTurn = mine;
    tickTimer();
  }

  // ================================================================ Rahmen

  return {
    update(s) {
      state = s;
      clockOffset = s.view.serverNow - Date.now();
      const phase = s.view.phase === "prep" ? "prep" : "play";
      if (phase !== shownPhase) {
        shownPhase = phase;
        closeDialog?.();
        if (phase === "prep") {
          replace(container, prep.el);
        } else {
          lastSeq = -1;
          lastTopId = -1;
          replace(container, playEl);
          window.scrollTo({ top: 0 });
          clearInterval(timerIv);
          timerIv = window.setInterval(tickTimer, 250);
        }
      }
      if (phase === "prep") prep.update(s);
      else updatePlay(s);
    },
    destroy() {
      clearInterval(timerIv);
      closeDialog?.();
    },
  };
});
