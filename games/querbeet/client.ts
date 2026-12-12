/**
 * „Querbeet“ – Spiel-UI im Browser.
 *
 * Zwei Ebenen:
 *   Seite   – Vorbereitung/Ergebnis: Modus + Runden (Host), Rundenergebnis, Garage (Fahrzeug,
 *             Lackierung, Neon – Münzen liegen im Konto), Tagesrangliste (Freunde & Gruppen).
 *   Rennen  – bildschirmfüllende Fahrt (client-engine.ts) mit Geistern der Mitspieler.
 *             Nach dem Crash: Ergebnis-Karte, Live-Stand der anderen, Trainingsfahrt.
 *             Im Rundenergebnis bleibt die Fahrt im Hintergrund; allein tippt man einfach
 *             irgendwohin für die nächste Fahrt („Garage & Menü“ führt zur Seite).
 *
 * Netz: Geister + Live-Punkte per Relay (flüchtig, ungeprüft); Zwischenstand alle paar
 * Sekunden und das Ende der Fahrt als Zug (der Server begrenzt und wertet).
 */
import { defineClient } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { post, request } from "../../client/api";
import { getSession, onSession } from "../../client/session";
import type { PublicPlayer } from "../../shared/protocol";
import type { UserInfo } from "../../shared/account";
import { createEngine } from "./client-engine";
import {
  BASE_PAINT,
  CAR_IDS,
  NEON_PRICE,
  coinsFor,
  fmt,
  isCarId,
  ownsPaint,
  paintChoices,
  readGarage,
  type CarId,
  type Garage,
} from "./rules";
import { PROGRESS_EVERY_MS, ROUND_OPTIONS, type Mode, type Move, type View } from "./server";

// ------------------------------------------------------------------ Engine-Schnittstelle

interface RunResult {
  dist: number;
  score: number;
  coins: number;
  why: string;
  kmh: number;
  training: boolean;
}
interface Sample {
  x: number;
  y: number;
  a: number;
  d: number;
  f: number;
  c: number;
}
interface GhostInfo {
  seed: number;
  name: string;
  car: CarId;
  paint: string;
  neon: boolean;
}
interface Engine {
  start(o: { seed: number; car: CarId; paint: string; neon: boolean; startAt: number; training?: boolean }): void;
  stop(): void;
  idle(): void;
  stats(): { st: string; dist: number; score: number; coins: number; training: boolean; seed: number };
  sample(): Sample;
  ghost(id: string, info: GhostInfo, s: Sample): void;
  dropGhost(id: string): void;
  icon(car: CarId, paint: string): string;
  carInfo(car: CarId): { name: string; tag: string };
  setSound(on: boolean): void;
  setFx(on: boolean): void;
  unlockAudio(): void;
  sfx(kind: string): void;
  destroy(): void;
}

/** Relay-Nachricht: Geist + Live-Punkte */
interface GhostMsg extends Sample {
  t: "g";
  r: number;
  sd: number;
  k: CarId;
  p: string;
  n: 0 | 1;
  s: number;
}

// ------------------------------------------------------------------ Einstellungen (Gerät)

const PREFS_KEY = "jmp.querbeet";
interface Prefs {
  car: CarId;
  paint: Partial<Record<CarId, string>>;
  neon: Partial<Record<CarId, boolean>>;
  sound: boolean;
  fx: boolean;
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadPrefs(): Prefs {
  const p: Prefs = { car: "kombi", paint: {}, neon: {}, sound: true, fx: !reducedMotion };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    if (raw && typeof raw === "object") {
      if (isCarId(raw.car)) p.car = raw.car;
      if (raw.paint && typeof raw.paint === "object") p.paint = raw.paint;
      if (raw.neon && typeof raw.neon === "object") p.neon = raw.neon;
      if (typeof raw.sound === "boolean") p.sound = raw.sound;
      if (typeof raw.fx === "boolean") p.fx = raw.fx;
    }
  } catch {
    /* egal */
  }
  return p;
}

// ------------------------------------------------------------------ Aussehen

const CSS = `
.querbeet { display: grid; gap: var(--space-4); }
.querbeet-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); flex-wrap: wrap; }
.querbeet-status { color: var(--muted); font-weight: 600; }
.querbeet-actions { display: grid; gap: var(--space-2); }
.querbeet-wait { text-align: center; color: var(--muted); }
.querbeet-table { display: grid; gap: var(--space-1); }
.querbeet-row { display: grid; grid-template-columns: 2em minmax(0, 1fr) auto; gap: var(--space-2); align-items: center; padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); }
.querbeet-row.me { outline: 2px solid var(--accent); }
.querbeet-row b { font-variant-numeric: tabular-nums; }
.querbeet-row .querbeet-why { display: block; font-size: 0.8rem; color: var(--muted); }
.querbeet-place { font-weight: 800; text-align: center; }
.querbeet-cars { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-2); }
.querbeet-car { display: grid; justify-items: center; gap: 2px; padding: var(--space-2) 2px; border: 2px solid transparent; border-radius: var(--radius); background: var(--surface-2); color: var(--text); font: inherit; font-weight: 700; font-size: 0.85rem; cursor: pointer; touch-action: manipulation; min-height: var(--tap); }
.querbeet-car img { width: 40px; height: 72px; display: block; }
.querbeet-car small { font-weight: 500; color: var(--muted); font-size: 0.72rem; }
.querbeet-car[aria-pressed="true"] { border-color: var(--accent); background: var(--surface); }
.querbeet-paints { display: flex; flex-wrap: wrap; gap: var(--space-5) var(--space-3); justify-content: center; padding: var(--space-1) 0 var(--space-4); }
.querbeet-paint { width: 44px; height: 44px; border-radius: 50%; border: 3px solid var(--surface); box-shadow: 0 0 0 2px var(--border); position: relative; cursor: pointer; padding: 0; touch-action: manipulation; }
.querbeet-paint[aria-pressed="true"] { box-shadow: 0 0 0 3px var(--accent); }
.querbeet-paint.lock::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--surface) 60%, transparent) 0 4px, transparent 4px 8px); }
.querbeet-paint small { position: absolute; left: 50%; top: 44px; transform: translateX(-50%); font-weight: 700; font-size: 0.7rem; color: var(--muted); }
.querbeet-coins { display: inline-flex; align-items: center; gap: 5px; font-weight: 800; color: var(--text); }
.querbeet-coin { display: inline-block; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, color-mix(in srgb, var(--fun-3) 30%, white), var(--fun-3) 50%, color-mix(in srgb, var(--fun-3) 70%, black)); vertical-align: -2px; flex: none; }
.querbeet-neon[aria-pressed="true"] { background: color-mix(in srgb, var(--fun-5) 25%, var(--surface)); border-color: var(--fun-5); }
.querbeet-msg { min-height: 1.4em; text-align: center; }
.querbeet-toggle { display: flex; align-items: center; gap: var(--space-2); min-height: var(--tap); font-weight: 600; }
.querbeet-toggle input { width: 22px; height: 22px; accent-color: var(--accent); }

/* ---------- Rennen (bildschirmfüllend) ---------- */
.querbeet-race { position: fixed; inset: 0; z-index: 30; background: var(--ground); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; overflow: hidden; color: white; }
.querbeet-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.querbeet-hud { position: absolute; left: 0; right: 0; top: 0; display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; padding: calc(env(safe-area-inset-top) + 10px) calc(env(safe-area-inset-right) + 12px) 0 calc(env(safe-area-inset-left) + 12px); pointer-events: none; }
.querbeet-pill { background: rgb(0 0 0 / 0.45); border-radius: 16px; padding: 6px 12px; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.querbeet-sc { font-weight: 800; font-size: 28px; line-height: 1; font-variant-numeric: tabular-nums; }
.querbeet-sub { font-size: 13px; opacity: 0.85; }
.querbeet-kmh { font-weight: 800; font-size: 22px; font-variant-numeric: tabular-nums; }
.querbeet-right { display: flex; gap: 8px; align-items: flex-start; }
.querbeet-ib { pointer-events: auto; width: 48px; height: 48px; border: 0; border-radius: 16px; background: rgb(0 0 0 / 0.45); color: white; display: grid; place-items: center; cursor: pointer; padding: 0; touch-action: manipulation; }
.querbeet-ib:focus-visible { outline: 3px solid var(--fun-3); outline-offset: 2px; }
.querbeet-ib .off { display: none; }
.querbeet-ib.muted .on { display: none; }
.querbeet-ib.muted .off { display: block; }
.querbeet-shout { text-shadow: 0 2px 0 rgb(0 0 0 / 0.55), 0 0 3px rgb(0 0 0 / 0.6), 0 0 14px rgb(0 0 0 / 0.35); }
.querbeet-combo { position: absolute; left: 50%; top: calc(env(safe-area-inset-top) + 78px); transform: translateX(-50%); text-align: center; font-weight: 800; pointer-events: none; opacity: 0; transition: opacity 0.15s; min-width: 160px; }
.querbeet-combo.on { opacity: 1; }
.querbeet-m { font-size: 40px; color: var(--fun-3); line-height: 1; display: inline-block; }
.querbeet-m.bump { animation: querbeet-bump 0.4s ease-out; }
.querbeet-combo.fire .querbeet-m { color: var(--fun-2); text-shadow: 0 0 10px color-mix(in srgb, var(--fun-2) 95%, transparent), 0 0 26px color-mix(in srgb, var(--fun-1) 60%, transparent), 0 2px 0 rgb(0 0 0 / 0.5); animation: querbeet-fire 0.5s ease-in-out infinite alternate; }
.querbeet-p { font-size: 20px; font-variant-numeric: tabular-nums; }
.querbeet-z { font-size: 14px; color: color-mix(in srgb, var(--fun-3) 70%, white); height: 18px; }
.querbeet-chain { height: 5px; border-radius: 3px; background: rgb(255 255 255 / 0.3); margin: 4px auto 0; width: 120px; overflow: hidden; }
.querbeet-chain i { display: block; height: 100%; width: 0; background: var(--fun-3); }
.querbeet-pop { position: absolute; left: 50%; top: 38%; transform: translate(-50%, 0); font-weight: 800; font-size: 30px; pointer-events: none; opacity: 0; white-space: nowrap; text-align: center; line-height: 1.1; }
.querbeet-pop small { display: block; font-size: 18px; color: color-mix(in srgb, var(--fun-3) 70%, white); }
.querbeet-pop.go { animation: querbeet-pop 1s ease-out; }
.querbeet-biome { position: absolute; left: 50%; top: calc(env(safe-area-inset-top) + 196px); transform: translateX(-50%); background: rgb(0 0 0 / 0.45); font-weight: 800; font-size: 18px; padding: 8px 18px; border-radius: 999px; pointer-events: none; opacity: 0; transition: opacity 0.4s; white-space: nowrap; }
.querbeet-biome.on { opacity: 1; }
.querbeet-count { position: absolute; left: 50%; top: 32%; transform: translate(-50%, -50%); font-size: 110px; font-weight: 800; line-height: 1; pointer-events: none; opacity: 0; }
.querbeet-count.on { opacity: 1; animation: querbeet-tick 1s ease-out infinite; }
.querbeet-pads { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; padding: 0 calc(env(safe-area-inset-right) + 14px) calc(env(safe-area-inset-bottom) + 14px) calc(env(safe-area-inset-left) + 14px); pointer-events: none; }
.querbeet-pad { width: 76px; height: 76px; border-radius: 50%; background: rgb(0 0 0 / 0.22); border: 2px solid rgb(255 255 255 / 0.7); display: grid; place-items: center; transition: transform 0.08s, background 0.08s; }
.querbeet-pad.on { background: rgb(0 0 0 / 0.45); transform: scale(0.92); }
.querbeet-standings { position: absolute; left: calc(env(safe-area-inset-left) + 12px); top: calc(env(safe-area-inset-top) + 74px); display: grid; gap: 4px; pointer-events: none; font-size: 13px; max-width: 46vw; }
.querbeet-standings div { background: rgb(0 0 0 / 0.4); border-radius: 10px; padding: 2px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.querbeet-standings .me { background: color-mix(in srgb, var(--accent) 70%, black); }
.querbeet-standings .out { opacity: 0.6; }
.querbeet-layer { position: absolute; inset: 0; display: grid; place-items: center; padding: calc(env(safe-area-inset-top) + 16px) 16px calc(env(safe-area-inset-bottom) + 16px); pointer-events: none; }
.querbeet-layer:empty { display: none; }
.querbeet-over { pointer-events: auto; width: min(420px, 100%); max-height: 100%; overflow: auto; text-align: center; color: var(--text); }
.querbeet-big { font-size: 52px; font-weight: 800; line-height: 1; margin: var(--space-2) 0 2px; font-variant-numeric: tabular-nums; }
.querbeet-earn { font-weight: 800; display: flex; align-items: center; justify-content: center; gap: 6px; }
@keyframes querbeet-pop { 0% { opacity: 0; transform: translate(-50%, 10px) scale(0.8); } 18% { opacity: 1; transform: translate(-50%, 0) scale(1.1); } 100% { opacity: 0; transform: translate(-50%, -44px) scale(1); } }
@keyframes querbeet-bump { 0% { transform: scale(1.7); } 60% { transform: scale(0.92); } 100% { transform: scale(1); } }
@keyframes querbeet-fire { from { transform: scale(1); } to { transform: scale(1.12); } }
@keyframes querbeet-tick { 0% { transform: translate(-50%, -50%) scale(1.4); opacity: 0.4; } 25% { transform: translate(-50%, -50%) scale(1); opacity: 1; } 100% { transform: translate(-50%, -50%) scale(0.9); opacity: 0.85; } }
@media (prefers-reduced-motion: reduce) {
  .querbeet-pop.go { animation: none; opacity: 1; }
  .querbeet-m.bump, .querbeet-combo.fire .querbeet-m, .querbeet-count.on { animation: none; }
}
`;

const MODE_LABEL: Record<Mode, string> = { frei: "🌄 Freie Fahrt", tag: "📅 Tagesstrecke" };
const roundsLabel = (n: number) => (n === 0 ? "∞" : String(n));
const dayLabel = (day: string) => {
  const [, m, d] = day.split("-");
  return `${Number(d)}.${Number(m)}.`;
};

interface Daily extends UserInfo {
  score: number;
  me: boolean;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("querbeet", CSS);
  const prefs = loadPrefs();
  const savePrefs = () => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* egal */
    }
  };

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  let roomPhase: string = "playing";
  /** Serverzeit − eigene Uhr */
  let offset = 0;
  /** Runde, für die die Engine zuletzt (echt) gestartet wurde */
  let engineRound = -1;
  /** Ergebnis der eigenen letzten Fahrt (für die Karte nach dem Crash) */
  let myResult: RunResult | null = null;
  /** Spieler hat im Rundenergebnis „Garage & Menü“ gewählt */
  let menuOpen = false;
  let lastProgress = 0;
  let lastRelay = 0;
  let crashRelayUntil = 0;
  /** Live-Punkte der anderen (aus dem Relay) */
  const live = new Map<string, { s: number; c: boolean; at: number }>();

  let garage: Garage | null = null;
  let garageState: "loading" | "guest" | "ok" = "loading";
  let daily: Daily[] = [];
  let pending: string | null = null;
  let shopMsg = "";

  // ---------------------------------------------------------------- DOM

  const page = h("div", { class: "querbeet" });
  const raceEl = h("div", { class: "querbeet-race", hidden: true });
  root.append(page);
  document.body.append(raceEl);
  const engine = createEngine(raceEl, {
    onOver: (r: RunResult) => onRunOver(r),
    onTap: () => onTap(),
    onQuit: () => onQuit(),
    onSound: (on: boolean) => {
      prefs.sound = on;
      savePrefs();
    },
  }) as unknown as Engine;
  engine.setSound(prefs.sound);
  engine.setFx(prefs.fx);
  const layer = raceEl.querySelector<HTMLElement>('[data-q="layer"]')!;
  const standingsEl = raceEl.querySelector<HTMLElement>('[data-q="standings"]')!;
  const quitBtn = raceEl.querySelector<HTMLElement>('[data-q="quit"]')!;

  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const isHost = () => !!view && view.hostId === you;
  const serverNow = () => Date.now() + offset;
  const myRunner = () => (view ? view.runners[you] : undefined);
  const paintOf = (car: CarId) => {
    const p = prefs.paint[car];
    return p && ownsPaint(garage, car, p) ? p : BASE_PAINT[car];
  };
  const neonOf = (car: CarId) => !!prefs.neon[car] && !!garage?.neon.includes(car);
  const coinEl = (n: number) => h("span", { class: "querbeet-coins" }, h("i", { class: "querbeet-coin" }), fmt(n));

  // ---------------------------------------------------------------- Konto: Garage + Tagesrangliste

  async function loadGarage(): Promise<void> {
    if (!getSession().user) {
      garageState = "guest";
      garage = null;
      render();
      return;
    }
    try {
      const res = await request<Garage & { day: string; daily: Daily[] }>("/api/me/querbeet");
      garage = readGarage(res.coins, res);
      daily = Array.isArray(res.daily) ? res.daily : [];
      garageState = "ok";
    } catch {
      garageState = "guest";
      garage = null;
    }
    render();
  }

  async function buy(car: CarId, item: string): Promise<void> {
    try {
      const res = await post<Garage & { daily: Daily[] }>("/api/me/querbeet/buy", { car, item });
      garage = readGarage(res.coins, res);
      daily = Array.isArray(res.daily) ? res.daily : daily;
      if (item === "neon") prefs.neon[car] = true;
      else prefs.paint[car] = item;
      savePrefs();
      shopMsg = item === "neon" ? "Gekauft! Leuchtet nachts am schönsten." : "Gekauft!";
      engine.unlockAudio();
      engine.sfx("bonus");
    } catch (e) {
      shopMsg = e instanceof Error ? e.message : "Kauf hat nicht geklappt";
    }
    pending = null;
    render();
  }

  function onPaint(car: CarId, color: string, price: number): void {
    if (ownsPaint(garage, car, color)) {
      prefs.paint[car] = color;
      pending = null;
      shopMsg = "";
      savePrefs();
    } else if (!garage) {
      shopMsg = "Mit Konto sammelst du Münzen für neue Lackierungen.";
    } else if (garage.coins < price) {
      shopMsg = `Dir fehlen noch ${fmt(price - garage.coins)} Münzen – Sterne einsammeln!`;
      pending = null;
    } else if (pending !== color) {
      pending = color;
      shopMsg = `Nochmal tippen zum Kaufen (${fmt(price)} Münzen).`;
    } else {
      void buy(car, color);
      return;
    }
    render();
  }

  function onNeon(car: CarId): void {
    if (garage?.neon.includes(car)) {
      prefs.neon[car] = !prefs.neon[car];
      savePrefs();
      shopMsg = "";
    } else if (!garage) {
      shopMsg = "Mit Konto sammelst du Münzen für Neon-Licht.";
    } else if (garage.coins < NEON_PRICE) {
      shopMsg = `Dir fehlen noch ${fmt(NEON_PRICE - garage.coins)} Münzen.`;
      pending = null;
    } else if (pending !== "neon") {
      pending = "neon";
      shopMsg = `Nochmal tippen zum Kaufen (${fmt(NEON_PRICE)} Münzen).`;
    } else {
      void buy(car, "neon");
      return;
    }
    render();
  }

  // ---------------------------------------------------------------- Fahrt

  function startEngine(v: View, training: boolean): void {
    const car = prefs.car;
    engine.start({
      seed: v.seed,
      car,
      paint: paintOf(car),
      neon: neonOf(car),
      startAt: training ? Date.now() : v.startAt - offset,
      training,
    });
    myResult = null;
  }

  function onRunOver(r: RunResult): void {
    myResult = r;
    if (!r.training && view && view.phase === "race" && myRunner()?.alive) {
      api.sendMove({ type: "crash", round: view.round, dist: r.dist, score: r.score, coins: r.coins, why: r.why || undefined });
      crashRelayUntil = Date.now() + 1500;
    }
    renderLayer();
  }

  function onTap(): void {
    if (!view) return;
    // allein: irgendwohin tippen = nächste Fahrt
    if (view.phase === "board" && isHost() && players.length === 1) api.sendMove({ type: "start" });
    else if (view.phase === "race" && myResult && !myRunner()?.alive) startEngine(view, true);
  }

  function onQuit(): void {
    if (!view) return;
    if (engine.stats().training) {
      engine.stop();
      renderLayer();
      return;
    }
    if (view.phase === "race" && myRunner()?.alive && confirm("Fahrt aufgeben? Gewertet wird, wie weit du bis jetzt gekommen bist.")) {
      const st = engine.stats();
      engine.stop();
      onRunOver({ dist: st.dist, score: st.score, coins: st.coins, why: "aufgegeben", kmh: 0, training: false });
    }
  }

  /** Zwischenstand + Geist verschicken (läuft ständig, tut nur während der Fahrt etwas) */
  const ticker = window.setInterval(() => {
    if (!view || view.phase !== "race") return;
    const st = engine.stats();
    if (st.training || st.seed !== view.seed) return;
    const now = Date.now();
    if (st.st === "run" && myRunner()?.alive && now - lastProgress >= PROGRESS_EVERY_MS) {
      lastProgress = now;
      api.sendMove({ type: "progress", round: view.round, dist: st.dist, score: st.score });
    }
    if (players.length > 1 && (st.st === "run" || st.st === "crash" || now < crashRelayUntil) && now - lastRelay >= 120) {
      lastRelay = now;
      const car = prefs.car;
      const msg: GhostMsg = { t: "g", r: view.round, sd: view.seed, k: car, p: paintOf(car), n: neonOf(car) ? 1 : 0, s: st.score, ...engine.sample() };
      api.relay(msg);
    }
  }, 60);

  // ---------------------------------------------------------------- Rendern: Rennen

  function renderStandings(): void {
    const v = view;
    if (!v || v.phase !== "race" || players.length < 2) {
      replace(standingsEl);
      return;
    }
    const rows = Object.entries(v.runners).map(([id, r]) => {
      const l = live.get(id);
      const mine = id === you;
      const score = mine && r.alive ? engine.stats().score : l && r.alive ? Math.max(l.s, r.score) : r.score;
      return { id, score, out: !r.alive || (!!l?.c && !mine) };
    });
    rows.sort((a, b) => b.score - a.score);
    replace(
      standingsEl,
      rows.slice(0, 5).map((r, i) =>
        h("div", { class: (r.id === you ? "me " : "") + (r.out ? "out" : "") }, `${i + 1}. ${r.out ? "💥 " : ""}${nameOf(r.id)} · ${fmt(r.score)}`),
      ),
    );
  }

  function resultRows(list: { id: string; score: number; dist?: number; why?: string }[]): HTMLElement {
    return h(
      "div",
      { class: "querbeet-table" },
      list.map((r, i) =>
        h(
          "div",
          { class: "querbeet-row" + (r.id === you ? " me" : "") },
          h("span", { class: "querbeet-place" }, i === 0 ? "🏆" : `${i + 1}.`),
          h(
            "span",
            null,
            nameOf(r.id),
            r.dist !== undefined ? h("span", { class: "querbeet-why" }, `${fmt(r.dist)} m${r.why ? ` · ${r.why}` : ""}`) : null,
          ),
          h("b", null, fmt(r.score)),
        ),
      ),
    );
  }

  function totalsList(v: View) {
    return Object.entries(v.totals)
      .filter(([id]) => players.some((p) => p.id === id))
      .map(([id, score]) => ({ id, score }))
      .sort((a, b) => b.score - a.score);
  }

  function earnLine(r: RunResult): HTMLElement {
    const coins = coinsFor(r.dist, r.coins);
    return h(
      "p",
      { class: "querbeet-earn" },
      h("i", { class: "querbeet-coin" }),
      garage ? `+${fmt(coins)} Münzen` : `Mit Konto hättest du jetzt +${fmt(coins)} Münzen`,
    );
  }

  function renderLayer(): void {
    const v = view;
    if (!v) return replace(layer);
    const st = engine.stats();
    const solo = players.length === 1;
    quitBtn.hidden = !(v.phase === "race" && (st.st === "run" || st.st === "ready"));

    // Trainingsfahrt läuft → keine Karte
    if (st.training && (st.st === "run" || st.st === "ready" || st.st === "crash")) return replace(layer);

    if (v.phase === "race") {
      if (myRunner()?.alive || !myResult || st.st === "crash") return replace(layer);
      const waiting = Object.entries(v.runners).filter(([, r]) => r.alive).map(([id]) => nameOf(id));
      const r = myResult;
      replace(
        layer,
        h(
          "div",
          { class: "card querbeet-over stack" },
          h("div", { class: "h2" }, r.training ? "Training vorbei" : "Crash!"),
          h("div", { class: "querbeet-big" }, fmt(r.score)),
          h("p", { class: "muted small" }, `${fmt(r.dist)} m + ${fmt(r.score - r.dist)} Bonus${r.why ? ` · ${r.why}` : ""}`),
          r.training ? null : earnLine(r),
          waiting.length ? h("p", null, `Noch unterwegs: ${waiting.join(", ")}`) : null,
          h("button", { class: "btn btn-primary btn-lg", onclick: () => startEngine(v, true) }, r.training ? "Nochmal trainieren" : "Trainingsfahrt"),
          h("p", { class: "muted small" }, "Training zählt nicht – nur zum Üben, bis alle durch sind."),
        ),
      );
      return;
    }

    if (v.phase === "board") {
      const mine = v.last.find((x) => x.id === you);
      const record = mine && mine.score > 0 && mine.score >= (v.best[you] ?? 0) && v.round > 1;
      const host = isHost();
      replace(
        layer,
        h(
          "div",
          { class: "card querbeet-over stack" },
          h("div", { class: "h2" }, solo ? (record ? "Neuer Rekord!" : "Crash!") : `Runde ${v.round}${v.rounds ? ` von ${v.rounds}` : ""}`),
          solo && mine
            ? [
                h("div", { class: "querbeet-big" }, fmt(mine.score)),
                h("p", { class: "muted small" }, `${fmt(mine.dist)} m + ${fmt(mine.score - mine.dist)} Bonus${mine.why ? ` · ${mine.why}` : ""} · Rekord ${fmt(v.best[you] ?? 0)}`),
                myResult && !myResult.training ? earnLine(myResult) : null,
              ]
            : resultRows(v.last),
          host
            ? h("button", { class: "btn btn-primary btn-lg", onclick: () => api.sendMove({ type: "start" }) }, v.rounds && v.round + 1 === v.rounds ? "Letzte Runde" : "Nächste Fahrt")
            : h("p", { class: "querbeet-wait" }, "Warte auf den Host …"),
          solo && host ? h("p", { class: "muted small" }, "Oder tippe irgendwohin für die nächste Fahrt") : null,
          h("button", { class: "btn", onclick: () => ((menuOpen = true), render()) }, "Garage & Menü"),
        ),
      );
      return;
    }
    replace(layer);
  }

  // ---------------------------------------------------------------- Rendern: Seite

  function renderSetup(v: View): HTMLElement {
    const host = isHost();
    const canConfig = host && (v.phase === "prep" || v.phase === "board");
    const status =
      v.phase === "prep"
        ? "Bereit zum Start"
        : v.phase === "done"
          ? `Fertig nach ${v.round} ${v.round === 1 ? "Runde" : "Runden"}`
          : `Runde ${v.round}${v.rounds ? ` von ${v.rounds}` : ""}`;
    const nextLabel = v.phase === "prep" ? "Los!" : v.rounds && v.round + 1 === v.rounds ? "Letzte Runde" : "Nächste Fahrt";
    return h(
      "div",
      { class: "card stack" },
      h(
        "div",
        { class: "querbeet-head" },
        h("div", { class: "h2" }, "🏎️ Querbeet"),
        h("span", { class: "querbeet-status" }, status),
      ),
      canConfig
        ? [
            h("div", { class: "label" }, "Strecke"),
            h(
              "div",
              { class: "segmented", style: "grid-template-columns: repeat(2, minmax(0, 1fr))" },
              (["frei", "tag"] as Mode[]).map((m) =>
                h("button", { "aria-pressed": String(v.mode === m), onclick: () => api.sendMove({ type: "config", mode: m }) }, MODE_LABEL[m]),
              ),
            ),
            h("p", { class: "muted small" }, v.mode === "tag" ? `Heute (${dayLabel(v.day)}) für alle gleich – mit Tagesrangliste.` : "Jede Fahrt eine neue Strecke."),
            h("div", { class: "label" }, "Runden"),
            h(
              "div",
              { class: "segmented", style: `grid-template-columns: repeat(${ROUND_OPTIONS.length}, minmax(0, 1fr))` },
              ROUND_OPTIONS.map((n) =>
                h(
                  "button",
                  {
                    "aria-pressed": String(v.rounds === n),
                    disabled: n > 0 && n < v.round + 1,
                    onclick: () => api.sendMove({ type: "config", rounds: n }),
                  },
                  roundsLabel(n),
                ),
              ),
            ),
          ]
        : h("p", { class: "muted" }, `${MODE_LABEL[v.mode]} · ${v.rounds ? `${v.rounds} ${v.rounds === 1 ? "Runde" : "Runden"}` : "endlos"}`),
      (v.phase === "board" || v.phase === "done") && v.last.length
        ? [h("div", { class: "label" }, `Runde ${v.round}`), resultRows(v.last)]
        : null,
      (v.phase === "board" || v.phase === "done") && v.round > 1
        ? [h("div", { class: "label" }, "Gesamt"), resultRows(totalsList(v))]
        : null,
      v.phase === "done" || roomPhase !== "playing"
        ? null
        : h(
            "div",
            { class: "querbeet-actions" },
            host
              ? h("button", { class: "btn btn-primary btn-lg", onclick: () => (engine.unlockAudio(), api.sendMove({ type: "start" })) }, nextLabel)
              : h("p", { class: "querbeet-wait" }, "Warte auf den Host …"),
            v.phase === "board" && engine.stats().st !== "idle"
              ? h("button", { class: "btn", onclick: () => ((menuOpen = false), render()) }, "Zurück zur Fahrt")
              : null,
            host && v.phase === "board" ? h("button", { class: "btn btn-ghost", onclick: () => api.sendMove({ type: "end" }) }, "Spiel beenden") : null,
          ),
    );
  }

  function renderGarage(): HTMLElement {
    const car = prefs.car;
    const cur = paintOf(car);
    const hasNeon = !!garage?.neon.includes(car);
    return h(
      "div",
      { class: "card stack" },
      h(
        "div",
        { class: "querbeet-head" },
        h("div", { class: "h2" }, "Garage"),
        garage ? coinEl(garage.coins) : garageState === "loading" ? h("span", { class: "muted small" }, "lädt …") : null,
      ),
      h(
        "div",
        { class: "querbeet-cars" },
        CAR_IDS.map((id) => {
          const info = engine.carInfo(id);
          return h(
            "button",
            {
              class: "querbeet-car",
              "aria-pressed": String(id === car),
              onclick: () => {
                prefs.car = id;
                pending = null;
                shopMsg = "";
                savePrefs();
                render();
              },
            },
            h("img", { src: engine.icon(id, paintOf(id)), alt: "" }),
            info.name,
            h("small", null, info.tag),
          );
        }),
      ),
      h("div", { class: "label" }, "Lackierung"),
      h(
        "div",
        { class: "querbeet-paints" },
        paintChoices(car).map(([col, price]) => {
          const ok = ownsPaint(garage, car, col);
          return h(
            "button",
            {
              class: "querbeet-paint" + (ok ? "" : " lock"),
              style: `background:${col}`,
              "aria-pressed": String(col === cur),
              "aria-label": ok ? "Lackierung wählen" : `Lackierung für ${price} Münzen`,
              onclick: () => onPaint(car, col, price),
            },
            ok ? null : h("small", null, String(price)),
          );
        }),
      ),
      h(
        "button",
        { class: "btn querbeet-neon", "aria-pressed": String(hasNeon && !!prefs.neon[car]), onclick: () => onNeon(car) },
        hasNeon ? (prefs.neon[car] ? "💡 Neon-Licht: an" : "💡 Neon-Licht: aus") : `💡 Neon-Licht kaufen · ${NEON_PRICE}`,
      ),
      h("p", { class: "querbeet-msg muted small", "aria-live": "polite" }, shopMsg),
      garageState === "guest" ? h("p", { class: "muted small" }, "Melde dich an, dann landen deine Münzen im Konto – für Lackierungen und Neon-Licht.") : null,
      h(
        "label",
        { class: "querbeet-toggle" },
        h("input", {
          type: "checkbox",
          checked: prefs.fx,
          onchange: (e: Event) => {
            prefs.fx = (e.target as HTMLInputElement).checked;
            engine.setFx(prefs.fx);
            savePrefs();
          },
        }),
        "Alle Effekte (Wolken, Vögel, Blitz, Wackeln)",
      ),
    );
  }

  function renderDaily(v: View): HTMLElement | null {
    if (v.mode !== "tag" || garageState !== "ok") return null;
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, `📅 Tagesstrecke ${dayLabel(v.day)}`),
      daily.length
        ? h(
            "div",
            { class: "querbeet-table" },
            daily.slice(0, 15).map((d, i) =>
              h(
                "div",
                { class: "querbeet-row" + (d.me ? " me" : "") },
                h("span", { class: "querbeet-place" }, i === 0 ? "🏆" : `${i + 1}.`),
                h("span", null, d.displayName),
                h("b", null, fmt(d.score)),
              ),
            ),
          )
        : h("p", { class: "muted" }, "Heute ist noch niemand gefahren – sei die oder der Erste!"),
      h("p", { class: "muted small" }, "Bestwerte von heute – du, deine Freunde und deine Gruppen."),
    );
  }

  function render(): void {
    const v = view;
    if (!v) return;
    const st = engine.stats();
    const showRace =
      roomPhase === "playing" &&
      (v.phase === "race" || (v.phase === "board" && !menuOpen && st.st !== "idle"));
    raceEl.hidden = !showRace;
    document.documentElement.style.overflow = showRace ? "hidden" : "";
    replace(page, renderSetup(v), renderGarage(), renderDaily(v));
    renderLayer();
    renderStandings();
  }

  // ---------------------------------------------------------------- Sitzung (Anmelden/Abmelden)

  let sessionUser = getSession().user?.id ?? null;
  const offSession = onSession((s) => {
    const id = s.user?.id ?? null;
    if (id !== sessionUser) {
      sessionUser = id;
      void loadGarage();
    }
  });
  void loadGarage();
  const standingsTimer = window.setInterval(renderStandings, 500);

  return {
    update(state) {
      const prev = view;
      view = state.view;
      you = state.you;
      players = state.players;
      roomPhase = state.phase;
      offset = view.now - Date.now();
      const v = view;
      const me = v.runners[you];

      if (v.phase === "race" && engineRound !== v.round) {
        engineRound = v.round;
        menuOpen = false;
        live.clear();
        if (me?.alive) {
          if (serverNow() < v.startAt + 1500) startEngine(v, false);
          else {
            // Seite mitten in der Fahrt neu geladen → Fahrt endet mit dem letzten gemeldeten Stand
            api.sendMove({ type: "quit" });
            api.toast("Deine Fahrt wurde mit dem letzten Stand gewertet.");
          }
        } else engine.idle();
      }
      const st = engine.stats();
      // Server hat die Fahrt beendet (z. B. Verbindung weg) → anhalten
      if (v.phase === "race" && me && !me.alive && !st.training && (st.st === "run" || st.st === "ready")) engine.stop();
      // Runde vorbei → Training anhalten
      if (v.phase !== "race" && st.training && (st.st === "run" || st.st === "ready")) engine.stop();
      if (v.phase === "done" || state.phase !== "playing") {
        engine.stop();
        menuOpen = true;
      }
      // Münzen/Rangliste nach einer Runde neu laden (das Konto speichert im Hintergrund)
      if (prev && prev.phase === "race" && v.phase !== "race") window.setTimeout(() => void loadGarage(), 1500);
      render();
    },
    relay(from, data) {
      const m = data as GhostMsg;
      if (!view || !m || m.t !== "g" || m.r !== view.round || m.sd !== view.seed || from === you) return;
      if (![m.x, m.y, m.a, m.s].every((n) => typeof n === "number" && Number.isFinite(n))) return;
      live.set(from, { s: m.s, c: !!m.c, at: Date.now() });
      engine.ghost(
        from,
        { seed: m.sd, name: nameOf(from), car: isCarId(m.k) ? m.k : "kombi", paint: typeof m.p === "string" && /^#[0-9a-f]{6}$/i.test(m.p) ? m.p : BASE_PAINT.kombi, neon: m.n === 1 },
        { x: m.x, y: m.y, a: m.a, d: m.d ? 1 : 0, f: m.f ? 1 : 0, c: m.c ? 1 : 0 },
      );
    },
    destroy() {
      window.clearInterval(ticker);
      window.clearInterval(standingsTimer);
      offSession();
      engine.destroy();
      raceEl.remove();
      document.documentElement.style.overflow = "";
    },
  };
});
