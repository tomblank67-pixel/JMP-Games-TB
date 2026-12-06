/**
 * Schiffe versenken – Client-UI (Radar-/Sonar-Optik, mobile-first).
 *
 * - Bekommt nur die eigene Sicht (View) vom Server; gegnerische Schiffe kennt sie
 *   erst, wenn sie versenkt sind. Regeln entscheidet der Server.
 * - rules.ts (reine Geometrie) wird nur für die Vorschau beim Platzieren genutzt.
 * - Zwei Spielfelder: „Radar“ (Angriff aufs Gegnerfeld) und „Flotte“ (eigene Schiffe).
 *   Auf dem Handy per Umschalter, ab ~760 px nebeneinander.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { COLS, SIZE, cellsOf, coord, placementError, shipSpec, type Orientation, type PlacedShip } from "./rules";
import type { BoardView, Move, View } from "./server";
import { Sfx } from "./client-sound";

type Tab = "radar" | "fleet";

interface Drag {
  shipId: string;
  o: Orientation;
  /** Welches Segment des Schiffs der Finger hält */
  grab: number;
  startX: number;
  startY: number;
  moved: boolean;
  fromDock: boolean;
  /** Bug-Position unter dem Finger (oder null, wenn außerhalb des Felds) */
  target: { x: number; y: number } | null;
}

const CSS = `
.schiffe {
  --sch-water: color-mix(in srgb, var(--accent) 13%, var(--bg));
  --sch-water-2: color-mix(in srgb, var(--accent) 5%, var(--bg));
  --sch-line: color-mix(in srgb, var(--accent) 28%, transparent);
  --sch-sonar: var(--success);
  --sch-ship: color-mix(in srgb, var(--muted) 55%, var(--surface-2));
  --sch-ship-edge: color-mix(in srgb, var(--text) 35%, var(--sch-ship));
  --sch-hit: var(--danger);
  --sch-fire: var(--warning);
  --sch-miss: color-mix(in srgb, var(--text) 40%, transparent);
  display: flex; flex-direction: column; gap: var(--space-3);
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}

/* ---------- Statuszeile / Zuganzeige ---------- */
.schiffe-status {
  position: relative; overflow: hidden;
  display: flex; align-items: center; gap: var(--space-3);
  min-height: 56px; padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
  border-radius: var(--radius-lg); border: 1px solid var(--border);
  background: linear-gradient(135deg, var(--surface), var(--sch-water-2));
}
.schiffe-status.is-mine {
  border-color: var(--sch-sonar);
  background: linear-gradient(135deg, color-mix(in srgb, var(--sch-sonar) 22%, var(--surface)), var(--sch-water-2));
  animation: schiffe-glow 2.2s ease-in-out infinite;
}
.schiffe-status.flip .schiffe-status-text { animation: schiffe-slide .45s cubic-bezier(.2,.9,.3,1.2); }
.schiffe-status-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
.schiffe-status-main { font-weight: 800; font-size: 1.05rem; }
.schiffe-status-sub { font-size: .8rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.schiffe-status-sub.warn { color: var(--warning); }
.schiffe-timer {
  position: absolute; left: 0; bottom: 0; height: 3px; width: 100%;
  background: var(--sch-sonar); transform-origin: left; transition: transform .25s linear;
}
.schiffe-timer.low { background: var(--danger); }
.schiffe-status .icon-btn { flex: none; font-size: 1.2rem; }

/* ---------- Umschalter Radar / Flotte ---------- */
.schiffe-tabs {
  display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px;
  border-radius: 999px; background: var(--surface); border: 1px solid var(--border);
}
.schiffe-tab {
  position: relative; min-height: 44px; border: 0; border-radius: 999px;
  background: transparent; color: var(--muted); font: inherit; font-weight: 700; font-size: .95rem;
  touch-action: manipulation; cursor: pointer; transition: background .2s, color .2s;
}
.schiffe-tab.on { background: var(--surface-2); color: var(--text); box-shadow: inset 0 0 0 1px var(--border); }

/* ---------- Spielfelder ---------- */
.schiffe-stage { position: relative; display: grid; gap: var(--space-4); }
.schiffe-pane { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.schiffe-pane-title { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-size: .85rem; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; padding: 0 var(--space-1); }
.schiffe-pane-title strong { color: var(--text); text-transform: none; letter-spacing: 0; font-size: .95rem; }
.schiffe-board {
  position: relative; padding: 6px; border-radius: var(--radius-lg);
  border: 1px solid var(--sch-line);
  background: radial-gradient(circle at 50% 45%, var(--sch-water), var(--sch-water-2) 75%);
  box-shadow: inset 0 0 40px color-mix(in srgb, var(--bg) 70%, transparent);
  width: 100%; max-width: 30rem; margin: 0 auto;
}
.schiffe-grid {
  position: relative; display: grid; grid-template-columns: 1.1rem repeat(${SIZE}, 1fr); gap: 2px;
  touch-action: none; overscroll-behavior: contain;
}
.schiffe-label { display: flex; align-items: center; justify-content: center; font-size: .68rem; font-weight: 700; color: color-mix(in srgb, var(--sch-sonar) 60%, var(--muted)); font-family: ui-monospace, monospace; }
.schiffe-label.hl { color: var(--text); }
.schiffe-cell {
  position: relative; aspect-ratio: 1; border-radius: 4px;
  background: color-mix(in srgb, var(--sch-water) 70%, transparent);
  box-shadow: inset 0 0 0 1px var(--sch-line);
}
.schiffe-target .schiffe-cell { cursor: crosshair; }
.schiffe-cell::before, .schiffe-cell::after { content: ""; position: absolute; pointer-events: none; }

/* Schiff-Segmente */
.schiffe-cell.ship {
  background: linear-gradient(var(--sch-ship-edge), var(--sch-ship));
  box-shadow: inset 0 0 0 1px var(--sch-ship-edge);
  border-radius: 3px;
}
.schiffe-cell.ship.v { background: linear-gradient(90deg, var(--sch-ship-edge), var(--sch-ship)); }
.schiffe-cell.ship.h.bow { border-radius: 50% 3px 3px 50% / 50% 3px 3px 50%; }
.schiffe-cell.ship.h.stern { border-radius: 3px 30% 30% 3px; }
.schiffe-cell.ship.v.bow { border-radius: 50% 50% 3px 3px / 50% 50% 3px 3px; }
.schiffe-cell.ship.v.stern { border-radius: 3px 3px 30% 30%; }
.schiffe-cell.ship.selected { box-shadow: inset 0 0 0 2px var(--accent), 0 0 10px color-mix(in srgb, var(--accent) 60%, transparent); }
.schiffe-cell.ship.lifting { opacity: .35; }
.schiffe-cell.reveal { background: color-mix(in srgb, var(--sch-ship) 45%, transparent); box-shadow: inset 0 0 0 1px dashed var(--sch-ship-edge); opacity: .8; }
.schiffe-cell.ghost-ok { background: color-mix(in srgb, var(--success) 55%, transparent); box-shadow: inset 0 0 0 2px var(--success); }
.schiffe-cell.ghost-bad { background: color-mix(in srgb, var(--danger) 50%, transparent); box-shadow: inset 0 0 0 2px var(--danger); }

/* Daneben: Gischt-Punkt */
.schiffe-cell.miss::after {
  inset: 34%; border-radius: 50%; background: var(--sch-miss);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--sch-miss) 35%, transparent);
}
.schiffe-cell.miss.new::before {
  inset: 10%; border-radius: 50%; border: 2px solid var(--sch-miss);
  animation: schiffe-ripple .9s ease-out 2;
}
/* Treffer: Signalrot mit Glut */
.schiffe-cell.hit::after {
  inset: 18%; border-radius: 50%;
  background: radial-gradient(circle, var(--sch-fire) 0 25%, var(--sch-hit) 60%, color-mix(in srgb, var(--sch-hit) 0%, transparent) 72%);
  animation: schiffe-ember 1.6s ease-in-out infinite;
}
.schiffe-cell.hit.new::before {
  inset: -30%; border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--sch-fire) 85%, transparent), transparent 65%);
  animation: schiffe-blast .7s ease-out forwards; z-index: 2;
}
/* Versenkt: Wrack, schraffiert */
.schiffe-cell.sunk {
  background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--sch-hit) 45%, var(--bg)) 0 4px, color-mix(in srgb, var(--sch-hit) 22%, var(--bg)) 4px 8px);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sch-hit) 80%, transparent);
}
.schiffe-cell.sunk::after { inset: 30%; border-radius: 2px; background: none; animation: none;
  border-left: 2px solid var(--text); transform: rotate(45deg); opacity: .55; }
.schiffe-cell.sunk.new { animation: schiffe-sink .8s ease-in-out; }

/* Fadenkreuz */
.schiffe-cell.aim-line { background: color-mix(in srgb, var(--sch-sonar) 14%, var(--sch-water)); }
.schiffe-cell.aim { box-shadow: inset 0 0 0 2px var(--sch-sonar), 0 0 14px color-mix(in srgb, var(--sch-sonar) 70%, transparent); z-index: 1; }
.schiffe-cell.aim::before {
  inset: 22%; border: 2px solid var(--sch-sonar); border-radius: 50%;
  animation: schiffe-lock 1.2s ease-in-out infinite;
}
.schiffe-cell.aim.shot { box-shadow: inset 0 0 0 2px var(--muted); }

/* Sonar-Sweep über dem Radar */
.schiffe-sweep {
  position: absolute; inset: 6px; border-radius: var(--radius); overflow: hidden; pointer-events: none;
}
.schiffe-sweep::before {
  content: ""; position: absolute; left: 50%; top: 50%; width: 150%; aspect-ratio: 1;
  translate: -50% -50%;
  background: conic-gradient(from 0deg, transparent 0 300deg, color-mix(in srgb, var(--sch-sonar) 20%, transparent) 345deg, color-mix(in srgb, var(--sch-sonar) 45%, transparent) 360deg);
  animation: schiffe-spin 5s linear infinite; will-change: transform;
}
.schiffe-board.idle .schiffe-sweep { opacity: .35; }

/* Treffer-Einblendung */
.schiffe-flash {
  position: absolute; left: 50%; top: 42%; z-index: 5; pointer-events: none;
  padding: var(--space-3) var(--space-5); border-radius: var(--radius-lg);
  font-weight: 900; font-size: 1.6rem; letter-spacing: .04em; white-space: nowrap; text-align: center;
  background: color-mix(in srgb, var(--bg) 82%, transparent); border: 2px solid var(--border);
  translate: -50% -50%; opacity: 0;
  -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
}
.schiffe-flash small { display: block; font-size: .85rem; font-weight: 600; color: var(--muted); letter-spacing: 0; }
.schiffe-flash.show { animation: schiffe-pop 1.5s ease-out forwards; }
.schiffe-flash.miss { border-color: var(--sch-miss); color: var(--text); }
.schiffe-flash.hit { border-color: var(--sch-hit); color: var(--sch-fire); }
.schiffe-flash.sunk { border-color: var(--sch-hit); color: var(--sch-hit); }

/* ---------- Steuerung ---------- */
.schiffe-controls { display: flex; flex-direction: column; gap: var(--space-3); }
.schiffe-firebar { display: grid; grid-template-columns: auto 1fr; gap: var(--space-3); align-items: center; }
.schiffe-aim {
  min-width: 4.2rem; min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center;
  border-radius: var(--radius); border: 1px solid var(--sch-line); background: var(--sch-water-2);
  font-family: ui-monospace, monospace; font-weight: 800; font-size: 1.4rem; color: var(--sch-sonar); line-height: 1;
}
.schiffe-aim small { font-family: var(--font); font-size: .65rem; color: var(--muted); font-weight: 600; margin-top: 2px; }
.schiffe-fire { width: 100%; }
.schiffe-fire:not(:disabled) { background: var(--danger); border-color: var(--danger); color: var(--on-accent); }
.schiffe-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.schiffe-row .btn { padding: 0 var(--space-2); }
.schiffe-hint { font-size: .85rem; color: var(--muted); text-align: center; }

.schiffe-dock { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.schiffe-dock-ship {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  min-height: 56px; padding: var(--space-2) var(--space-3); border-radius: var(--radius);
  border: 1px solid var(--border); background: var(--surface); color: var(--text);
  font: inherit; font-size: .85rem; font-weight: 600; text-align: left;
  touch-action: none; cursor: grab;
}
.schiffe-dock-ship.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.schiffe-dock-ship.placed { opacity: .5; }
.schiffe-dock-ship.placed .schiffe-pips span { background: var(--success); }
.schiffe-pips { display: flex; gap: 3px; }
.schiffe-pips span { width: 14px; height: 10px; border-radius: 3px; background: var(--sch-ship-edge); }
.schiffe-pips span.hit { background: var(--sch-hit); }

.schiffe-fleetlist { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.schiffe-fleetitem {
  display: inline-flex; align-items: center; gap: var(--space-2);
  padding: 4px var(--space-2); border-radius: 999px; border: 1px solid var(--border);
  font-size: .78rem; background: var(--surface);
}
.schiffe-fleetitem.sunk { border-color: color-mix(in srgb, var(--sch-hit) 60%, transparent); color: var(--muted); text-decoration: line-through; }
.schiffe-fleetitem.sunk .schiffe-pips span { background: var(--sch-hit); }
.schiffe-fleetitem .schiffe-pips span { width: 8px; height: 8px; }

.schiffe-ready { display: flex; align-items: center; gap: var(--space-2); font-size: .9rem; }
.schiffe-ready .dot.on { box-shadow: 0 0 8px var(--success); }

.schiffe-stats { display: grid; grid-template-columns: 1fr auto auto; gap: var(--space-2) var(--space-4); align-items: center; }
.schiffe-stats .h { font-size: .75rem; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; text-align: right; }
.schiffe-stats .v { font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }
.schiffe-outcome { font-size: 1.4rem; font-weight: 900; text-align: center; }
.schiffe-outcome.win { color: var(--success); }
.schiffe-outcome.lose { color: var(--danger); }
.schiffe-resign { align-self: center; }

/* Breite Bildschirme: beide Felder nebeneinander */
@media (min-width: 760px) {
  .schiffe-stage.split { grid-template-columns: 1fr 1fr; }
  .schiffe-stage.split .schiffe-pane[hidden] { display: flex !important; }
  .schiffe-tabs.split { display: none; }
}

@keyframes schiffe-spin { to { transform: rotate(360deg); } }
@keyframes schiffe-glow { 50% { box-shadow: 0 0 18px color-mix(in srgb, var(--sch-sonar) 35%, transparent); } }
@keyframes schiffe-slide { from { transform: translateY(60%); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes schiffe-ripple { from { transform: scale(.4); opacity: 1; } to { transform: scale(1.9); opacity: 0; } }
@keyframes schiffe-ember { 50% { transform: scale(1.15); opacity: .8; } }
@keyframes schiffe-blast { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }
@keyframes schiffe-sink { 25% { transform: translate(-2px, 1px) rotate(-3deg); } 50% { transform: translate(2px, 2px) rotate(3deg); } 75% { transform: translate(-1px, 3px); } }
@keyframes schiffe-lock { 50% { transform: scale(.75); opacity: .6; } }
@keyframes schiffe-pop { 0% { opacity: 0; transform: scale(.6); } 15% { opacity: 1; transform: scale(1.08); } 25% { transform: scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: scale(.96); } }
`;

// ------------------------------------------------------------------ Spielfeld-Baustein

interface Board {
  el: HTMLElement;
  grid: HTMLElement;
  cells: HTMLElement[];
  colLabels: HTMLElement[];
  rowLabels: HTMLElement[];
}

function makeBoard(kind: "own" | "target", sweep: boolean): Board {
  const grid = h("div", { class: `schiffe-grid schiffe-${kind}` });
  const cells: HTMLElement[] = [];
  const colLabels: HTMLElement[] = [];
  const rowLabels: HTMLElement[] = [];
  grid.append(h("span", { class: "schiffe-label" }));
  for (let x = 0; x < SIZE; x++) {
    const l = h("span", { class: "schiffe-label" }, COLS[x]);
    colLabels.push(l);
    grid.append(l);
  }
  for (let y = 0; y < SIZE; y++) {
    const l = h("span", { class: "schiffe-label" }, String(y + 1));
    rowLabels.push(l);
    grid.append(l);
    for (let x = 0; x < SIZE; x++) {
      const c = h("div", { class: "schiffe-cell", "data-i": y * SIZE + x });
      cells.push(c);
      grid.append(c);
    }
  }
  const el = h("div", { class: "schiffe-board" }, grid, sweep ? h("div", { class: "schiffe-sweep" }) : null);
  return { el, grid, cells, colLabels, rowLabels };
}

/** Feldindex unter einem Finger/Mauszeiger (nur Zellen des angegebenen Felds) */
function cellAt(board: Board, clientX: number, clientY: number): number | null {
  const el = document.elementFromPoint(clientX, clientY);
  if (!(el instanceof HTMLElement) || !board.grid.contains(el)) return null;
  const i = el.dataset.i;
  return i === undefined ? null : Number(i);
}

function setClass(el: HTMLElement, cls: string): void {
  if (el.className !== cls) el.className = cls;
}

/** Schiff so verschieben, dass es ins Feld passt */
function clampShip(ship: PlacedShip): PlacedShip {
  const size = shipSpec(ship.id)?.size ?? 1;
  const maxX = ship.o === "h" ? SIZE - size : SIZE - 1;
  const maxY = ship.o === "v" ? SIZE - size : SIZE - 1;
  return { ...ship, x: Math.max(0, Math.min(maxX, ship.x)), y: Math.max(0, Math.min(maxY, ship.y)) };
}

function pips(size: number, hits = 0): HTMLElement {
  return h(
    "span",
    { class: "schiffe-pips", "aria-hidden": "true" },
    Array.from({ length: size }, (_, i) => h("span", { class: i < hits ? "hit" : "" })),
  );
}

// ------------------------------------------------------------------ UI

export default defineClient<View, Move>((root, api) => {
  injectStyle("schiffe", CSS);
  const sfx = new Sfx();

  // ---- Lokaler UI-Zustand (keine Spielregeln!)
  let s: GameUIState<View> | null = null;
  let tab: Tab = "fleet";
  let aim: number | null = null;
  let selected: string | null = null;
  let orient: Orientation = "h";
  let drag: Drag | null = null;
  /** Gerade gesendete Platzierung – wird bis zur Server-Antwort schon angezeigt */
  let optimistic: { ship: PlacedShip; until: number } | null = null;
  let lastSeq: number | null = null;
  let lastTurn: string | null | undefined;
  let lastPhase: string | null = null;
  let newCell: { board: string; cell: number; seq: number } | null = null;
  let tabTimer: number | undefined;
  let deadline = 0; // performance.now()-Zeitpunkt, an dem der Zug-Timer abläuft

  // ---- DOM (einmalig)
  const statusMain = h("span", { class: "schiffe-status-main" });
  const statusSub = h("span", { class: "schiffe-status-sub" });
  const timerBar = h("div", { class: "schiffe-timer", hidden: true });
  const soundBtn = h("button", {
    class: "icon-btn",
    type: "button",
    onclick: () => {
      sfx.toggle();
      renderSoundBtn();
    },
  });
  const status = h(
    "div",
    { class: "schiffe-status", role: "status", "aria-live": "polite" },
    h("div", { class: "schiffe-status-text" }, statusMain, statusSub),
    soundBtn,
    timerBar,
  );

  const tabRadar = h("button", { class: "schiffe-tab", type: "button", onclick: () => setTab("radar", true) });
  const tabFleet = h("button", { class: "schiffe-tab", type: "button", onclick: () => setTab("fleet", true) });
  const tabs = h("div", { class: "schiffe-tabs", role: "tablist" }, tabRadar, tabFleet);

  const own = makeBoard("own", false);
  const target = makeBoard("target", true);
  const ownTitle = h("div", { class: "schiffe-pane-title" });
  const targetTitle = h("div", { class: "schiffe-pane-title" });
  const ownPane = h("section", { class: "schiffe-pane" }, ownTitle, own.el);
  const targetPane = h("section", { class: "schiffe-pane" }, targetTitle, target.el);
  const flash = h("div", { class: "schiffe-flash", "aria-hidden": "true" });
  const stage = h("div", { class: "schiffe-stage" }, targetPane, ownPane, flash);

  const controls = h("div", { class: "schiffe-controls" });
  root.append(h("div", { class: "schiffe" }, status, tabs, stage, controls));

  // Kein Pull-to-Refresh / Überscrollen, solange das Spiel offen ist
  const prevOverscroll = document.documentElement.style.overscrollBehaviorY;
  document.documentElement.style.overscrollBehaviorY = "contain";

  // Audio erst nach Nutzer-Geste möglich
  const unlock = () => sfx.unlock();
  root.addEventListener("pointerdown", unlock);

  // Zug-Timer
  const timer = window.setInterval(renderTimer, 250);

  // ------------------------------------------------------------ Hilfen

  const v = () => s!.view;
  const name = (id: string | null) => s?.players.find((p) => p.id === id)?.name ?? "?";
  const isPlayer = () => v().role === "player";
  const me = () => s!.you;
  const opp = () => v().opponent;
  const myBoard = (): BoardView | null => (isPlayer() ? v().boards[me()] : null);
  const canPlace = () => isPlayer() && v().phase === "placement" && !myBoard()!.ready && s!.phase === "playing";
  const myTurn = () => isPlayer() && v().phase === "battle" && v().turn === me() && s!.phase === "playing";

  /** Eigene Schiffe inkl. noch nicht bestätigter Platzierung */
  function myShips(): PlacedShip[] {
    const ships = myBoard()?.ships ?? [];
    if (optimistic && performance.now() < optimistic.until) {
      const o = optimistic.ship;
      return [...ships.filter((x) => x.id !== o.id), o];
    }
    optimistic = null;
    return ships;
  }

  function send(move: Move) {
    sfx.unlock();
    api.sendMove(move);
  }

  function place(ship: PlacedShip): boolean {
    const err = placementError(myShips(), ship);
    if (err) {
      api.toast(err);
      navigator.vibrate?.(30);
      return false;
    }
    optimistic = { ship, until: performance.now() + 1500 };
    send({ type: "place", shipId: ship.id, x: ship.x, y: ship.y, o: ship.o });
    render();
    return true;
  }

  function rotate(shipId: string) {
    const cur = myShips().find((x) => x.id === shipId);
    if (!cur) {
      orient = orient === "h" ? "v" : "h";
      render();
      return;
    }
    const turned = clampShip({ ...cur, o: cur.o === "h" ? "v" : "h" });
    if (placementError(myShips(), turned)) return api.toast("Kein Platz zum Drehen");
    place(turned);
  }

  function setTab(t: Tab, byUser = false) {
    if (byUser) clearTimeout(tabTimer);
    tab = t;
    render();
  }

  // ------------------------------------------------------------ Eingabe: eigenes Feld (Platzieren)

  own.grid.addEventListener("pointerdown", (e) => {
    if (!s || !canPlace()) return;
    const i = cellAt(own, e.clientX, e.clientY);
    if (i === null) return;
    const ship = myShips().find((x) => cellsOf(x)?.includes(i));
    drag = {
      shipId: ship?.id ?? "",
      o: ship?.o ?? orient,
      grab: ship ? cellsOf(ship)!.indexOf(i) : 0,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      fromDock: false,
      target: null,
    };
    e.preventDefault();
  });

  function startDockDrag(e: PointerEvent, shipId: string) {
    if (!s || !canPlace()) return;
    const placed = myShips().find((x) => x.id === shipId);
    drag = {
      shipId,
      o: placed?.o ?? orient,
      grab: 0,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      fromDock: true,
      target: null,
    };
    e.preventDefault();
  }

  const onMove = (e: PointerEvent) => {
    if (drag) {
      if (!drag.shipId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 8) return;
      drag.moved = true;
      const i = cellAt(own, e.clientX, e.clientY);
      if (i === null) {
        drag.target = null;
      } else {
        const cx = i % SIZE;
        const cy = Math.floor(i / SIZE);
        const t = clampShip({
          id: drag.shipId,
          o: drag.o,
          x: drag.o === "h" ? cx - drag.grab : cx,
          y: drag.o === "v" ? cy - drag.grab : cy,
        });
        drag.target = { x: t.x, y: t.y };
      }
      selected = drag.shipId;
      renderOwn();
      return;
    }
    if (aiming) aimAt(e);
  };

  const onUp = (e: PointerEvent) => {
    if (aiming) return endAim(e);
    const d = drag;
    if (!d) return; // nicht neu zeichnen – sonst gehen Klicks auf Knöpfe verloren
    drag = null;
    if (!s || !canPlace()) return render();
    if (d.moved) {
      if (d.target) place({ id: d.shipId, o: d.o, ...d.target });
      else render();
      return;
    }
    // Tippen ohne Ziehen
    if (d.fromDock) {
      selected = selected === d.shipId ? null : d.shipId;
      return render();
    }
    const i = cellAt(own, e.clientX, e.clientY);
    if (d.shipId) {
      if (selected === d.shipId) rotate(d.shipId);
      else {
        selected = d.shipId;
        render();
      }
      return;
    }
    if (i !== null && selected) {
      const cur = myShips().find((x) => x.id === selected);
      place(clampShip({ id: selected, o: cur?.o ?? orient, x: i % SIZE, y: Math.floor(i / SIZE) }));
    } else if (i !== null) {
      api.toast("Wähle zuerst unten ein Schiff");
    }
  };

  const onCancel = () => {
    if (!drag && !aiming) return;
    drag = null;
    aiming = false;
    if (s) render();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);

  // ------------------------------------------------------------ Eingabe: Radar (Zielen + Feuer)

  let aiming = false;
  let aimBefore: number | null = null;
  let aimMoved = false;

  target.grid.addEventListener("pointerdown", (e) => {
    if (!s || !isPlayer() || v().phase !== "battle" || s.phase !== "playing") return;
    const i = cellAt(target, e.clientX, e.clientY);
    if (i === null) return;
    aiming = true;
    aimBefore = aim;
    aimMoved = false;
    e.preventDefault();
    aimAt(e);
  });

  function aimAt(e: PointerEvent) {
    const i = cellAt(target, e.clientX, e.clientY);
    if (i === null || i === aim) return;
    if (aim !== null) aimMoved = true;
    aim = i;
    renderTarget();
    renderControls();
  }

  function endAim(e: PointerEvent) {
    aiming = false;
    const i = cellAt(target, e.clientX, e.clientY);
    // Zweites Tippen auf das schon anvisierte Feld = Feuer
    if (i !== null && i === aimBefore && !aimMoved && myTurn()) fire();
  }

  function fire() {
    if (aim === null || !myTurn() || !s) return;
    const shot = v().boards[opp()!].shots.some((x) => x.cell === aim);
    if (shot) return api.toast(`Auf ${coord(aim)} hast du schon geschossen`);
    sfx.fire();
    send({ type: "fire", cell: aim });
  }

  // ------------------------------------------------------------ Rendering

  function renderSoundBtn() {
    soundBtn.textContent = sfx.enabled ? "🔊" : "🔇";
    soundBtn.setAttribute("aria-label", sfx.enabled ? "Ton aus" : "Ton an");
  }

  function renderTimer() {
    if (!s) return;
    const view = v();
    const active = view.phase === "battle" && s.phase === "playing";
    timerBar.hidden = !active;
    if (!active) return;
    const left = Math.max(0, deadline - performance.now());
    const frac = left / view.rules.turnLimitMs;
    timerBar.style.transform = `scaleX(${frac})`;
    timerBar.classList.toggle("low", left < 15_000);
    // Gegner trödelt: Button zum Übernehmen einblenden (Server prüft die Zeit selbst)
    const canClaim = isPlayer() && view.turn !== me() && left <= 0;
    if (canClaim !== controls.hasAttribute("data-claim")) renderControls();
  }

  function renderStatus() {
    const view = v();
    const prevMine = status.classList.contains("is-mine");
    let main = "";
    let sub = "";
    let warn = false;
    const oppPlayer = s!.players.find((p) => p.id === opp());
    if (view.phase === "placement") {
      if (!isPlayer()) {
        main = "Flotten werden aufgestellt";
        sub = view.fighters.map((id) => `${name(id)}: ${view.boards[id].ready ? "bereit ✓" : "stellt auf…"}`).join(" · ");
      } else if (myBoard()!.ready) {
        main = "Bereit ✓";
        sub = view.boards[opp()!].ready ? "Gleich geht's los…" : `Warte auf ${name(opp())}…`;
      } else {
        main = "Stell deine Flotte auf";
        sub = view.boards[opp()!].ready ? `${name(opp())} ist schon bereit` : `${name(opp())} stellt auch noch auf`;
      }
    } else if (view.phase === "battle") {
      if (!isPlayer()) {
        main = `${name(view.turn)} ist dran`;
        sub = `${name(view.fighters[0])} gegen ${name(view.fighters[1])}`;
      } else if (view.turn === me()) {
        main = "Du bist dran!";
        sub = aim === null ? "Tippe aufs Radar, um zu zielen" : `Ziel ${coord(aim)} – Feuer frei`;
      } else {
        main = `${name(opp())} zielt…`;
        sub = "Deine Flotte ist unter Beschuss";
      }
    } else {
      const won = view.winner === me();
      main = !isPlayer() ? `${name(view.winner)} gewinnt` : won ? "Sieg! 🏆" : "Versenkt…";
      sub = view.resignedBy ? `${name(view.resignedBy)} hat aufgegeben` : "Alle Schiffe versenkt";
    }
    if (isPlayer() && oppPlayer && !oppPlayer.connected && view.phase !== "over") {
      sub = `⚠ ${oppPlayer.name} ist offline – wartet auf Wiederverbindung`;
      warn = true;
    }
    statusMain.textContent = main;
    statusSub.textContent = sub;
    statusSub.classList.toggle("warn", warn);
    const mine = myTurn();
    status.classList.toggle("is-mine", mine);
    if (mine !== prevMine || (lastTurn !== undefined && lastTurn !== view.turn)) {
      status.classList.remove("flip");
      void status.offsetWidth; // Animation neu starten
      status.classList.add("flip");
    }
  }

  function renderTabs() {
    const view = v();
    const battle = view.phase !== "placement";
    tabs.hidden = !battle;
    stage.classList.toggle("split", battle);
    tabs.classList.toggle("split", battle);
    if (!battle) {
      targetPane.hidden = true;
      ownPane.hidden = false;
      return;
    }
    if (isPlayer()) {
      replace(tabRadar, "🎯 Radar");
      replace(tabFleet, "🚢 Flotte");
    } else {
      replace(tabRadar, `🎯 ${name(view.fighters[1])}`);
      replace(tabFleet, `🎯 ${name(view.fighters[0])}`);
    }
    tabRadar.classList.toggle("on", tab === "radar");
    tabFleet.classList.toggle("on", tab === "fleet");
    tabRadar.setAttribute("aria-selected", String(tab === "radar"));
    tabFleet.setAttribute("aria-selected", String(tab === "fleet"));
    targetPane.hidden = tab !== "radar";
    ownPane.hidden = tab !== "fleet";
  }

  /** Zellen eines Spielfelds einfärben */
  function paint(board: Board, boardOwner: string, ships: PlacedShip[], data: BoardView, opts: {
    revealAll: boolean;
    ghost?: PlacedShip | null;
    aim?: number | null;
  }) {
    const cls = Array.from({ length: SIZE * SIZE }, () => "schiffe-cell");
    const sunk = new Set(data.sunk);
    const hitSet = new Set(data.shots.filter((x) => x.hit).map((x) => x.cell));
    for (const ship of ships) {
      const cells = cellsOf(ship);
      if (!cells) continue;
      const isSunk = sunk.has(ship.id);
      const hiddenSurvivor = !isSunk && boardOwner !== me() && opts.revealAll;
      cells.forEach((c, k) => {
        let x = hiddenSurvivor && !hitSet.has(c) ? " reveal" : ` ship ${ship.o}`;
        if (k === 0) x += " bow";
        if (k === cells.length - 1) x += " stern";
        if (isSunk) x += " sunk";
        if (ship.id === selected && canPlace()) x += " selected";
        cls[c] += x;
      });
    }
    for (const shot of data.shots) {
      if (!cls[shot.cell].includes(" sunk")) cls[shot.cell] += shot.hit ? " hit" : " miss";
      if (newCell && newCell.board === boardOwner && newCell.cell === shot.cell) cls[shot.cell] += " new";
    }
    if (opts.ghost) {
      const ok = placementError(ships, opts.ghost) === null;
      for (const c of cellsOf(opts.ghost) ?? []) cls[c] += ok ? " ghost-ok" : " ghost-bad";
    }
    const a = opts.aim ?? null;
    if (a !== null) {
      for (let k = 0; k < SIZE; k++) {
        cls[Math.floor(a / SIZE) * SIZE + k] += " aim-line";
        cls[k * SIZE + (a % SIZE)] += " aim-line";
      }
      cls[a] += " aim" + (data.shots.some((x) => x.cell === a) ? " shot" : "");
    }
    board.cells.forEach((el, i) => setClass(el, cls[i]));
    board.colLabels.forEach((l, x) => l.classList.toggle("hl", a !== null && a % SIZE === x));
    board.rowLabels.forEach((l, y) => l.classList.toggle("hl", a !== null && Math.floor(a / SIZE) === y));
  }

  function renderOwn() {
    const view = v();
    // Zuschauer: „eigenes“ Feld = Feld von Kämpfer 1
    const ownerId = isPlayer() ? me() : view.fighters[0];
    const data = view.boards[ownerId];
    const ships = isPlayer() ? myShips() : data.ships;
    let ghost: PlacedShip | null = null;
    if (drag?.moved && drag.target) ghost = { id: drag.shipId, o: drag.o, ...drag.target };
    paint(own, ownerId, ghost ? ships.filter((x) => x.id !== ghost!.id) : ships, data, {
      revealAll: view.phase === "over",
      ghost,
    });
    if (ghost) {
      // Original-Position halb durchsichtig zeigen
      const orig = ships.find((x) => x.id === ghost!.id);
      for (const c of (orig && cellsOf(orig)) ?? []) own.cells[c].classList.add("ship", "lifting");
    }
    const hits = data.shots.filter((x) => x.hit).length;
    replace(
      ownTitle,
      h("span", null, isPlayer() ? (view.phase === "placement" ? "Deine Aufstellung" : "Deine Flotte") : "Feld von"),
      h("strong", null, isPlayer() ? (view.phase === "placement" ? `${ships.length}/${view.fleet.length} Schiffe` : `${hits} Treffer kassiert`) : name(ownerId)),
    );
  }

  function renderTarget() {
    const view = v();
    if (view.phase === "placement") return;
    const ownerId = isPlayer() ? opp()! : view.fighters[1];
    const data = view.boards[ownerId];
    paint(target, ownerId, data.ships, data, {
      revealAll: view.phase === "over",
      aim: isPlayer() && view.phase === "battle" ? aim : null,
    });
    target.el.classList.toggle("idle", !myTurn());
    replace(
      targetTitle,
      h("span", null, isPlayer() ? "Radar" : "Feld von"),
      h("strong", null, isPlayer() ? `Gewässer von ${name(ownerId)}` : name(ownerId)),
    );
  }

  function fleetList(boardOwner: string): HTMLElement {
    const view = v();
    const data = view.boards[boardOwner];
    const sunk = new Set(data.sunk);
    const hits = new Set(data.shots.filter((x) => x.hit).map((x) => x.cell));
    const mine = boardOwner === me();
    return h(
      "div",
      { class: "schiffe-fleetlist" },
      view.fleet.map((spec) => {
        const ship = data.ships.find((x) => x.id === spec.id);
        // Treffer pro Schiff kennt man nur bei der eigenen Flotte
        const n = mine && ship ? (cellsOf(ship) ?? []).filter((c) => hits.has(c)).length : sunk.has(spec.id) ? spec.size : 0;
        return h(
          "span",
          { class: `schiffe-fleetitem${sunk.has(spec.id) ? " sunk" : ""}` },
          spec.name,
          pips(spec.size, n),
        );
      }),
    );
  }

  function renderControls() {
    const view = v();
    controls.removeAttribute("data-claim");
    if (s!.phase === "finished" || view.phase === "over") return replace(controls, statsCard());

    if (view.phase === "placement") {
      if (!isPlayer()) return replace(controls, h("p", { class: "schiffe-hint" }, "Du schaust zu. Gleich beginnt die Schlacht."));
      const board = myBoard()!;
      const oppReady = view.boards[opp()!].ready;
      const readyLine = h(
        "div",
        { class: "schiffe-ready" },
        h("span", { class: `dot ${oppReady ? "on" : "off"}` }),
        `${name(opp())}: ${oppReady ? "bereit" : "stellt noch auf"}`,
      );
      if (board.ready) {
        return replace(
          controls,
          h("button", { class: "btn btn-lg", type: "button", onclick: () => send({ type: "ready", ready: false }) }, "✎ Aufstellung ändern"),
          readyLine,
        );
      }
      const ships = myShips();
      const complete = ships.length === view.fleet.length;
      const sel = selected ? ships.find((x) => x.id === selected) : null;
      const curO = sel?.o ?? orient;
      return replace(
        controls,
        h(
          "div",
          { class: "schiffe-dock" },
          view.fleet.map((spec) => {
            const placed = ships.some((x) => x.id === spec.id);
            return h(
              "button",
              {
                class: `schiffe-dock-ship${placed ? " placed" : ""}${selected === spec.id ? " selected" : ""}`,
                type: "button",
                "aria-pressed": String(selected === spec.id),
                onpointerdown: (e: PointerEvent) => startDockDrag(e, spec.id),
                // Tastatur (Enter/Leertaste): auswählen
                onclick: (e: MouseEvent) => {
                  if (e.detail !== 0) return;
                  selected = selected === spec.id ? null : spec.id;
                  render();
                },
              },
              `${placed ? "✓ " : ""}${spec.name}`,
              pips(spec.size),
            );
          }),
        ),
        h(
          "p",
          { class: "schiffe-hint" },
          selected
            ? `${shipSpec(selected)?.name}: aufs Feld tippen oder ziehen. Nochmal tippen = drehen.`
            : "Schiff wählen, dann aufs Feld tippen – oder direkt ziehen.",
        ),
        h(
          "div",
          { class: "schiffe-row" },
          h(
            "button",
            { class: "btn", type: "button", onclick: () => (selected ? rotate(selected) : ((orient = orient === "h" ? "v" : "h"), render())) },
            curO === "h" ? "↻ Drehen" : "↻ Drehen",
          ),
          h("button", { class: "btn", type: "button", onclick: () => ((selected = null), send({ type: "random" })) }, "🎲 Zufall"),
          h(
            "button",
            {
              class: "btn",
              type: "button",
              disabled: !ships.length,
              onclick: () => ((selected = null), send({ type: "reset" })),
            },
            "Leeren",
          ),
        ),
        h(
          "button",
          {
            class: "btn btn-primary btn-lg",
            type: "button",
            disabled: !complete,
            onclick: () => ((selected = null), send({ type: "ready", ready: true })),
          },
          complete ? "Bereit ✓" : `Noch ${view.fleet.length - ships.length} Schiff${view.fleet.length - ships.length === 1 ? "" : "e"}`,
        ),
        readyLine,
      );
    }

    // ---- Kampf
    if (!isPlayer()) {
      return replace(controls, h("p", { class: "schiffe-hint" }, "Du schaust zu – Schiffe siehst du erst, wenn sie versenkt sind."));
    }
    const oppId = opp()!;
    const mine = myTurn();
    const already = aim !== null && view.boards[oppId].shots.some((x) => x.cell === aim);
    const left = deadline - performance.now();
    const canClaim = view.turn !== me() && left <= 0;
    if (canClaim) controls.setAttribute("data-claim", "");
    replace(
      controls,
      h(
        "div",
        { class: "schiffe-firebar" },
        h("div", { class: "schiffe-aim" }, aim === null ? "–" : coord(aim), h("small", null, "Ziel")),
        h(
          "button",
          {
            class: "btn btn-lg schiffe-fire",
            type: "button",
            disabled: !mine || aim === null || already,
            onclick: () => {
              if (tab !== "radar") return setTab("radar", true);
              fire();
            },
          },
          !mine ? `Warte auf ${name(oppId)}…` : already ? "Schon beschossen" : aim === null ? "Ziel wählen" : `🔥 Feuer auf ${coord(aim)}`,
        ),
      ),
      canClaim
        ? h(
            "button",
            { class: "btn", type: "button", onclick: () => send({ type: "claimTurn" }) },
            `⏱ ${name(oppId)} braucht zu lange – Zug übernehmen`,
          )
        : null,
      h("p", { class: "label" }, tab === "radar" ? `Flotte von ${name(oppId)}` : "Deine Flotte"),
      fleetList(tab === "radar" ? oppId : me()),
      h(
        "button",
        {
          class: "btn btn-ghost btn-small schiffe-resign",
          type: "button",
          onclick: () => confirm("Wirklich aufgeben?") && send({ type: "resign" }),
        },
        "🏳 Aufgeben",
      ),
    );
  }

  function statsCard(): HTMLElement {
    const view = v();
    const [a, b] = isPlayer() ? [me(), opp()!] : [view.fighters[0], view.fighters[1]];
    const row = (label: string, f: (id: string) => string) =>
      [h("span", null, label), h("span", { class: "v" }, f(a)), h("span", { class: "v" }, f(b))];
    const st = view.stats;
    const quote = (id: string) => (st[id].shots ? `${Math.round((st[id].hits / st[id].shots) * 100)} %` : "–");
    const won = view.winner === me();
    return h(
      "section",
      { class: "card stack" },
      isPlayer()
        ? h("p", { class: `schiffe-outcome ${won ? "win" : "lose"}` }, won ? "🏆 Seeschlacht gewonnen" : "🌊 Deine Flotte liegt am Meeresgrund")
        : h("p", { class: "schiffe-outcome" }, `🏆 ${name(view.winner)} gewinnt`),
      h(
        "div",
        { class: "schiffe-stats" },
        h("span"),
        h("span", { class: "h" }, isPlayer() ? "Du" : name(a)),
        h("span", { class: "h" }, name(b)),
        row("Schüsse", (id) => String(st[id].shots)),
        row("Treffer", (id) => String(st[id].hits)),
        row("Trefferquote", quote),
        row("Versenkt", (id) => `${st[id].sunk}/${view.fleet.length}`),
        row("Schiffe übrig", (id) => String(st[id].shipsLeft)),
      ),
      h("p", { class: "muted small center" }, "Aufgedeckt: Auf dem Radar siehst du jetzt alle Schiffe."),
    );
  }

  function showFlash(kind: "miss" | "hit" | "sunk", text: string, sub: string) {
    flash.className = `schiffe-flash ${kind}`;
    replace(flash, text, h("small", null, sub));
    void flash.offsetWidth;
    flash.classList.add("show");
  }

  function render() {
    if (!s) return;
    renderStatus();
    renderTabs();
    renderOwn();
    renderTarget();
    renderControls();
    renderSoundBtn();
  }

  /** Neue Ereignisse erkennen: Schuss (Animation, Sound, Einblendung), Zugwechsel, Phasenwechsel */
  function handleEvents(prev: View | null, view: View) {
    const first = lastSeq === null;
    const shot = view.lastShot;
    newCell = null;
    if (shot && !first && shot.seq !== lastSeq) {
      newCell = { board: shot.target, cell: shot.cell, seq: shot.seq };
      const byMe = shot.by === s!.you;
      const atMe = shot.target === s!.you;
      const where = coord(shot.cell);
      const shipName = shot.shipId ? shipSpec(shot.shipId)?.name ?? "Schiff" : "";
      const delay = byMe ? 0.18 : 0;
      if (!byMe && isPlayer()) sfx.fire();
      if (shot.result === "miss") {
        sfx.splash(delay + 0.05);
        showFlash("miss", "Wasser", `${atMe ? `${name(shot.by)} verfehlt` : byMe ? "Daneben" : name(shot.by)} · ${where}`);
      } else if (shot.result === "hit") {
        sfx.hit(delay);
        showFlash("hit", "Treffer!", `${atMe ? "Dein Schiff wurde getroffen" : name(shot.by)} · ${where}`);
      } else {
        sfx.sunk(delay);
        showFlash("sunk", "Versenkt!", `${atMe ? `Dein ${shipName}` : shipName} · ${where}`);
      }
      if (atMe && shot.result !== "miss") navigator.vibrate?.(shot.result === "sunk" ? [80, 60, 160] : 90);

      // Ansicht führen: Wer beschossen wurde, sieht kurz die eigene Flotte, dann wieder das Radar
      if (atMe) {
        clearTimeout(tabTimer);
        tab = "fleet";
        if (view.phase === "battle" && view.turn === s!.you) {
          tabTimer = window.setTimeout(() => setTab("radar"), 1400);
        }
      }
      if (byMe && aim === shot.cell) aim = null;
    }
    if (shot) lastSeq = shot.seq;
    else if (first) lastSeq = 0;

    // Kampfbeginn: wer anfängt, sieht das Radar
    if (prev?.phase === "placement" && view.phase === "battle") {
      tab = view.turn === s!.you || !isPlayer() ? "radar" : "fleet";
      if (view.turn === s!.you) sfx.turn();
    } else if (first) {
      tab = view.phase === "placement" ? "fleet" : view.turn === s!.you ? "radar" : isPlayer() ? "fleet" : "radar";
    } else if (lastTurn !== view.turn && view.turn === s!.you && !(shot && shot.target === s!.you && shot.seq !== prev?.lastShot?.seq)) {
      sfx.turn();
    }
    if (view.phase === "over" && lastPhase !== "over" && !first) {
      clearTimeout(tabTimer);
      tab = "radar";
      if (isPlayer()) navigator.vibrate?.(view.winner === s!.you ? [60, 40, 60, 40, 200] : 300);
    }
    lastPhase = view.phase;
  }

  renderSoundBtn();

  return {
    update(state) {
      const prev = s?.view ?? null;
      s = state;
      const view = state.view;
      deadline = performance.now() + view.turnRemainingMs;
      if (optimistic && prev && JSON.stringify(prev.boards) !== JSON.stringify(view.boards)) optimistic = null;
      if (view.phase !== "placement") {
        selected = null;
        drag = null;
      }
      handleEvents(prev, view);
      render();
      lastTurn = view.turn;
    },
    destroy() {
      clearInterval(timer);
      clearTimeout(tabTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      root.removeEventListener("pointerdown", unlock);
      document.documentElement.style.overscrollBehaviorY = prevOverscroll;
      sfx.close();
    },
  };
});
