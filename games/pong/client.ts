/**
 * Vier-Eck-Pong – Client-UI.
 *
 * Wer simuliert? Der Browser des Hosts (view.hostId) rechnet die Ball-Physik (logic.ts)
 * für alle: Schläger von Gästen am Host-Gerät und Bots steuert er selbst, Mitspieler auf
 * eigenen Geräten schicken ihre Schlägerposition per Relay. Der Host schickt ~20× pro
 * Sekunde Ball + Schläger zurück; Mitspieler sagen den Ball dazwischen voraus.
 * Tore meldet der Host als Zug an den Server – Leben/Punkte zählt NUR der Server.
 *
 * Steuerung: Tastatur (pro Seite eigene Tasten, anpassbar), Knöpfe am Bildschirm
 * oder Schläger mit dem Finger/der Maus ziehen.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import type { Move, View } from "./server";
import {
  BALL_SPEED,
  PAD_MAX,
  PAD_MIN,
  PAD_SPEED,
  SIZE,
  STUCK_SECONDS,
  axisOf,
  botControl,
  local,
  movePad,
  newWorld,
  serve,
  stepBall,
  type GameEvent,
  type PadControl,
  type World,
} from "./logic";
import {
  BOT_LABEL,
  MODE_LABEL,
  SIDES,
  SIDE_LABEL,
  SPEED_LABEL,
  TARGETS,
  isSide,
  type BotLevel,
  type Config,
  type Mode,
  type Seat,
  type Side,
  type Speed,
} from "./rules";
import { Renderer, SIDE_VAR, rot, rotationFor, screenSide, type Frame, type SideInfo } from "./client-render";
import { Sfx } from "./client-sound";
import { frameLoop } from "../../client/power";

const CSS = `
.pong { display: grid; gap: var(--space-3); }
.pong-hud { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }
.pong-chip {
  display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3);
  background: var(--glass); border: 1px solid var(--glass-border); border-radius: 999px;
  box-shadow: var(--shadow); font-weight: 700; min-height: 40px;
 transition: transform .2s, opacity .2s;
}
.pong-chip.is-out { opacity: .5; text-decoration: line-through; }
.pong-chip.is-you { outline: 3px solid var(--pc); outline-offset: 1px; }
.pong-chip.is-bump { animation: pong-bump .45s; }
.pong-dot { width: 14px; height: 14px; border-radius: 50%; background: var(--pc); flex: none;
  box-shadow: 0 0 0 3px var(--surface); }
.pong-chip-score { font-variant-numeric: tabular-nums; color: var(--muted); font-weight: 800; }
.pong-stage {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto auto auto;
  align-items: center; justify-items: center; gap: var(--space-2);
}
.pong-slot { display: flex; gap: var(--space-2); justify-content: center; }
.pong-slot:empty { display: none; }
.pong-slot-top { grid-area: 1 / 2; } .pong-slot-bottom { grid-area: 3 / 2; }
.pong-slot-left { grid-area: 2 / 1; flex-direction: column; } .pong-slot-right { grid-area: 2 / 3; flex-direction: column; }
.pong-wrap { grid-area: 2 / 2; position: relative; width: min(100%, max(250px, calc(100dvh - 300px))); aspect-ratio: 1; }
.pong-canvas { width: 100%; height: 100%; display: block; border-radius: var(--radius-lg);
  box-shadow: var(--shadow); touch-action: none; user-select: none; -webkit-user-select: none; }
.pong-btn {
  min-width: var(--tap); min-height: var(--tap); border-radius: var(--radius); border: none;
  background: var(--pc); color: var(--on-accent); font-size: 1.4rem; font-weight: 900;
  touch-action: none; user-select: none; -webkit-user-select: none; box-shadow: var(--shadow);
  transition: transform .06s;
}
.pong-slot-top .pong-btn, .pong-slot-bottom .pong-btn { min-width: 34vw; max-width: 180px; min-height: 56px; }
.pong-slot-left .pong-btn, .pong-slot-right .pong-btn { min-height: 76px; width: 48px; min-width: 48px; font-size: 1.1rem; }
.pong-btn.is-down { transform: scale(.94); filter: brightness(1.15); }
.pong-keys { display: flex; gap: var(--space-1); align-items: center; font-size: .85rem; color: var(--muted); }
.pong-slot-left .pong-keys, .pong-slot-right .pong-keys { flex-direction: column; }
.pong-kbd {
  display: inline-grid; place-items: center; min-width: 30px; height: 30px; padding: 0 6px;
  border-radius: 8px; background: var(--surface); border: 1px solid var(--border);
  border-bottom-width: 3px; font-weight: 800; color: var(--text); font-size: .9rem;
}
.pong-toolbar { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }
.pong-toolbar .btn { min-width: var(--tap); }
.pong-rules { text-align: center; }
.pong-setup { display: grid; gap: var(--space-4); }
.pong-sides { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: var(--space-3); align-items: center; }
.pong-preview { width: 130px; height: 130px; border-radius: var(--radius); box-shadow: var(--shadow); }
.pong-rows { display: grid; gap: var(--space-2); }
.pong-row { display: grid; grid-template-columns: auto 4.2rem minmax(0, 1fr); gap: var(--space-2); align-items: center; }
.pong-row .input, .pong-row .btn { min-height: 44px; font-size: 16px; width: 100%; padding-block: 0; }
.pong-row-who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
.pong-presets { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.pong-presets .btn { flex: 1 1 140px; }
.pong-seg { display: flex; flex-wrap: wrap; gap: var(--space-1); }
.pong-seg .btn { flex: 1 1 0; min-width: 0; padding-inline: var(--space-2); }
.pong-seg .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.pong-keyrow { display: grid; grid-template-columns: auto 4.2rem 1fr auto; gap: var(--space-2); align-items: center; }
@media (max-width: 380px) {
  .pong-sides { grid-template-columns: 1fr; justify-items: center; }
  .pong-rows { width: 100%; }
}
@keyframes pong-bump { 30% { transform: scale(1.15); } }
@media (prefers-reduced-motion: reduce) { .pong-chip.is-bump { animation: none; } }
`;

// ------------------------------------------------------------------ Tastenbelegung

type Bindings = Record<Side, [string, string]>;
const KEY_STORE = "pong-keys";
/** Belegung in Bildschirm-Richtung: [links/hoch, rechts/runter] */
const DEFAULT_KEYS: Bindings = {
  bottom: ["ArrowLeft", "ArrowRight"],
  top: ["KeyA", "KeyD"],
  left: ["KeyW", "KeyS"],
  right: ["ArrowUp", "ArrowDown"],
};

function loadKeys(): Bindings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY_STORE) ?? "null") as Partial<Bindings> | null;
    if (raw && typeof raw === "object") {
      const out = { ...DEFAULT_KEYS };
      for (const s of SIDES) {
        const v = raw[s];
        if (Array.isArray(v) && v.length === 2 && v.every((k) => typeof k === "string" && k.length < 30)) {
          out[s] = [v[0], v[1]];
        }
      }
      return out;
    }
  } catch {
    /* egal */
  }
  return { ...DEFAULT_KEYS };
}

function saveKeys(k: Bindings): void {
  try {
    localStorage.setItem(KEY_STORE, JSON.stringify(k));
  } catch {
    /* egal */
  }
}

function keyLabel(code: string): string {
  const arrows: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
  if (arrows[code]) return arrows[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num${code.slice(6)}`;
  const names: Record<string, string> = { Space: "␣", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'" };
  return names[code] ?? code;
}

// ------------------------------------------------------------------ Hilfen

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const cssVar = (n: string) => `var(${n})`;

type SimMode = "idle" | "countdown" | "live" | "goal";
const MODES: SimMode[] = ["idle", "countdown", "live", "goal"];

/** Kompakte Ereignisse fürs Netz */
type NetEvent = ["h", Side, number, number, number] | ["w", number, number] | ["g", Side, Side | null, number, number] | ["s"];

interface WorldMsg {
  t: "w";
  r: number;
  m: number;
  cd: number;
  b: [number, number, number, number];
  p: number[];
  lt: Side | null;
  e: NetEvent[];
}

function aliveSides(v: View): Side[] {
  return SIDES.filter((s) => v.seats[s].kind !== "wall" && !v.out.includes(s));
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("pong", CSS);
  const sfx = new Sfx();
  let keys = loadKeys();
  const coarse = matchMedia("(pointer: coarse)").matches;

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  let roomPhase: "playing" | "finished" | "lobby" = "playing";

  // ---------------------------------------------------------------- DOM

  const setupEl = h("div", { class: "pong-setup" });
  const hud = h("div", { class: "pong-hud", "aria-live": "polite" });
  const canvas = h("canvas", { class: "pong-canvas", "aria-label": "Spielfeld" });
  const wrap = h("div", { class: "pong-wrap" }, canvas);
  const slots: Record<Side, HTMLElement> = {
    top: h("div", { class: "pong-slot pong-slot-top" }),
    bottom: h("div", { class: "pong-slot pong-slot-bottom" }),
    left: h("div", { class: "pong-slot pong-slot-left" }),
    right: h("div", { class: "pong-slot pong-slot-right" }),
  };
  const stage = h("div", { class: "pong-stage" }, slots.top, slots.left, wrap, slots.right, slots.bottom);
  const toolbar = h("div", { class: "pong-toolbar" });
  const rulesLine = h("p", { class: "muted small pong-rules" });
  const playEl = h("div", { class: "pong", hidden: true }, hud, stage, toolbar, rulesLine);
  root.append(h("div", { class: "pong" }, setupEl, playEl));

  const renderer = new Renderer(canvas);
  const ro = new ResizeObserver(() => renderer.resize(wrap.clientWidth));
  ro.observe(wrap);
  const onTheme = () => {
    renderer.readColors();
    previewRenderer?.readColors();
    if (view?.phase === "setup") renderSetup();
  };
  window.addEventListener("themechange", onTheme);

  // ---------------------------------------------------------------- Wer ist wer?

  const isSim = () => !!view && view.hostId === you;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";

  /** Seiten, die DIESES Gerät steuert (auch ausgeschiedene – für die Drehung) */
  function mySides(): Side[] {
    if (!view) return [];
    const v = view;
    return SIDES.filter((s) => {
      const seat = v.seats[s];
      if (seat.kind === "player") return seat.id === you;
      return seat.kind === "guest" && v.hostId === you;
    });
  }
  const activeMine = () => mySides().filter((s) => !view!.out.includes(s));
  /** Drehung: Spielt hier genau eine Person, steht ihr Schläger unten. */
  const rotation = () => {
    const mine = mySides();
    return mine.length === 1 ? rotationFor(mine[0]) : 0;
  };

  function seatName(seat: Seat, side: Side): string {
    switch (seat.kind) {
      case "player":
        return nameOf(seat.id);
      case "guest":
        return `Gast ${SIDE_LABEL[side]}`;
      case "bot":
        return `Bot ${SIDE_LABEL[side]}`;
      case "wall":
        return "Wand";
    }
  }

  function scoreText(side: Side): string {
    if (!view) return "";
    if (view.config.mode === "lives") return view.out.includes(side) ? "raus" : `❤️ ${view.lives[side]}`;
    return `⭐ ${view.points[side]}`;
  }

  /** Ist ein Mitspieler auf seiner Seite gerade weg? Dann übernimmt ein Bot. */
  function botTakesOver(side: Side, now: number): boolean {
    const seat = view!.seats[side];
    if (seat.kind === "bot") return true;
    if (seat.kind !== "player" || seat.id === you) return false;
    const p = players.find((x) => x.id === seat.id);
    const r = remote[side];
    return !p?.connected || !r || now - r.at > 3000;
  }

  // ---------------------------------------------------------------- Eingaben

  const held = new Set<string>();
  const btnDir: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };
  const drags = new Map<number, { side: Side; target: number }>();

  /** Richtung auf dem Bildschirm (-1 = links/hoch, +1 = rechts/runter) */
  function screenDir(side: Side): number {
    const [m, p] = keys[side];
    let minus = held.has(m);
    let plus = held.has(p);
    if (mySides().length === 1) {
      // Allein an diesem Gerät: Pfeile und A/D gehen immer
      minus ||= held.has("ArrowLeft") || held.has("KeyA");
      plus ||= held.has("ArrowRight") || held.has("KeyD");
    }
    return clamp((plus ? 1 : 0) - (minus ? 1 : 0) + btnDir[side], -1, 1);
  }

  /** Bildschirm-Richtung → Richtung entlang der Schläger-Achse in der Welt */
  function worldDir(side: Side, dir: number): number {
    if (!dir) return 0;
    const k = rotation();
    const ss = screenSide(side, k);
    const horiz = ss === "bottom" || ss === "top";
    const [wx, wy] = rot(horiz ? dir : 0, horiz ? 0 : dir, 4 - k);
    return Math.sign(axisOf(side) === "x" ? wx : wy);
  }

  function localControl(side: Side): PadControl {
    for (const d of drags.values()) if (d.side === side) return { target: d.target, speed: PAD_SPEED };
    return { dir: worldDir(side, screenDir(side)) };
  }

  /** Bildschirm-Punkt (Pixel im Canvas) → Weltkoordinaten */
  function toWorld(e: PointerEvent): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * SIZE - SIZE / 2;
    const sy = ((e.clientY - r.top) / r.height) * SIZE - SIZE / 2;
    const [x, y] = rot(sx, sy, 4 - rotation());
    return { x: x + SIZE / 2, y: y + SIZE / 2 };
  }

  const canSteer = () => !!view && view.phase === "play" && roomPhase === "playing";

  canvas.addEventListener("pointerdown", (e) => {
    sfx.unlock();
    if (!canSteer()) return;
    const mine = activeMine();
    if (!mine.length) return;
    const p = toWorld(e);
    // Nächstgelegene eigene Seite übernimmt den Finger
    const side = mine.reduce((best, s) =>
      local({ x: p.x, y: p.y, vx: 0, vy: 0 }, s).d < local({ x: p.x, y: p.y, vx: 0, vy: 0 }, best).d ? s : best,
    );
    drags.set(e.pointerId, { side, target: axisOf(side) === "x" ? p.x : p.y });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* egal */
    }
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    const d = drags.get(e.pointerId);
    if (!d) return;
    const p = toWorld(e);
    d.target = axisOf(d.side) === "x" ? p.x : p.y;
  });
  const endDrag = (e: PointerEvent) => drags.delete(e.pointerId);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("lostpointercapture", endDrag);

  const boundCodes = () => new Set([...Object.values(keys).flat(), "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (capture) return;
    if (!canSteer() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    sfx.unlock();
    if (e.code === "Space" || e.code === "KeyP") {
      if (!e.repeat) togglePause();
      e.preventDefault();
      return;
    }
    held.add(e.code);
    if (boundCodes().has(e.code)) e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent) => held.delete(e.code);
  const onBlur = () => {
    held.clear();
    for (const s of SIDES) btnDir[s] = 0;
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // ---------------------------------------------------------------- Simulation (Host) & Netz

  let world: World = newWorld();
  let mode: SimMode = "idle";
  let serveAt = 0;
  let simRound = -1;
  let pending: { rally: number; side: Side; by: Side | null; sentAt: number } | null = null;
  const noise: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };
  const remote: Partial<Record<Side, { target: number; at: number }>> = {};
  let queued: NetEvent[] = [];
  let lastBroadcast = 0;
  let lastBeep = 0;
  // Mitspieler-Seite
  let netAt = 0;
  const netPads: Record<Side, number> = { bottom: SIZE / 2, top: SIZE / 2, left: SIZE / 2, right: SIZE / 2 };
  let lastPadSend = 0;
  let lastPadSent = -1;
  let lastWallSound = 0;

  const rerollNoise = () => {
    for (const s of SIDES) noise[s] = Math.random() * 2 - 1;
  };

  function startCountdown(now: number, ms: number): void {
    mode = "countdown";
    serveAt = now + ms;
    lastBeep = Math.ceil(ms / 1000) + 1;
  }

  function activeMap(): Record<Side, boolean> {
    const alive = aliveSides(view!);
    return { bottom: alive.includes("bottom"), top: alive.includes("top"), left: alive.includes("left"), right: alive.includes("right") };
  }

  function controlFor(side: Side, now: number): PadControl {
    const v = view!;
    const seat = v.seats[side];
    if ((seat.kind === "player" && seat.id === you) || seat.kind === "guest") return localControl(side);
    if (botTakesOver(side, now)) return botControl(world, side, v.config.bot, noise[side]);
    return { target: remote[side]!.target, speed: PAD_SPEED * 1.3 };
  }

  function emit(ev: NetEvent): void {
    if (queued.length < 24) queued.push(ev);
  }

  function simTick(now: number, dt: number): void {
    const v = view!;
    if (v.paused) return;
    const alive = aliveSides(v);
    for (const s of alive) movePad(world, s, controlFor(s, now), dt);

    if (mode === "countdown") {
      countdownBeep(now);
      if (now >= serveAt) {
        const target = alive[Math.floor(Math.random() * alive.length)] ?? "bottom";
        serve(world, target, v.config.speed, Math.random);
        rerollNoise();
        mode = "live";
        renderer.resetTrail();
        emit(["s"]);
      }
    } else if (mode === "live") {
      // Mitspieler auf eigenen Geräten: etwas großzügigere Trefferfläche (Netz-Verzögerung)
      const tolerance: Partial<Record<Side, number>> = {};
      for (const s of alive) {
        const seat = v.seats[s];
        if (seat.kind === "player" && seat.id !== you && !botTakesOver(s, now)) tolerance[s] = 22;
      }
      const events = stepBall(world, dt, { speed: v.config.speed, active: activeMap(), tolerance });
      for (const ev of events) {
        effect(ev, now);
        if (ev.k === "hit") {
          rerollNoise();
          emit(["h", ev.side, Math.round(ev.x), Math.round(ev.y), Math.round(ev.speed)]);
        } else if (ev.k === "wall") emit(["w", Math.round(ev.x), Math.round(ev.y)]);
        else {
          emit(["g", ev.side, ev.by, Math.round(ev.x), Math.round(ev.y)]);
          mode = "goal";
          pending = { rally: v.rally, side: ev.side, by: ev.by, sentAt: now };
          api.sendMove({ type: "goal", rally: v.rally, side: ev.side, by: ev.by });
        }
      }
      if (mode === "live" && world.sinceTouch > STUCK_SECONDS) {
        api.toast("Ball hängt fest – neuer Anstoß");
        startCountdown(now, 1500);
      }
    } else if (mode === "goal" && pending && now - pending.sentAt > 2500) {
      // Keine Antwort vom Server? Nochmal schicken (doppelte Meldungen ignoriert der Server)
      pending.sentAt = now;
      api.sendMove({ type: "goal", rally: pending.rally, side: pending.side, by: pending.by });
    }
  }

  function broadcast(now: number, force = false): void {
    if (!view || (!force && now - lastBroadcast < 50)) return;
    if (!players.some((p) => p.id !== you && p.connected)) {
      queued = [];
      return;
    }
    lastBroadcast = now;
    const b = world.ball;
    const msg: WorldMsg = {
      t: "w",
      r: view.round,
      m: MODES.indexOf(mode),
      cd: Math.max(0, Math.round(serveAt - now)),
      b: [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy)],
      p: SIDES.map((s) => Math.round(world.pads[s])),
      lt: world.lastTouch,
      e: queued,
    };
    queued = [];
    api.relay(msg);
  }

  function netTick(now: number, dt: number): void {
    const v = view!;
    const mine = v.mySide && !v.out.includes(v.mySide) ? v.mySide : null;
    if (mine) {
      if (!v.paused) movePad(world, mine, localControl(mine), dt);
      const pos = Math.round(world.pads[mine]);
      if (now - lastPadSend >= 50 && (pos !== lastPadSent || now - lastPadSend > 500)) {
        lastPadSend = now;
        lastPadSent = pos;
        api.relay({ t: "p", s: mine, v: pos }, v.hostId);
      }
    }
    for (const s of SIDES) {
      if (s === mine) continue;
      world.pads[s] += (netPads[s] - world.pads[s]) * Math.min(1, dt * 18);
    }
    if (mode === "countdown") countdownBeep(now);
    if (mode === "live" && !v.paused) stepBall(world, dt, { speed: v.config.speed, active: activeMap(), ghost: true });
  }

  function onRelay(from: string, data: unknown): void {
    if (!view || typeof data !== "object" || data === null) return;
    const now = performance.now();
    const d = data as Record<string, unknown>;
    if (isSim() && d.t === "p") {
      // Schlägerposition eines Mitspielers – nur für SEINE Seite annehmen
      if (!isSide(d.s) || typeof d.v !== "number" || !Number.isFinite(d.v)) return;
      const seat = view.seats[d.s];
      if (seat.kind !== "player" || seat.id !== from) return;
      remote[d.s] = { target: clamp(d.v, PAD_MIN, PAD_MAX), at: now };
      return;
    }
    if (!isSim() && d.t === "w" && from === view.hostId) {
      const m = d as unknown as WorldMsg;
      if (!Array.isArray(m.b) || m.b.length !== 4 || !Array.isArray(m.p) || m.p.length !== 4) return;
      const first = netAt === 0;
      netAt = now;
      const prevMode = mode;
      mode = MODES[m.m] ?? "idle";
      if (mode === "countdown") {
        serveAt = now + (Number(m.cd) || 0);
        if (prevMode !== "countdown") lastBeep = Math.ceil((Number(m.cd) || 0) / 1000) + 1;
      }
      const [x, y, vx, vy] = m.b.map(Number);
      world.ball = { x, y, vx, vy };
      world.lastTouch = isSide(m.lt) ? m.lt : null;
      SIDES.forEach((s, i) => {
        netPads[s] = clamp(Number(m.p[i]) || SIZE / 2, PAD_MIN, PAD_MAX);
        if (first && s !== view!.mySide) world.pads[s] = netPads[s];
      });
      for (const ev of Array.isArray(m.e) ? m.e : []) {
        if (!Array.isArray(ev)) continue;
        if (ev[0] === "h" && isSide(ev[1])) effect({ k: "hit", side: ev[1], x: +ev[2], y: +ev[3], speed: +ev[4] }, now);
        else if (ev[0] === "w") effect({ k: "wall", x: +ev[1], y: +ev[2] }, now);
        else if (ev[0] === "g" && isSide(ev[1]))
          effect({ k: "goal", side: ev[1], by: isSide(ev[2]) ? ev[2] : null, x: +ev[3], y: +ev[4] }, now);
        else if (ev[0] === "s") renderer.resetTrail();
      }
    }
  }

  function countdownBeep(now: number): void {
    const n = Math.ceil((serveAt - now) / 1000);
    if (n < lastBeep && n >= 0) {
      lastBeep = n;
      sfx.beep(n === 0);
    }
  }

  /** Sound + Grafik zu einem Ereignis */
  function effect(ev: GameEvent, now: number): void {
    if (!view) return;
    if (ev.k === "hit") {
      renderer.hit(ev.side, ev.x, ev.y);
      const sp = BALL_SPEED[view.config.speed];
      sfx.hit((ev.speed - sp.start) / (sp.max - sp.start));
      bump(ev.side);
    } else if (ev.k === "wall") {
      renderer.wall(ev.x, ev.y);
      if (now - lastWallSound > 70) {
        lastWallSound = now;
        sfx.wall();
      }
    } else {
      const lives = view.config.mode === "lives";
      const scorer = ev.by && ev.by !== ev.side ? ev.by : null;
      const text = lives ? "−1 ❤️" : scorer ? `+1 ${SIDE_LABEL[scorer]}` : "−1 ⭐";
      renderer.goal(ev.side, ev.x, ev.y, text);
      sfx.goal(activeMine().includes(ev.side));
    }
  }

  // ---------------------------------------------------------------- Zeichnen

  let lastFrame = performance.now();

  function frameInfo(now: number): Frame {
    const v = view!;
    const single = mySides().length === 1;
    const sides = {} as Record<Side, SideInfo>;
    for (const s of SIDES) {
      const seat = v.seats[s];
      const mine = mySides().includes(s);
      sides[s] = {
        state: seat.kind === "wall" ? "wall" : v.out.includes(s) ? "out" : "pad",
        label: mine && single ? "Du" : seatName(seat, s),
        score: scoreText(s),
        you: mine,
      };
    }
    let banner: string | null = null;
    const waiting = !isSim() && v.phase === "play" && (netAt === 0 || now - netAt > 2500);
    if (v.phase === "done") {
      banner = v.winner ? `🏆 ${sides[v.winner].label}` : "Unentschieden";
    } else if (v.paused) banner = "⏸️ Pause";
    else if (waiting) banner = players.find((p) => p.id === v.hostId)?.connected === false ? "Host ist weg…" : "Verbinde…";
    const countdown =
      v.phase === "play" && !v.paused && mode === "countdown" && !banner ? Math.max(1, Math.ceil((serveAt - now) / 1000)) : null;
    return { world, sides, k: rotation(), countdown, banner, showBall: mode === "live" && v.phase === "play" };
  }

  function loop(now: number): void {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (!view || view.phase === "setup") return;
    if (view.phase === "play" && roomPhase === "playing") {
      if (isSim()) {
        simTick(now, dt);
        broadcast(now);
      } else netTick(now, dt);
    }
    renderer.draw(frameInfo(now), now);
  }
  // Volle Bildrate nur, solange der Ball im Spiel ist oder Effekte laufen
  const stopLoop = frameLoop(loop, () => {
    if (!view || view.phase === "setup") return 2;
    return (view.phase === "play" && roomPhase === "playing" && !view.paused) || renderer.busy ? 60 : 8;
  });

  // ---------------------------------------------------------------- HUD & Knöpfe

  const chipEls = new Map<Side, HTMLElement>();

  function bump(side: Side): void {
    const el = chipEls.get(side);
    if (!el) return;
    el.classList.remove("is-bump");
    void el.offsetWidth;
    el.classList.add("is-bump");
  }

  function renderHud(): void {
    const v = view!;
    const k = rotation();
    // Reihenfolge nach Bildschirmposition: unten (meist du), links, oben, rechts
    const order: Side[] = ["bottom", "left", "top", "right"];
    const sides = SIDES.filter((s) => v.seats[s].kind !== "wall").sort(
      (a, b) => order.indexOf(screenSide(a, k)) - order.indexOf(screenSide(b, k)),
    );
    chipEls.clear();
    replace(
      hud,
      sides.map((s) => {
        const seat = v.seats[s];
        const takeover = seat.kind === "player" && seat.id !== you && players.find((p) => p.id === seat.id)?.connected === false;
        const el = h(
          "div",
          {
            class: `pong-chip${v.out.includes(s) ? " is-out" : ""}${mySides().includes(s) ? " is-you" : ""}`,
            style: `--pc:${cssVar(SIDE_VAR[s])}`,
            title: SIDE_LABEL[s],
          },
          h("span", { class: "pong-dot" }),
          h("span", null, seatName(seat, s), takeover ? " 🤖" : ""),
          h("span", { class: "pong-chip-score" }, scoreText(s)),
        );
        chipEls.set(s, el);
        return el;
      }),
    );
  }

  let controlsKey = "";
  function renderControls(): void {
    const v = view!;
    const k = rotation();
    const mine = activeMine();
    const key = `${k}|${mine.join()}|${JSON.stringify(keys)}|${v.phase}|${roomPhase}`;
    if (key === controlsKey) return;
    controlsKey = key;
    for (const s of SIDES) slots[s].replaceChildren();
    if (v.phase !== "play" || roomPhase !== "playing") return;
    for (const side of mine) {
      const ss = screenSide(side, k);
      const horiz = ss === "bottom" || ss === "top";
      const slot = slots[ss];
      if (coarse) {
        const mk = (dir: number, label: string) => {
          const b = h("button", { class: "pong-btn", type: "button", style: `--pc:${cssVar(SIDE_VAR[side])}`, "aria-label": `${SIDE_LABEL[side]} ${dir < 0 ? "zurück" : "vor"}` }, label);
          const down = (e: PointerEvent) => {
            sfx.unlock();
            btnDir[side] = dir;
            b.classList.add("is-down");
            try {
              b.setPointerCapture(e.pointerId);
            } catch {
              /* z. B. synthetisches Ereignis */
            }
            e.preventDefault();
          };
          const up = () => {
            if (btnDir[side] === dir) btnDir[side] = 0;
            b.classList.remove("is-down");
          };
          b.addEventListener("pointerdown", down);
          b.addEventListener("pointerup", up);
          b.addEventListener("pointercancel", up);
          b.addEventListener("lostpointercapture", up);
          b.addEventListener("contextmenu", (e) => e.preventDefault());
          return b;
        };
        slot.append(mk(-1, horiz ? "◀" : "▲"), mk(1, horiz ? "▶" : "▼"));
      } else {
        const [a, b] = keys[side];
        const extra = mySides().length === 1 && (a !== "ArrowLeft" || b !== "ArrowRight") ? ["ArrowLeft", "ArrowRight"] : null;
        slot.append(
          h(
            "div",
            { class: "pong-keys", style: `color:${cssVar(SIDE_VAR[side])}` },
            h("span", { class: "pong-kbd" }, keyLabel(extra ? extra[0] : a)),
            h("span", { class: "pong-kbd" }, keyLabel(extra ? extra[1] : b)),
          ),
        );
      }
    }
  }

  function togglePause(): void {
    if (!view || view.phase !== "play") return;
    if (!isSim() && !view.mySide) return;
    api.sendMove({ type: "pause", paused: !view.paused });
  }

  function renderToolbar(): void {
    const v = view!;
    if (roomPhase !== "playing" || v.phase !== "play") {
      toolbar.replaceChildren();
      return;
    }
    const host = isSim();
    const canPause = host || !!v.mySide;
    replace(
      toolbar,
      canPause
        ? h("button", { class: "btn", type: "button", onclick: togglePause }, v.paused ? "▶️ Weiter" : "⏸️ Pause")
        : null,
      host
        ? h(
            "button",
            {
              class: "btn",
              type: "button",
              onclick: () => {
                if (confirm("Neu starten? Der Spielstand geht verloren.")) api.sendMove({ type: "restart" });
              },
            },
            "🔄 Neustart",
          )
        : null,
      host
        ? h(
            "button",
            {
              class: "btn",
              type: "button",
              onclick: () => {
                if (confirm("Spiel jetzt beenden? Wer vorne liegt, gewinnt.")) api.sendMove({ type: "end" });
              },
            },
            "🏁 Beenden",
          )
        : null,
      h(
        "button",
        {
          class: "btn",
          type: "button",
          "aria-label": "Ton an/aus",
          onclick: (e: Event) => {
            const on = sfx.toggle();
            (e.currentTarget as HTMLElement).textContent = on ? "🔊" : "🔇";
          },
        },
        sfx.enabled ? "🔊" : "🔇",
      ),
      h("button", { class: "btn", type: "button", "aria-label": "Tastenbelegung", onclick: openKeys }, "⌨️"),
    );
  }

  function rulesText(c: Config): string {
    return c.mode === "lives"
      ? `Knockout: Lässt du den Ball durch, verlierst du ein Leben (${c.target} am Start). Ohne Leben wird deine Seite zur Wand – der Letzte gewinnt.`
      : `Punkte: Wer den Ball zuletzt berührt hat, punktet, wenn ihn jemand durchlässt. Eigentor = −1. Wer zuerst ${c.target} hat, gewinnt.`;
  }

  // ---------------------------------------------------------------- Tastenbelegung

  let capture: ((e: KeyboardEvent) => void) | null = null;

  function keysCard(onChange: () => void): HTMLElement {
    const box = h("div", { class: "stack" });
    const draw = () => {
      replace(
        box,
        SIDES.map((side) => {
          const [a, b] = keys[side];
          return h(
            "div",
            { class: "pong-keyrow" },
            h("span", { class: "pong-dot", style: `--pc:${cssVar(SIDE_VAR[side])}` }),
            h("strong", null, SIDE_LABEL[side]),
            h("span", null, h("span", { class: "pong-kbd" }, keyLabel(a)), " ", h("span", { class: "pong-kbd" }, keyLabel(b))),
            h("button", { class: "btn btn-ghost small", type: "button", onclick: () => rebind(side) }, "Ändern"),
          );
        }),
        h(
          "p",
          { class: "muted small" },
          "Erste Taste = nach links bzw. oben, zweite = nach rechts bzw. unten (so wie es auf dem Bildschirm aussieht). ",
          "Spielst du allein an deinem Gerät, gehen auch immer ← → und A D. Leertaste oder P = Pause.",
        ),
        h(
          "button",
          {
            class: "btn btn-ghost small",
            type: "button",
            onclick: () => {
              keys = { ...DEFAULT_KEYS };
              saveKeys(keys);
              draw();
              onChange();
            },
          },
          "Standard wiederherstellen",
        ),
      );
    };
    const rebind = (side: Side) => {
      const got: string[] = [];
      const hint = h("p", { class: "center", style: "font-weight:700" }, `${SIDE_LABEL[side]}: Taste für ◀ / ▲ drücken…`);
      const close = modal(h("div", { class: "stack center" }, hint, h("p", { class: "muted small" }, "Esc = abbrechen")));
      capture = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "Escape") return finish();
        const usedBy = SIDES.find((s) => s !== side && keys[s].includes(e.code));
        if (usedBy || got.includes(e.code) || e.code === "Space" || e.code === "KeyP") {
          api.toast(usedBy ? `${keyLabel(e.code)} gehört schon zu ${SIDE_LABEL[usedBy]}` : "Diese Taste geht nicht");
          return;
        }
        got.push(e.code);
        if (got.length === 1) hint.textContent = `${SIDE_LABEL[side]}: Taste für ▶ / ▼ drücken…`;
        else {
          keys = { ...keys, [side]: [got[0], got[1]] };
          saveKeys(keys);
          finish();
          draw();
          onChange();
        }
      };
      const finish = () => {
        capture = null;
        close();
      };
    };
    draw();
    return box;
  }

  const onCapture = (e: KeyboardEvent) => capture?.(e);
  window.addEventListener("keydown", onCapture, true);

  function openKeys(): void {
    modal(h("div", { class: "stack" }, h("h2", { class: "h2" }, "⌨️ Tasten"), keysCard(() => (controlsKey = ""))));
  }

  // ---------------------------------------------------------------- Einrichtung (setup)

  let previewRenderer: Renderer | null = null;

  function seg<T extends string | number>(
    current: T,
    options: { value: T; label: string }[],
    enabled: boolean,
    pick: (v: T) => void,
  ): HTMLElement {
    return h(
      "div",
      { class: "pong-seg", role: "group" },
      options.map((o) =>
        h(
          "button",
          {
            class: "btn",
            type: "button",
            "aria-pressed": String(o.value === current),
            disabled: !enabled && o.value !== current,
            onclick: () => enabled && o.value !== current && pick(o.value),
          },
          o.label,
        ),
      ),
    );
  }

  function applyPreset(seats: Record<Side, Seat>): void {
    for (const s of SIDES) api.sendMove({ type: "seat", side: s, seat: seats[s] });
  }

  function renderSetup(): void {
    const v = view!;
    const host = isSim();
    const me: Seat = { kind: "player", id: you };
    const bot: Seat = { kind: "bot" };
    const wall: Seat = { kind: "wall" };
    const guest: Seat = { kind: "guest" };

    // Vorschau des Feldes
    const preview = h("canvas", { class: "pong-preview", "aria-hidden": "true" });
    previewRenderer = new Renderer(preview);
    previewRenderer.resize(130);
    const sides = {} as Record<Side, SideInfo>;
    for (const s of SIDES) {
      const seat = v.seats[s];
      sides[s] = { state: seat.kind === "wall" ? "wall" : "pad", label: "", score: "", you: mySides().includes(s) };
    }
    const pw = newWorld();
    previewRenderer.draw({ world: pw, sides, k: 0, countdown: null, banner: null, showBall: false }, performance.now());

    const rows = SIDES.map((side) => {
      const seat = v.seats[side];
      let control: HTMLElement;
      if (host) {
        const value = seat.kind === "player" ? `p:${seat.id}` : seat.kind;
        const sel = h(
          "select",
          {
            class: "input",
            "aria-label": `Seite ${SIDE_LABEL[side]}`,
            onchange: (e: Event) => {
              const val = (e.target as HTMLSelectElement).value;
              const next: Seat = val.startsWith("p:") ? { kind: "player", id: val.slice(2) } : ({ kind: val } as Seat);
              api.sendMove({ type: "seat", side, seat: next });
            },
          },
          players.map((p) => h("option", { value: `p:${p.id}` }, `👤 ${p.id === you ? `${p.name} (du)` : p.name}`)),
          h("option", { value: "guest" }, "🎮 Gast an meinem Gerät"),
          h("option", { value: "bot" }, "🤖 Bot"),
          h("option", { value: "wall" }, "🧱 Wand"),
        );
        sel.value = value;
        control = sel;
      } else {
        const mine = seat.kind === "player" && seat.id === you;
        const takenByOther = seat.kind === "player" && !mine;
        control = h(
          "div",
          { class: "pong-row-who" },
          mine
            ? h("button", { class: "btn btn-ghost", type: "button", onclick: () => api.sendMove({ type: "seat", side, seat: bot }) }, "Du · abgeben")
            : takenByOther
              ? `👤 ${seatName(seat, side)}`
              : h(
                  "button",
                  { class: "btn", type: "button", onclick: () => api.sendMove({ type: "seat", side, seat: me }) },
                  `${seat.kind === "bot" ? "🤖" : seat.kind === "guest" ? "🎮" : "🧱"} → Hier spielen`,
                ),
        );
      }
      return h(
        "div",
        { class: "pong-row" },
        h("span", { class: "pong-dot", style: `--pc:${cssVar(SIDE_VAR[side])}` }),
        h("strong", null, SIDE_LABEL[side]),
        control,
      );
    });

    const presets = host
      ? h(
          "div",
          { class: "pong-presets" },
          h("button", { class: "btn", type: "button", onclick: () => applyPreset({ bottom: me, top: bot, left: wall, right: wall }) }, "🤖 Gegen 1 Bot"),
          h("button", { class: "btn", type: "button", onclick: () => applyPreset({ bottom: me, top: bot, left: bot, right: bot }) }, "🤖 Gegen 3 Bots"),
          h("button", { class: "btn", type: "button", onclick: () => applyPreset({ bottom: me, top: guest, left: wall, right: wall }) }, "👥 Zu zweit hier"),
          h("button", { class: "btn", type: "button", onclick: () => applyPreset({ bottom: me, top: guest, left: guest, right: guest }) }, "👥👥 Zu viert hier"),
          players.length > 1
            ? h(
                "button",
                {
                  class: "btn",
                  type: "button",
                  onclick: () => {
                    const order: Side[] = ["bottom", "top", "left", "right"];
                    const seats: Record<Side, Seat> = { bottom: wall, top: wall, left: wall, right: wall };
                    players.slice(0, 4).forEach((p, i) => (seats[order[i]] = { kind: "player", id: p.id }));
                    applyPreset(seats);
                  },
                },
                "🌐 Alle Mitspieler",
              )
            : null,
        )
      : null;

    const c = v.config;
    const setConfig = (patch: Partial<Config>) => api.sendMove({ type: "config", config: patch });
    const playing = SIDES.filter((s) => v.seats[s].kind !== "wall").length;
    const humans = SIDES.filter((s) => v.seats[s].kind === "player" || v.seats[s].kind === "guest").length;
    const problem = playing < 2 ? "Mindestens 2 Seiten brauchen einen Schläger." : humans === 0 ? "Mindestens ein Mensch muss mitspielen." : null;

    replace(
      setupEl,
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2" }, "🏓 Seiten verteilen"),
        h("div", { class: "pong-sides" }, preview, h("div", { class: "pong-rows" }, rows)),
        presets,
        h(
          "p",
          { class: "muted small" },
          host
            ? "🎮 Gäste spielen an deinem Gerät mit (Tastatur oder Knöpfe). 🧱 Wand = geschlossene Bande. Mitspieler mit eigenem Handy wählst du per Name."
            : "Nimm dir eine freie Seite – den Rest verteilt der Host.",
        ),
      ),
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2" }, "⚙️ Regeln"),
        h("p", { class: "label" }, "Modus"),
        seg<Mode>(c.mode, (["lives", "points"] as Mode[]).map((m) => ({ value: m, label: MODE_LABEL[m] })), host, (m) =>
          setConfig({ mode: m }),
        ),
        h("p", { class: "label" }, c.mode === "lives" ? "Leben pro Seite" : "Punkte zum Sieg"),
        seg<number>(c.target, TARGETS[c.mode].map((t) => ({ value: t, label: String(t) })), host, (t) => setConfig({ target: t })),
        h("p", { class: "label" }, "Bots"),
        seg<BotLevel>(c.bot, (["easy", "normal", "hard"] as BotLevel[]).map((b) => ({ value: b, label: BOT_LABEL[b] })), host, (b) =>
          setConfig({ bot: b }),
        ),
        h("p", { class: "label" }, "Balltempo"),
        seg<Speed>(c.speed, (["slow", "normal", "fast"] as Speed[]).map((s) => ({ value: s, label: SPEED_LABEL[s] })), host, (s) =>
          setConfig({ speed: s }),
        ),
        h("p", { class: "muted small" }, rulesText(c), " Mitte des Schlägers = gerade zurück, Rand = steiler Winkel. Jeder Treffer macht den Ball etwas schneller."),
      ),
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2" }, "⌨️ Steuerung"),
        h("p", { class: "small" }, "Am Handy: Knöpfe am Rand oder den Schläger mit dem Finger ziehen."),
        keysCard(() => (controlsKey = "")),
      ),
      host
        ? h(
            "div",
            { class: "stack" },
            h(
              "button",
              {
                class: "btn btn-primary btn-lg",
                type: "button",
                disabled: !!problem,
                onclick: () => {
                  sfx.unlock();
                  api.sendMove({ type: "go" });
                },
              },
              "▶ Los geht's!",
            ),
            problem ? h("p", { class: "muted small center" }, problem) : null,
          )
        : h("p", { class: "muted center" }, "Warte, bis der Host startet…"),
    );
  }

  // ---------------------------------------------------------------- Updates

  let prevOut: Side[] = [];
  let wonPlayed = false;

  return {
    update(state) {
      const prev = view;
      view = state.view;
      you = state.you;
      players = state.players;
      roomPhase = state.phase;
      const v = view;
      const now = performance.now();

      setupEl.hidden = v.phase !== "setup";
      playEl.hidden = v.phase === "setup";
      // Von der langen Einrichtung ins Spiel: Spielfeld nach oben holen
      if (v.phase === "play" && (!prev || prev.phase === "setup")) window.scrollTo({ top: 0 });
      if (v.phase === "setup") {
        renderSetup();
        mode = "idle";
        simRound = -1;
        pending = null;
        prevOut = [];
        wonPlayed = false;
        controlsKey = "";
        return;
      }

      if (isSim() && v.phase === "play") {
        if (v.round !== simRound) {
          simRound = v.round;
          world = newWorld();
          pending = null;
          startCountdown(now, v.rally === 0 ? 3000 : 1500);
        } else if (pending && v.rally > pending.rally) {
          pending = null;
          startCountdown(now, 1500);
        }
      }
      if (!isSim() && v.phase === "play" && prev?.round !== v.round) netAt = 0;

      // Ausgeschieden?
      const newlyOut = v.out.filter((s) => !prevOut.includes(s));
      if (prev && prev.phase !== "setup" && newlyOut.length) {
        for (const s of newlyOut) api.toast(`💥 ${seatName(v.seats[s], s)} ist raus!`);
        sfx.out();
      }
      prevOut = [...v.out];
      if (v.phase === "done" && !wonPlayed) {
        wonPlayed = true;
        sfx.win();
      }

      renderHud();
      renderControls();
      renderToolbar();
      rulesLine.textContent = rulesText(v.config);
      renderer.resize(wrap.clientWidth);
    },
    relay: onRelay,
    destroy() {
      stopLoop();
      ro.disconnect();
      window.removeEventListener("themechange", onTheme);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onCapture, true);
      sfx.close();
    },
  };
});
