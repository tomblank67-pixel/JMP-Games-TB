/**
 * Schach – Client-UI: Modus-Auswahl, Spielerleisten, Brett, Status, Zugliste, Aktionen.
 *
 * Layout (Handy zuerst, von oben nach unten):
 *   Gegner-Leiste (Name, geschlagene Figuren, Materialvorteil)
 *   Brett (volle Breite)
 *   eigene Leiste
 *   Status (wer ist dran, Schach, Angebote mit Annehmen/Ablehnen)
 *   Zugliste als waagerechte Pillen-Leiste
 *   Aktionsleiste unten in Daumen-Reichweite: Zurück · Remis · Aufgeben · Drehen · Ton · Mehr
 *
 * Die Stellung kommt als UCI-Zugliste vom Server und wird mit ./engine.ts nachgespielt.
 * Eigene Züge erscheinen sofort (optimistisch); antwortet der Server nicht passend,
 * springt das Brett auf den Server-Stand zurück. Im Bot-Modus rechnet dieser Browser
 * die Bot-Züge (./bot.ts) und schickt sie – der Server prüft sie wie jeden anderen Zug.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import type { ColorChoice, Config, Level, Mode, Move, Side, View } from "./server";
import { PIECE_POINTS, SQUARES, colorOf, moveToUci, replay, typeOf, type Game, type MoveRecord } from "./engine";
import { createThinker } from "./bot";
import { Board } from "./client-board";
import { gradientDefs, pieceSvg } from "./client-pieces";
import { Sfx } from "./client-sound";

// ------------------------------------------------------------------ Themen & Einstellungen

type ThemeId = "holz" | "smaragd" | "neon" | "wiese";
const THEMES: { id: ThemeId; name: string }[] = [
  { id: "holz", name: "Edles Holz" },
  { id: "smaragd", name: "Smaragd" },
  { id: "neon", name: "Nacht & Neon" },
  { id: "wiese", name: "Wiese" },
];

const LEVEL_LABEL: Record<Level, string> = { easy: "😌 Entspannt", medium: "🙂 Mittel", hard: "😈 Stark" };

function load(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* privater Modus o. ä. */
  }
}

const CSS = `
.schach { display: grid; gap: var(--space-2); max-width: min(100%, max(300px, calc(100dvh - 290px))); margin: 0 auto;
  --schach-w1: white;
  --schach-w2: color-mix(in oklab, var(--fun-2) 24%, color-mix(in oklab, var(--fun-3) 16%, white));
  --schach-wl: color-mix(in oklab, var(--fun-2) 24%, black);
  --schach-b1: color-mix(in oklab, var(--fun-5) 14%, color-mix(in oklab, white 36%, black));
  --schach-b2: color-mix(in oklab, var(--fun-6) 6%, black);
  --schach-bl: black;
  --schach-bd: color-mix(in oklab, white 80%, black);
  --schach-piece-shadow: drop-shadow(0 2.5px 1.5px color-mix(in srgb, black 42%, transparent));
  --schach-piece-shadow-lift: drop-shadow(0 12px 7px color-mix(in srgb, black 32%, transparent));
  --schach-dot: color-mix(in srgb, black 26%, transparent);
  --schach-hover: var(--fun-4);
}
.schach-t-holz {
  --schach-light: color-mix(in oklab, var(--fun-3) 20%, color-mix(in oklab, var(--fun-2) 16%, white));
  --schach-dark: color-mix(in oklab, var(--fun-2) 60%, black);
  --schach-frame: linear-gradient(135deg, color-mix(in oklab, var(--fun-2) 40%, black), color-mix(in oklab, var(--fun-2) 24%, black));
  --schach-frame-edge: color-mix(in oklab, var(--fun-2) 14%, black);
  --schach-grain: repeating-linear-gradient(96deg, color-mix(in srgb, white 14%, transparent) 0 1px, transparent 1px 5px, color-mix(in srgb, black 10%, transparent) 5px 6px, transparent 6px 13px);
  --schach-last: color-mix(in srgb, var(--fun-3) 48%, transparent);
  --schach-sel: color-mix(in srgb, var(--fun-4) 48%, transparent);
}
.schach-t-smaragd {
  --schach-light: color-mix(in oklab, var(--fun-4) 14%, color-mix(in oklab, var(--fun-3) 6%, white));
  --schach-dark: color-mix(in oklab, color-mix(in oklab, var(--fun-4) 65%, var(--fun-5)) 56%, black);
  --schach-frame: linear-gradient(135deg, color-mix(in oklab, var(--fun-4) 24%, black), color-mix(in oklab, var(--fun-5) 16%, black));
  --schach-frame-edge: color-mix(in oklab, var(--fun-4) 10%, black);
  --schach-grain: radial-gradient(120% 80% at 20% 10%, color-mix(in srgb, white 16%, transparent), transparent 60%);
  --schach-last: color-mix(in srgb, var(--fun-3) 50%, transparent);
  --schach-sel: color-mix(in srgb, var(--fun-5) 48%, transparent);
  --schach-hover: var(--fun-3);
}
.schach-t-neon {
  --schach-light: color-mix(in oklab, var(--fun-6) 46%, black);
  --schach-dark: color-mix(in oklab, var(--fun-5) 16%, black);
  --schach-frame: linear-gradient(135deg, color-mix(in oklab, var(--fun-6) 22%, black), color-mix(in oklab, var(--fun-5) 14%, black));
  --schach-frame-edge: var(--fun-6);
  --schach-grain: repeating-linear-gradient(0deg, transparent 0 3px, color-mix(in srgb, var(--fun-5) 14%, transparent) 3px 4px);
  --schach-last: color-mix(in srgb, var(--fun-5) 36%, transparent);
  --schach-sel: color-mix(in srgb, var(--fun-1) 40%, transparent);
  --schach-dot: color-mix(in srgb, var(--fun-5) 75%, transparent);
  --schach-hover: var(--fun-5);
  --schach-w1: color-mix(in oklab, var(--fun-5) 12%, white);
  --schach-w2: color-mix(in oklab, var(--fun-5) 55%, white);
  --schach-wl: color-mix(in oklab, var(--fun-5) 55%, black);
  --schach-b1: color-mix(in oklab, var(--fun-6) 58%, black);
  --schach-b2: color-mix(in oklab, var(--fun-1) 22%, black);
  --schach-bl: color-mix(in oklab, var(--fun-6) 55%, var(--fun-1));
  --schach-bd: color-mix(in oklab, var(--fun-6) 40%, var(--fun-1));
}
.schach-t-neon .schach-w { --schach-piece-shadow: drop-shadow(0 0 3px color-mix(in srgb, var(--fun-5) 85%, transparent)); }
.schach-t-neon .schach-b { --schach-piece-shadow: drop-shadow(0 0 3px color-mix(in srgb, var(--fun-1) 85%, transparent)); }
.schach-t-wiese {
  --schach-light: color-mix(in oklab, var(--fun-3) 22%, color-mix(in oklab, var(--fun-4) 14%, white));
  --schach-dark: color-mix(in oklab, var(--fun-4) 70%, color-mix(in oklab, var(--ground-edge) 50%, black));
  --schach-frame: linear-gradient(135deg, color-mix(in oklab, var(--fun-2) 32%, black), color-mix(in oklab, var(--fun-4) 22%, black));
  --schach-frame-edge: color-mix(in oklab, var(--fun-4) 12%, black);
  --schach-grain: repeating-linear-gradient(62deg, color-mix(in srgb, white 12%, transparent) 0 2px, transparent 2px 9px);
  --schach-last: color-mix(in srgb, var(--fun-3) 55%, transparent);
  --schach-sel: color-mix(in srgb, var(--fun-5) 42%, transparent);
  --schach-hover: var(--fun-3);
}
.schach-bar { display: flex; align-items: center; gap: var(--space-2); min-height: 44px; padding: var(--space-1) var(--space-3); border-radius: 999px; background: var(--glass); box-shadow: var(--shadow); transition: box-shadow .2s; }
.schach-bar.schach-on { box-shadow: var(--shadow), inset 0 0 0 2px var(--accent); }
.schach-king { width: 26px; height: 26px; flex: none; }
.schach-name { font-weight: 700; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.schach-name small { font-weight: 600; color: var(--muted); }
.schach-caps { display: flex; align-items: center; margin-left: auto; flex: none; }
.schach-caps .schach-svg { width: 19px; height: 19px; margin-left: -6px; }
.schach-caps .schach-svg:first-child { margin-left: 0; }
.schach-caps b { margin-left: var(--space-1); font-size: .85rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.schach-turndot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); flex: none; animation: schach-blink 1.2s ease-in-out infinite; }
.schach-status { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: var(--space-2); min-height: 44px; padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--glass); box-shadow: var(--shadow); text-align: center; font-weight: 700; }
.schach-status.schach-alert { background: var(--danger); color: var(--on-accent); }
.schach-status.schach-mine { background: var(--accent); color: var(--on-accent); }
.schach-status .btn { min-height: 40px; padding: 0 var(--space-3); }
.schach-status.schach-mine .btn { background: var(--surface); color: var(--text); border-color: transparent; }
.schach-think { display: inline-flex; gap: 3px; margin-left: 2px; }
.schach-think i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: schach-blink 1s ease-in-out infinite; }
.schach-think i:nth-child(2) { animation-delay: .15s; }
.schach-think i:nth-child(3) { animation-delay: .3s; }
.schach-moves { display: flex; gap: var(--space-1); overflow-x: auto; scrollbar-width: none; padding: 2px; min-height: 36px; align-items: center; scroll-behavior: smooth; -webkit-overflow-scrolling: touch; }
.schach-moves::-webkit-scrollbar { display: none; }
.schach-moves:empty::before { content: "Noch keine Züge"; color: var(--muted); font-size: .85rem; margin: 0 auto; }
.schach-mv { flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; background: var(--glass); font-size: .9rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.schach-mv em { font-style: normal; color: var(--muted); font-size: .8rem; }
.schach-mv span.schach-cur { color: var(--accent); font-weight: 800; }
.schach-actions { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--space-1); padding: var(--space-1); border-radius: var(--radius-lg); background: var(--glass); box-shadow: var(--shadow); margin-bottom: env(safe-area-inset-bottom); }
.schach-act { display: grid; justify-items: center; align-content: center; gap: 1px; min-height: 52px; padding: 2px 0; border: none; border-radius: var(--radius); background: transparent; color: var(--text); font: inherit; cursor: pointer; touch-action: manipulation; }
.schach-act b { font-size: 1.25rem; line-height: 1.1; font-weight: 400; }
.schach-act span { font-size: .68rem; font-weight: 600; color: var(--muted); }
.schach-act:active:not(:disabled) { background: var(--surface-2); }
.schach-act:disabled { opacity: .35; cursor: default; }
.schach-act.schach-pressed b { color: var(--accent); }
.schach-setup { display: grid; gap: var(--space-3); }
.schach-modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.schach-mode { display: grid; justify-items: center; align-content: start; gap: 2px; padding: var(--space-3) var(--space-1); min-height: 96px; border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; cursor: pointer; touch-action: manipulation; text-align: center; }
.schach-mode b { font-size: 1.7rem; font-weight: 400; }
.schach-mode strong { font-size: .92rem; }
.schach-mode small { color: var(--muted); font-size: .72rem; line-height: 1.2; }
.schach-mode.schach-sel { border-color: var(--accent); background: var(--surface-2); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.schach-mode:disabled { opacity: .45; cursor: default; }
.schach-opts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.schach-opt { flex: 1 1 0; min-width: 88px; min-height: var(--tap); padding: 0 var(--space-2); border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-weight: 600; cursor: pointer; touch-action: manipulation; }
.schach-opt.schach-sel { border-color: var(--accent); background: var(--surface-2); }
.schach-switch { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: var(--tap); font-weight: 600; }
.schach-switch input { width: 24px; height: 24px; accent-color: var(--accent); }
.schach-themes { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-2); }
.schach-theme { display: grid; gap: var(--space-1); padding: var(--space-2); border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-weight: 600; font-size: .85rem; cursor: pointer; touch-action: manipulation; }
.schach-theme.schach-sel { border-color: var(--accent); }
.schach-mini { display: grid; grid-template-columns: repeat(4, 1fr); border-radius: 6px; overflow: hidden; aspect-ratio: 2; padding: 4px; background: var(--schach-frame); }
.schach-mini i { background: var(--schach-light); display: grid; place-items: center; }
.schach-mini i:nth-child(odd) { background: var(--schach-dark); }
.schach-mini i:nth-child(n+5):nth-child(even) { background: var(--schach-dark); }
.schach-mini i:nth-child(n+5):nth-child(odd) { background: var(--schach-light); }
.schach-mini .schach-svg { width: 100%; height: 100%; }
.schach-mini .schach-w .schach-pb { fill: var(--schach-w2); }
.schach-mini .schach-b .schach-pb { fill: var(--schach-b1); }
.schach-wait { text-align: center; }
@keyframes schach-blink { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .schach-turndot, .schach-think i { animation: none; } }
`;

// ------------------------------------------------------------------ UI

export default defineClient<View, Move>((root, api) => {
  injectStyle("schach", CSS);
  const sfx = new Sfx();
  let theme = load("schach-theme", "holz") as ThemeId;
  if (!THEMES.some((t) => t.id === theme)) theme = "holz";
  let autoFlip = load("schach-autoflip", "on") !== "off";
  let manualFlip = false;

  let s: GameUIState<View> | null = null;
  /** Angezeigte Zugfolge (kann optimistisch einen Zug weiter sein als der Server) */
  let shown: string[] = [];
  let game: Game = replay([]);
  let pending: { moves: string[]; timer: number } | null = null;
  let thinking: { ply: number; cancelled: boolean } | null = null;
  let flipTimer: number | undefined;
  let lastNotice = -1;
  let lastStage: View["stage"] | null = null;
  let draft: Config | null = null;
  let first = true;

  const v = () => s!.view;
  const name = (id: string | null) => s?.players.find((p) => p.id === id)?.name ?? "?";
  const turnSide = (): Side => (game.pos.turn === 0 ? "w" : "b");
  const playing = () => !!s && s.phase === "playing" && v().stage === "play";
  const botSide = (): Side | null => (v().mode !== "bot" ? null : v().white === null ? "w" : "b");
  const canMove = (side: Side) => playing() && v().myColors.includes(side) && side !== botSide() && !pending;

  // ---------------------------------------------------------------- DOM

  const board = new Board({
    canMove: (c) => canMove(c === 0 ? "w" : "b"),
    onMove: (m) => {
      sfx.unlock();
      playMine(moveToUci(m));
    },
    onSelect: () => {
      sfx.unlock();
      sfx.select();
    },
    onIllegal: () => {
      sfx.illegal();
      navigator.vibrate?.(25);
    },
  });

  const setup = h("section", { class: "card schach-setup" });
  const topBar = h("div", { class: "schach-bar" });
  const bottomBar = h("div", { class: "schach-bar" });
  const status = h("div", { class: "schach-status", role: "status", "aria-live": "polite" });
  const movesEl = h("div", { class: "schach-moves", "aria-label": "Zugliste" });
  const btn = (icon: string, label: string, onclick: () => void) =>
    h("button", { class: "schach-act", type: "button", onclick: () => (sfx.unlock(), onclick()) }, h("b", null, icon), h("span", null, label));
  const undoBtn = btn("↶", "Zurück", () => undo());
  const drawBtn = btn("½", "Remis", () => offerDraw());
  const resignBtn = btn("🏳️", "Aufgeben", () => resign());
  const flipBtn = btn("⇅", "Drehen", () => {
    manualFlip = !manualFlip;
    orient(true);
    render();
  });
  const soundBtn = btn("🔊", "Ton", () => {
    sfx.toggle();
    render();
  });
  const moreBtn = btn("⚙️", "Mehr", () => openMenu());
  const actions = h("nav", { class: "schach-actions", "aria-label": "Aktionen" }, undoBtn, drawBtn, resignBtn, flipBtn, soundBtn, moreBtn);

  const wrap = h("div", { class: `schach schach-t-${theme}` }, setup, topBar, board.el, bottomBar, status, movesEl, actions);
  wrap.insertAdjacentHTML("afterbegin", gradientDefs());
  root.append(wrap);

  // ---------------------------------------------------------------- Ablauf

  function send(move: Move) {
    api.sendMove(move);
  }

  /** Eigenen (oder Bot-)Zug sofort zeigen und an den Server schicken. */
  function playMine(uci: string, asBot = false) {
    const ply = shown.length;
    showMoves([...shown, uci], true);
    clearTimeout(pending?.timer);
    pending = {
      moves: [...shown],
      // Kommt keine passende Antwort (z. B. Server lehnt ab) → zurück auf den Server-Stand
      timer: window.setTimeout(() => {
        pending = null;
        if (s) showMoves(v().moves, false);
      }, 5000),
    };
    send({ type: asBot ? "bot" : "move", uci, ply });
    navigator.vibrate?.(12);
  }

  /** Stellung wechseln; `animate` = genau ein neuer Zug soll gleiten + klingen. */
  function showMoves(moves: string[], animate: boolean) {
    const prev = shown;
    let next: Game;
    try {
      next = replay(moves);
    } catch {
      next = replay([]);
    }
    shown = [...moves];
    game = next;
    const isNext = animate && moves.length === prev.length + 1 && prev.every((m, i) => m === moves[i]);
    const rec = isNext ? next.records[next.records.length - 1] : null;
    board.setGame(game, rec);
    if (rec) moveFeedback(rec);
    else if (!first && moves.length < prev.length) sfx.move();
    scheduleFlip();
    render();
  }

  function moveFeedback(rec: MoveRecord) {
    const mate = game.outcome === "checkmate";
    if (rec.castle) {
      sfx.castle();
      const rookTo = rec.to > rec.from ? rec.from + 1 : rec.from - 1;
      board.ring(rec.to, "--fun-3", 200);
      board.ring(rookTo, "--fun-3", 280);
      if (!mate && !rec.check) board.banner("🏰 Rochade");
    } else if (rec.ep) {
      sfx.capture();
      board.burst(rec.to + (rec.color === 0 ? -16 : 16), ["--fun-5", "--fun-6", "--fun-3"]);
      if (!mate && !rec.check) board.banner("✨ En passant!");
    } else if (rec.promo) {
      sfx.promote();
      board.ring(rec.to, "--fun-3", 220);
      board.burst(rec.to, ["--fun-3", "--fun-2", "--fun-4"]);
    } else if (rec.captured) {
      sfx.capture();
      board.burst(rec.to, rec.color === 0 ? ["--fun-1", "--fun-2", "--fun-3"] : ["--fun-5", "--fun-6", "--fun-4"]);
    } else {
      sfx.move();
    }
    if (mate) {
      board.banner("Schachmatt!", true);
      setTimeout(() => board.shakeKing(), 300);
    } else if (rec.check) {
      sfx.check();
      board.banner("Schach!");
    } else if (game.outcome === "stalemate") board.banner("Patt!");
  }

  function endSound() {
    const end = v().end;
    if (!end) return;
    if (!end.winner) return sfx.draw();
    const mine = v().myColors;
    const myWin = mine.length === 1 ? mine[0] === end.winner : v().mode !== "bot" || end.winner !== botSide();
    if (mine.length === 0 || myWin) sfx.win();
    else sfx.lose();
  }

  // ---------------------------------------------------------------- Ausrichtung

  function baseOrientationWhite(): boolean {
    if (!s) return true;
    const view = v();
    if (view.mode === "local" && view.stage !== "config") return autoFlip ? game.pos.turn === 0 : true;
    if (view.myColors.length === 1) return view.myColors[0] === "w";
    return true;
  }

  function orient(animate = false) {
    board.setOrientation(baseOrientationWhite() !== manualFlip, animate);
  }

  /** „Ein Handy“: nach dem Zug kurz warten, dann das Brett zum nächsten Spieler drehen. */
  function scheduleFlip() {
    clearTimeout(flipTimer);
    const want = baseOrientationWhite() !== manualFlip;
    if (want === board.orientationWhite) return;
    if (first || !s || v().mode !== "local") return orient(false);
    flipTimer = window.setTimeout(() => {
      orient(true);
      render();
    }, 850);
  }

  // ---------------------------------------------------------------- Bot

  function maybeBot() {
    if (!s || !playing() || !v().botDriver || pending) return;
    const side = botSide();
    if (!side || turnSide() !== side || game.outcome) return;
    const ply = shown.length;
    if (thinking && thinking.ply === ply && !thinking.cancelled) return;
    if (thinking) thinking.cancelled = true;
    const job = { ply, cancelled: false };
    thinking = job;
    const level = v().level;
    const started = performance.now();
    const minMs = 450 + Math.random() * 350;
    // Erst die Animation des letzten Zugs ausspielen lassen, dann rechnen
    window.setTimeout(() => {
      if (job.cancelled) return;
      const t = createThinker(game.pos, { level, random: Math.random, now: () => performance.now() });
      const stepLoop = () => {
        if (job.cancelled) return;
        t.step();
        if (!t.done) return void window.setTimeout(stepLoop, 0);
        const wait = Math.max(0, minMs - (performance.now() - started));
        window.setTimeout(() => {
          if (job.cancelled || !s || shown.length !== ply || v().moves.length !== ply || t.best === null) return;
          thinking = null;
          playMine(moveToUci(t.best), true);
        }, wait);
      };
      stepLoop();
    }, 320);
    render();
  }

  // ---------------------------------------------------------------- Aktionen

  function undo() {
    const view = v();
    if (view.mode === "online") {
      send({ type: "undo" });
      api.toast("Zurücknahme angefragt …");
    } else send({ type: "undo" });
  }

  function offerDraw() {
    const view = v();
    if (view.mode === "local") {
      if (confirm("Partie als Remis beenden?")) send({ type: "draw" });
      return;
    }
    if (view.mode === "bot") api.toast("Du bietest dem Bot Remis an …");
    send({ type: "draw" });
  }

  function resign() {
    const view = v();
    const who = view.mode === "local" ? (turnSide() === "w" ? "Weiß" : "Schwarz") + " gibt auf" : "Wirklich aufgeben";
    if (confirm(`${who}?`)) send({ type: "resign" });
  }

  function setTheme(id: ThemeId) {
    wrap.classList.remove(`schach-t-${theme}`);
    theme = id;
    wrap.classList.add(`schach-t-${theme}`);
    save("schach-theme", id);
  }

  function pgn(): string {
    const parts: string[] = [];
    game.records.forEach((r, i) => {
      if (i % 2 === 0) parts.push(`${i / 2 + 1}.`);
      parts.push(r.san);
    });
    return parts.join(" ");
  }

  function openMenu() {
    const body = h("div", { class: "stack" });
    const draw = () => {
      replace(
        body,
        h("h2", { class: "h2" }, "Brett & Figuren"),
        h(
          "div",
          { class: "schach-themes" },
          THEMES.map((t) => {
            const mini = h("div", { class: "schach-mini" });
            const icons = [6, 5, 0, 0, 0, 0, 3, 2];
            icons.forEach((p, i) => {
              const cell = h("i");
              if (p) cell.innerHTML = pieceSvg(p, i >= 4);
              mini.append(cell);
            });
            return h(
              "button",
              {
                type: "button",
                class: `schach-theme schach-t-${t.id}${t.id === theme ? " schach-sel" : ""}`,
                onclick: () => {
                  setTheme(t.id);
                  draw();
                },
              },
              mini,
              t.name,
            );
          }),
        ),
        h(
          "label",
          { class: "schach-switch" },
          "Ein Handy: Brett nach jedem Zug drehen",
          h("input", {
            type: "checkbox",
            checked: autoFlip,
            onchange: (e: Event) => {
              autoFlip = (e.target as HTMLInputElement).checked;
              save("schach-autoflip", autoFlip ? "on" : "off");
              orient(true);
              render();
            },
          }),
        ),
        game.records.length
          ? h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: async () => {
                  try {
                    await navigator.clipboard.writeText(pgn());
                    api.toast("Zugliste kopiert");
                  } catch {
                    prompt("Zugliste:", pgn());
                  }
                },
              },
              "📋 Zugliste kopieren",
            )
          : null,
        h("button", { class: "btn btn-primary", type: "button", onclick: () => close() }, "Fertig"),
      );
    };
    // Eigener „.schach“-Rahmen, damit die Theme-Variablen in der Vorschau greifen
    const holder = h("div", { class: "schach" }, body);
    draw();
    const close = modal(holder);
  }

  // ---------------------------------------------------------------- Rendern

  function playerBar(el: HTMLElement, side: Side) {
    const view = v();
    const id = side === "w" ? view.white : view.black;
    const isBot = view.mode === "bot" && id === null;
    const mine = view.myColors.includes(side) && view.mode !== "local";
    let label: (Node | string)[];
    if (view.stage === "config") label = [side === "w" ? "Weiß" : "Schwarz"];
    else if (isBot) label = ["🤖 Bot ", h("small", null, LEVEL_LABEL[view.level].split(" ")[1])];
    else if (view.mode === "local") label = [side === "w" ? "Weiß" : "Schwarz"];
    else label = [name(id), mine ? h("small", null, " (du)") : ""];
    // Geschlagene Figuren (vom Gegner) + Materialvorteil
    const color = side === "w" ? 0 : 1;
    const taken = game.records.filter((r) => r.color === color && r.captured).map((r) => typeOf(r.captured));
    taken.sort((a, b) => PIECE_POINTS[b] - PIECE_POINTS[a] || b - a);
    let material = 0;
    for (const sq of SQUARES) {
      const p = game.pos.board[sq];
      if (p) material += (colorOf(p) === color ? 1 : -1) * PIECE_POINTS[typeOf(p)];
    }
    const caps = h("div", { class: "schach-caps" });
    caps.innerHTML = taken.map((t) => pieceSvg(t, color === 1)).join("");
    if (material > 0) caps.append(h("b", null, `+${material}`));
    const king = h("span", { class: "schach-king" });
    king.innerHTML = pieceSvg(6, side === "w");
    const on = playing() && turnSide() === side;
    el.classList.toggle("schach-on", on);
    replace(el, king, h("span", { class: "schach-name" }, ...label), caps, on ? h("span", { class: "schach-turndot" }) : null);
  }

  function renderStatus() {
    const view = v();
    status.className = "schach-status";
    if (view.stage === "config") return replace(status, "Gleich geht's los …");
    if (view.stage === "over" || game.outcome) {
      const end = view.end;
      const text =
        game.outcome === "checkmate"
          ? `Schachmatt – ${game.winner === 0 ? "Weiß" : "Schwarz"} gewinnt`
          : end?.reason === "resign"
            ? `Aufgegeben – ${end.winner === "w" ? "Weiß" : "Schwarz"} gewinnt`
            : `Remis${game.outcome === "stalemate" ? " durch Patt" : ""}`;
      return replace(status, text);
    }
    // Offene Angebote
    if (view.offer) {
      const what = view.offer.kind === "draw" ? "Remis" : "eine Zugrücknahme";
      if (view.offer.by === s!.you) {
        return replace(
          status,
          h("span", null, `Du hast ${what} angeboten …`),
          h("button", { class: "btn btn-small", type: "button", onclick: () => send({ type: "cancel" }) }, "Zurückziehen"),
        );
      }
      if (view.myColors.length) {
        status.classList.add("schach-mine");
        return replace(
          status,
          h("span", null, view.offer.kind === "draw" ? `${name(view.offer.by)} bietet Remis an` : `${name(view.offer.by)} will zurücknehmen`),
          h("button", { class: "btn btn-small", type: "button", onclick: () => send({ type: "answer", accept: true }) }, "✓ Ja"),
          h("button", { class: "btn btn-small", type: "button", onclick: () => send({ type: "answer", accept: false }) }, "✕ Nein"),
        );
      }
    }
    const side = turnSide();
    const sideName = side === "w" ? "Weiß" : "Schwarz";
    const checkTxt = game.check ? "Schach! " : "";
    if (game.check) status.classList.add("schach-alert");
    if (view.mode === "local") return replace(status, `${checkTxt}${sideName} ist am Zug`);
    if (side === botSide())
      return replace(status, `${checkTxt}🤖 Bot denkt nach`, h("span", { class: "schach-think" }, h("i"), h("i"), h("i")));
    if (view.myColors.includes(side)) {
      if (!game.check) status.classList.add("schach-mine");
      return replace(status, game.check ? "Schach! Rette deinen König" : "Du bist am Zug");
    }
    const id = side === "w" ? view.white : view.black;
    return replace(status, `${checkTxt}${name(id)} (${sideName}) ist am Zug`);
  }

  function renderMoves() {
    const recs = game.records;
    const pills: HTMLElement[] = [];
    for (let i = 0; i < recs.length; i += 2) {
      const cur = recs.length - 1;
      pills.push(
        h(
          "span",
          { class: "schach-mv" },
          h("em", null, `${i / 2 + 1}.`),
          h("span", { class: i === cur ? "schach-cur" : "" }, recs[i].san),
          recs[i + 1] ? h("span", { class: i + 1 === cur ? "schach-cur" : "" }, recs[i + 1].san) : null,
        ),
      );
    }
    replace(movesEl, pills);
    movesEl.scrollLeft = movesEl.scrollWidth;
  }

  function renderActions() {
    const view = v();
    const active = playing() && view.myColors.length > 0;
    const mode = view.mode;
    const myMoved =
      mode === "local" ? shown.length > 0 : view.myColors.some((c) => (c === "w" ? shown.length >= 1 : shown.length >= 2));
    undoBtn.disabled = !active || !myMoved || !!view.offer || !!pending;
    undoBtn.querySelector("span")!.textContent = mode === "online" ? "Zurück?" : "Zurück";
    drawBtn.disabled = !active || shown.length < 2 || !!view.offer;
    resignBtn.disabled = !active;
    flipBtn.classList.toggle("schach-pressed", manualFlip);
    soundBtn.querySelector("b")!.textContent = sfx.enabled ? "🔊" : "🔇";
    soundBtn.setAttribute("aria-pressed", String(sfx.enabled));
  }

  function renderSetup() {
    const view = v();
    setup.hidden = view.stage !== "config";
    if (setup.hidden) return;
    if (!view.canConfigure) {
      return replace(
        setup,
        h("p", { class: "schach-wait" }, "⏳ Der Host wählt gerade den Spielmodus …"),
        h("p", { class: "muted small center" }, "Bei „Online“ kann er dich als Gegner wählen – sonst schaust du zu."),
      );
    }
    const others = s!.players.filter((p) => p.id !== s!.you);
    draft ??= { ...view.config };
    if (draft.mode === "online" && !others.length) draft.mode = "bot";
    if (draft.mode === "online" && !others.some((p) => p.id === draft!.opponent)) draft.opponent = others[0]?.id ?? null;
    const d = draft;
    const set = (patch: Partial<Config>) => {
      Object.assign(d, patch);
      renderSetup();
    };
    const modeTile = (mode: Mode, icon: string, title: string, sub: string, disabled = false) =>
      h(
        "button",
        {
          type: "button",
          class: `schach-mode${d.mode === mode ? " schach-sel" : ""}`,
          disabled,
          "aria-pressed": String(d.mode === mode),
          onclick: () => set({ mode }),
        },
        h("b", null, icon),
        h("strong", null, title),
        h("small", null, sub),
      );
    const opt = <T extends string>(value: T, current: T, label: string, apply: (v: T) => void) =>
      h(
        "button",
        {
          type: "button",
          class: `schach-opt${value === current ? " schach-sel" : ""}`,
          "aria-pressed": String(value === current),
          onclick: () => apply(value),
        },
        label,
      );
    const colorOpts = h(
      "div",
      { class: "schach-opts" },
      (
        [
          ["w", "♔ Weiß"],
          ["b", "♚ Schwarz"],
          ["random", "🎲 Zufall"],
        ] as [ColorChoice, string][]
      ).map(([c, l]) => opt(c, d.color, l, (color) => set({ color }))),
    );
    replace(
      setup,
      h("h2", { class: "h2" }, "Neue Partie"),
      h(
        "div",
        { class: "schach-modes" },
        modeTile("online", "👥", "Online", others.length ? "Jeder am eigenen Handy" : "Erst jemanden einladen", !others.length),
        modeTile("local", "📱", "Ein Handy", "Zu zweit abwechselnd"),
        modeTile("bot", "🤖", "Gegen Bot", "Spiel gegen den Computer"),
      ),
      d.mode === "bot"
        ? [
            h("p", { class: "label" }, "Stärke"),
            h(
              "div",
              { class: "schach-opts" },
              (["easy", "medium", "hard"] as Level[]).map((l) => opt(l, d.level, LEVEL_LABEL[l], (level) => set({ level }))),
            ),
            h("p", { class: "label" }, "Deine Farbe"),
            colorOpts,
          ]
        : null,
      d.mode === "online"
        ? [
            others.length > 1 ? h("p", { class: "label" }, "Gegner") : null,
            others.length > 1
              ? h(
                  "div",
                  { class: "schach-opts" },
                  others.map((p) => opt(p.id, d.opponent ?? "", p.name, (opponent) => set({ opponent }))),
                )
              : h("p", { class: "muted" }, `Gegner: ${others[0]?.name ?? "?"}`),
            h("p", { class: "label" }, "Deine Farbe"),
            colorOpts,
            others.length > 1 ? h("p", { class: "muted small" }, "Alle anderen schauen zu.") : null,
          ]
        : null,
      d.mode === "local"
        ? h(
            "label",
            { class: "schach-switch" },
            "Brett nach jedem Zug drehen",
            h("input", {
              type: "checkbox",
              checked: autoFlip,
              onchange: (e: Event) => {
                autoFlip = (e.target as HTMLInputElement).checked;
                save("schach-autoflip", autoFlip ? "on" : "off");
              },
            }),
          )
        : null,
      h(
        "button",
        {
          class: "btn btn-primary btn-lg",
          type: "button",
          onclick: () => {
            sfx.unlock();
            send({ type: "begin", mode: d.mode, level: d.level, color: d.color, opponent: d.mode === "online" ? d.opponent : null });
          },
        },
        "♟️ Partie starten",
      ),
    );
  }

  function render() {
    if (!s) return;
    const view = v();
    const whiteBottom = board.orientationWhite;
    playerBar(topBar, whiteBottom ? "b" : "w");
    playerBar(bottomBar, whiteBottom ? "w" : "b");
    renderSetup();
    renderStatus();
    renderMoves();
    renderActions();
    const inPlay = view.stage !== "config";
    status.hidden = !inPlay;
    movesEl.hidden = !inPlay;
    actions.hidden = !inPlay;
  }

  // ---------------------------------------------------------------- Update vom Server

  return {
    update(next) {
      s = next;
      const view = next.view;
      if (view.stage !== "config") draft = null;

      // Server-Stand übernehmen – außer er ist nur (noch) nicht beim optimistischen Zug angekommen
      const server = view.moves;
      if (pending) {
        const same = server.length === pending.moves.length && server.every((m, i) => m === pending!.moves[i]);
        const behind = server.length === pending.moves.length - 1 && server.every((m, i) => m === pending!.moves[i]);
        if (same || !behind) {
          clearTimeout(pending.timer);
          pending = null;
        }
      }
      if (!pending) {
        const equal = server.length === shown.length && server.every((m, i) => m === shown[i]);
        if (!equal || first) showMoves(server, !first);
      }
      if (thinking && thinking.ply !== shown.length) thinking.cancelled = true;

      if (first) orient(false);
      else scheduleFlip();

      // Meldungen (Remis abgelehnt …) einmal anzeigen – nicht nach Neuladen wiederholen
      if (view.notice && view.notice.seq !== lastNotice) {
        if (!first) api.toast(view.notice.text);
        lastNotice = view.notice.seq;
      }

      // Partie-Ende ohne Zug (Aufgabe, Remis) → Banner + Ton
      if (lastStage && lastStage !== "over" && view.stage === "over") {
        if (view.end?.reason === "resign") board.banner("🏳️ Aufgegeben", true);
        else if (view.end?.reason === "agreement") board.banner("🤝 Remis");
        else if (view.end?.reason === "repetition") board.banner("🔁 Remis");
        else if (view.end?.reason === "insufficient" || view.end?.reason === "fifty") board.banner("🤝 Remis");
        setTimeout(endSound, view.end?.reason === "checkmate" ? 700 : 150);
      }
      if (lastStage === "config" && view.stage === "play") {
        manualFlip = false;
        orient(true);
        board.banner("Los geht's!");
      }
      lastStage = view.stage;
      first = false;
      render();
      maybeBot();
    },
    destroy() {
      if (thinking) thinking.cancelled = true;
      clearTimeout(pending?.timer);
      clearTimeout(flipTimer);
      board.destroy();
      sfx.close();
    },
  };
});
