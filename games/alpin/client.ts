/**
 * „Alpine Rush“ – Spiel-UI im Browser.
 *
 * Zwei Ebenen:
 *   Seite  – Pistenwahl mit Abstimmung, Anzahl Rennen (Host), Jackenfarbe, Ergebnis, Bestzeiten.
 *   Rennen – bildschirmfüllend (client-race.ts). Three.js wird erst hier nachgeladen,
 *            damit weder die Startseite noch andere Spiele davon etwas merken.
 *
 * Netz: eigene Position ~8×/s per Relay, aber nur wenn überhaupt jemand mitfährt. Allein: gar nichts,
 * nur alle paar Sekunden ein Lebenszeichen.
 */
import { h, injectStyle, replace } from "../../client/dom";
import { request } from "../../client/api";
import { getSession, onSession } from "../../client/session";
import { defineClient } from "../client-types";
import type { PublicPlayer } from "../../shared/protocol";
import type { UserInfo } from "../../shared/account";
import type { Race, RaceResult, Recording, Sample } from "./client-race";
import { fmt, fmtTime, isJacket, JACKETS, MISS_PENALTY_MS, PISTE_IDS, PISTEN, type PisteId } from "./rules";
import type { Move, Row, View } from "./server";

const ROUND_OPTIONS = [1, 3, 5, 0];
const PROGRESS_EVERY_MS = 5000;
const RELAY_EVERY_MS = 125;

/** Relay-Nachricht: Runde, Jacke, Stichprobe */
interface Msg {
  t: "s";
  r: number;
  j: number;
  s: Sample;
}

// ------------------------------------------------------------------ Einstellungen + Bestzeiten (Gerät)

const PREFS_KEY = "jmp.alpin";
interface Prefs {
  jacket: string;
  sound: boolean;
  fx: boolean;
  ghost: boolean;
  /** Grafikstufe, die sich auf diesem Gerät bewährt hat (null = noch offen) */
  q: number | null;
}
function loadPrefs(): Prefs {
  const p: Prefs = { jacket: JACKETS[Math.floor(Math.random() * 8)]!, sound: true, fx: !matchMedia("(prefers-reduced-motion: reduce)").matches, ghost: true, q: null };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    if (raw && typeof raw === "object") {
      if (isJacket(raw.jacket)) p.jacket = raw.jacket;
      for (const k of ["sound", "fx", "ghost"] as const) if (typeof raw[k] === "boolean") p[k] = raw[k];
      if (typeof raw.q === "number" && raw.q >= -1 && raw.q <= 2) p.q = Math.round(raw.q);
    }
  } catch {
    /* egal */
  }
  return p;
}

interface Best {
  /** Gesamtzeit mit Strafen */
  ms: number;
  run: Recording;
}
function loadBest(p: PisteId): Best | null {
  try {
    const b = JSON.parse(localStorage.getItem(`${PREFS_KEY}.best.${p}`) ?? "null") as Best | null;
    return b && typeof b.ms === "number" && Array.isArray(b.run) && b.run.length % 5 === 0 && b.run.every((n) => Number.isFinite(n)) ? b : null;
  } catch {
    return null;
  }
}
function saveBest(p: PisteId, b: Best): void {
  try {
    localStorage.setItem(`${PREFS_KEY}.best.${p}`, JSON.stringify(b));
  } catch {
    /* voll oder privat */
  }
}

// ------------------------------------------------------------------ Aussehen

const CSS = `
.alpin { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
.alpin > .card { min-width: 0; }
.alpin-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); flex-wrap: wrap; }
.alpin-pisten { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
.alpin-piste { display: grid; align-content: start; text-align: left; padding: 0; border: 3px solid transparent; border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-2); color: var(--text); font: inherit; cursor: pointer; touch-action: manipulation; box-shadow: var(--shadow); }
.alpin-piste[aria-pressed="true"] { border-color: var(--accent); }
.alpin-piste:disabled { cursor: default; }
.alpin-pic { position: relative; aspect-ratio: 16 / 10; background: var(--sky); }
.alpin-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.alpin-pic span { position: absolute; left: 6px; top: 6px; padding: 2px 9px; border-radius: 999px; font-size: 0.75rem; font-weight: 800; color: white; background: var(--lv); }
.alpin-lv1 { --lv: color-mix(in srgb, var(--fun-4) 70%, black); }
.alpin-lv2 { --lv: color-mix(in srgb, var(--fun-5) 70%, black); }
.alpin-lv3 { --lv: color-mix(in srgb, var(--fun-1) 78%, black); }
.alpin-lv4 { --lv: color-mix(in srgb, var(--text) 30%, black); }
.alpin-info { padding: var(--space-2) var(--space-3) var(--space-3); display: grid; gap: 2px; }
.alpin-info b { line-height: 1.2; }
.alpin-info small { color: var(--muted); line-height: 1.3; }
.alpin-votes { display: flex; flex-wrap: wrap; gap: 4px; min-height: 22px; margin-top: 2px; }
.alpin-votes span { font-size: 0.72rem; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 20%, var(--surface)); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.alpin-jackets { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }
.alpin-jacket { width: 48px; height: 48px; border-radius: 50%; border: 4px solid var(--surface); box-shadow: 0 0 0 2px var(--border); cursor: pointer; padding: 0; touch-action: manipulation; }
.alpin-jacket[aria-pressed="true"] { box-shadow: 0 0 0 3px var(--accent); }
.alpin-toggle { display: flex; align-items: center; gap: var(--space-2); min-height: var(--tap); font-weight: 600; }
.alpin-toggle input { width: 22px; height: 22px; accent-color: var(--accent); flex: none; }
.alpin-table { display: grid; gap: var(--space-1); }
.alpin-row { display: grid; grid-template-columns: 2em minmax(0, 1fr) auto auto; gap: var(--space-2); align-items: center; padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); text-align: left; }
.alpin-row.me { outline: 2px solid var(--accent); }
.alpin-row b { font-variant-numeric: tabular-nums; }
.alpin-row small { display: block; color: var(--muted); font-size: 0.78rem; }
.alpin-pts { font-weight: 800; color: var(--accent); min-width: 2.4em; text-align: right; }
.alpin-place { font-weight: 800; text-align: center; }
.alpin-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-2); }
.alpin-tabs button { padding-left: 2px; padding-right: 2px; min-width: 0; font-size: 0.85rem; }
.alpin-tabs [aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
.alpin-wait { text-align: center; color: var(--muted); }

/* ---------- Rennen (bildschirmfüllend) ---------- */
.alpin-race { position: fixed; inset: 0; z-index: 30; background: var(--sky); overflow: hidden; color: white; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.alpin-race[hidden], .alpin-ov [hidden] { display: none; }
.alpin-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.alpin-ov { position: absolute; inset: 0; overflow: hidden; }
.alpin-vig { position: absolute; inset: 0; opacity: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 45%, transparent 52%, rgb(255 255 255 / 0.34) 100%); }
.alpin-hud { position: absolute; left: 0; right: 0; top: 0; display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; padding: calc(env(safe-area-inset-top) + 10px) calc(env(safe-area-inset-right) + 12px) 0 calc(env(safe-area-inset-left) + 12px); pointer-events: none; }
.alpin-pill, .alpin-place-now { background: rgb(8 16 34 / 0.5); border-radius: 16px; padding: 7px 13px; }
.alpin-time { font-weight: 800; font-size: clamp(21px, 6.4vw, 27px); line-height: 1; font-variant-numeric: tabular-nums; min-width: 3.9em; }
.alpin-sub { font-size: 13px; opacity: 0.9; margin-top: 3px; font-variant-numeric: tabular-nums; }
.alpin-place-now { font-weight: 800; font-size: 22px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.alpin-ibs { display: flex; gap: 8px; }
.alpin-ib { pointer-events: auto; width: 48px; height: 48px; border: 0; border-radius: 16px; background: rgb(8 16 34 / 0.5); color: white; display: grid; place-items: center; padding: 0; cursor: pointer; touch-action: manipulation; }
.alpin-ib:focus-visible { outline: 3px solid var(--fun-3); }
.alpin-ib.off { color: rgb(255 255 255 / 0.4); }
.alpin-ib.off::after { content: ""; position: absolute; width: 30px; height: 3px; background: var(--fun-1); transform: rotate(-45deg); border-radius: 2px; }
.alpin-combo, .alpin-pop, .alpin-count { position: absolute; left: 50%; pointer-events: none; opacity: 0; font-weight: 900; font-style: italic; white-space: nowrap; text-shadow: 0 2px 0 rgb(8 16 34 / 0.55), 0 0 16px rgb(8 16 34 / 0.45); }
.alpin-combo { top: calc(env(safe-area-inset-top) + 82px); font-size: 26px; color: var(--fun-3); transform: translateX(-50%); transition: opacity 0.2s; }
.alpin-combo.on { opacity: 1; animation: alpin-bump 0.32s ease-out; }
.alpin-combo.fire { color: var(--fun-2); font-size: 31px; }
.alpin-pop { top: 27%; font-size: clamp(21px, 6vw, 32px); transform: translateX(-50%); }
.alpin-pop.go { animation: alpin-pop 1.25s ease-out; }
.alpin-pop.good { color: var(--fun-3); }
.alpin-pop.bad { color: color-mix(in srgb, var(--fun-1) 75%, white); }
.alpin-count { top: 36%; font-size: 118px; line-height: 1; transform: translate(-50%, -50%); }
.alpin-count.go { animation: alpin-count 1s ease-out; }
.alpin-count.last { color: var(--fun-4); }
.alpin-bar { position: absolute; right: calc(env(safe-area-inset-right) + 20px); top: calc(env(safe-area-inset-top) + 82px); height: 30%; width: 6px; border-radius: 3px; background: rgb(8 16 34 / 0.45); pointer-events: none; }
.alpin-bar u { position: absolute; left: 0; right: 0; height: 2px; background: rgb(255 255 255 / 0.4); }
.alpin-bar i { position: absolute; left: 50%; width: 13px; height: 13px; margin: 0 0 -6px -6.5px; border-radius: 50%; border: 2px solid white; box-sizing: border-box; }
.alpin-bar i.me { width: 19px; height: 19px; margin: 0 0 -9px -9.5px; border-width: 3px; z-index: 1; }
.alpin-speed { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 14px); transform: translateX(-50%); text-align: center; line-height: 1; pointer-events: none; text-shadow: 0 2px 8px rgb(8 16 34 / 0.7); }
.alpin-speed b { font-size: 38px; font-weight: 900; font-style: italic; font-variant-numeric: tabular-nums; }
.alpin-speed small { display: block; font-weight: 700; opacity: 0.9; }
.alpin-speed.fast b { color: var(--fun-3); }
.alpin-hint { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 84px); transform: translateX(-50%); font-size: 14px; background: rgb(8 16 34 / 0.5); border-radius: 999px; padding: 7px 16px; pointer-events: none; white-space: nowrap; }
.alpin-hint b { display: inline-block; min-width: 1.5em; text-align: center; border-radius: 5px; background: rgb(255 255 255 / 0.22); padding: 0 5px; margin-right: 3px; }
.alpin-pads { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; align-items: flex-end; padding: 0 calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 58px) calc(env(safe-area-inset-left) + 12px); pointer-events: none; }
.alpin-steer { --s: 0; position: relative; width: 158px; height: 84px; border-radius: 42px; background: rgb(8 16 34 / 0.34); border: 2px solid rgb(255 255 255 / 0.5); display: flex; justify-content: space-between; align-items: center; padding: 0 14px; box-sizing: border-box; }
.alpin-steer span { display: grid; opacity: 0.85; }
.alpin-steer i { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px; border-radius: 50%; background: rgb(255 255 255 / 0.3); border: 2px solid white; box-sizing: border-box; transform: translateX(calc(var(--s) * 44px)); }
.alpin-steer.on { background: rgb(8 16 34 / 0.5); }
.alpin-tbs { display: grid; grid-template-columns: 66px 88px; gap: 8px; align-items: end; justify-items: end; }
.alpin-tb { pointer-events: auto; width: 66px; height: 66px; border-radius: 50%; background: rgb(8 16 34 / 0.34); border: 2px solid rgb(255 255 255 / 0.6); display: grid; place-content: center; justify-items: center; box-sizing: border-box; touch-action: none; }
.alpin-tb small { font-size: 11px; font-weight: 700; line-height: 1; margin-top: -2px; }
.alpin-tb.jump { grid-column: 2; width: 72px; height: 72px; justify-self: center; }
.alpin-tb.brake { grid-row: 2; grid-column: 1; width: 58px; height: 58px; }
.alpin-tb.tuck { grid-row: 2; grid-column: 2; width: 88px; height: 88px; background: color-mix(in srgb, var(--accent) 55%, transparent); }
.alpin-tb.on { transform: scale(0.93); background: rgb(255 255 255 / 0.35); }
.alpin-ov.done .alpin-pads, .alpin-ov.done .alpin-hint, .alpin-ov.done .alpin-speed, .alpin-ov.done .alpin-combo { display: none; }
.alpin-layer { position: absolute; inset: 0; display: grid; align-items: end; justify-items: center; padding: calc(env(safe-area-inset-top) + 76px) 14px calc(env(safe-area-inset-bottom) + 14px); pointer-events: none; }
.alpin-layer:empty { display: none; }
.alpin-over { pointer-events: auto; width: min(440px, 100%); max-height: 100%; overflow: auto; text-align: center; color: var(--text); animation: alpin-in 0.45s ease-out; box-sizing: border-box; touch-action: pan-y; }
.alpin-big { font-size: 46px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
.alpin-facts { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-2); }
.alpin-load { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; font-weight: 800; font-size: 20px; color: var(--text); pointer-events: none; }
@keyframes alpin-in { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }
@keyframes alpin-bump { 0% { transform: translateX(-50%) scale(1.45); } 100% { transform: translateX(-50%) scale(1); } }
@keyframes alpin-pop { 0% { opacity: 0; transform: translate(-50%, 14px) scale(0.8); } 14% { opacity: 1; transform: translate(-50%, 0) scale(1.08); } 70% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -34px) scale(1); } }
@keyframes alpin-count { 0% { opacity: 0; transform: translate(-50%, -50%) scale(1.7); } 22% { opacity: 1; transform: translate(-50%, -50%) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -50%) scale(0.85); } }
@media (max-width: 520px) { .alpin-hint { display: none; } }
@media (max-width: 340px) { .alpin-steer { width: 138px; } }
@media (orientation: landscape) and (max-height: 480px) { .alpin-pads { padding-bottom: calc(env(safe-area-inset-bottom) + 14px); } .alpin-bar { height: 40%; } .alpin-count { font-size: 84px; } }
@media (prefers-reduced-motion: reduce) { .alpin-over, .alpin-combo.on { animation: none; } }
`;

interface TimeRow extends UserInfo {
  piste: string;
  ms: number;
  me: boolean;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("alpin", CSS);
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
  let roomPhase = "playing";
  /** Serverzeit − eigene Uhr. Der kleinste gemessene Netz-Umweg zählt (genauester Wert). */
  let offset = -Infinity;
  let raceRound = -1;
  let mine: (RaceResult & { record: boolean; before: number | null; round: number }) | null = null;
  let menuOpen = false;
  /** Ergebnis-Karte erst ab diesem Zeitpunkt zeigen (performance.now) */
  let cardFrom = 0;
  /** Letztes Rennen: Zieleinlauf noch ausspielen, bevor das Endergebnis kommt */
  let outro = 0;
  let lastProgress = 0;
  let lastRelay = 0;
  let dead = false;
  let loadError = "";
  let boardTab: PisteId = PISTE_IDS[0];
  let times: TimeRow[] = [];
  let account = false;

  const page = h("div", { class: "alpin" });
  const raceEl = h("div", { class: "alpin-race", hidden: true });
  const layer = h("div", { class: "alpin-layer" });
  const loading = h("div", { class: "alpin-load" }, "⛷️", "Piste wird präpariert …");
  raceEl.append(loading, layer);
  root.append(page);
  document.body.append(raceEl);

  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const isHost = () => !!view && view.hostId === you;
  const myRunner = () => view?.runners[you];

  // ---------------------------------------------------------------- 3D-Teil nachladen

  let race: Race | null = null;
  let warm = 0;
  void import("./client-race")
    .then((m) => {
      if (dead) return;
      race = m.createRace(
        raceEl,
        {
          onFinish: (r, run) => finished(r, run),
          onQuit: () => quit(),
          onSound: (on) => {
            prefs.sound = on;
            savePrefs();
          },
          onQuality: (q) => {
            prefs.q = q;
            savePrefs();
          },
        },
        prefs.q,
      );
      race.setSound(prefs.sound);
      race.setFx(prefs.fx);
      loading.remove();
      maybeStart();
      prewarm();
    })
    .catch((e: unknown) => {
      if (dead) return;
      console.error(e);
      loadError = "Dein Browser kann die 3D-Grafik nicht starten (WebGL fehlt oder ist abgeschaltet).";
      replace(loading, "😕", loadError);
      loading.style.padding = "24px";
      loading.style.textAlign = "center";
      render();
      maybeStart();
    });

  /** Piste mit den meisten Stimmen schon im Menü bauen – dann startet das Rennen ohne Ruckeln */
  function prewarm(): void {
    window.clearTimeout(warm);
    if (!view || (view.phase !== "prep" && view.phase !== "board")) return;
    warm = window.setTimeout(() => {
      // Nach dem Ziel läuft die Siegerrunde noch → nicht unter den Füßen wegziehen
      if (dead || !race || !view || race.state() !== "idle" || (view.phase !== "prep" && view.phase !== "board")) return;
      race.prepare(leading(view) ?? PISTE_IDS[0]);
    }, 700);
  }
  /** Welche Piste würde gerade gewinnen? null = Gleichstand, der Server lost aus */
  function leading(v: View): PisteId | null {
    const count = (p: PisteId) => Object.entries(v.votes).filter(([id, x]) => x === p && players.some((q) => q.id === id)).length;
    const top = Math.max(...PISTE_IDS.map(count));
    if (!top) return PISTE_IDS[0];
    const host = v.votes[v.hostId];
    if (host && count(host) === top) return host;
    const best = PISTE_IDS.filter((p) => count(p) === top);
    return best.length === 1 ? best[0]! : null;
  }

  // ---------------------------------------------------------------- Rennen

  function maybeStart(): void {
    const v = view;
    if (!v || v.phase !== "race" || raceRound === v.round) return;
    if (loadError) {
      raceRound = v.round;
      if (myRunner()?.state === "run") api.sendMove({ type: "quit" });
      return;
    }
    if (!race) return;
    raceRound = v.round;
    menuOpen = false;
    mine = null;
    if (myRunner()?.state !== "run") return;
    const startAt = v.startAt - offset;
    if (Date.now() > startAt + 9000) {
      // Seite mitten im Rennen neu geladen → Fahrt verloren, aber nur diese
      api.sendMove({ type: "quit" });
      api.toast("Dieses Rennen lief schon – beim nächsten bist du wieder dabei.");
      return;
    }
    const seats = Object.keys(v.runners);
    const best = players.length === 1 && prefs.ghost ? loadBest(v.piste) : null;
    const startO = {
      piste: v.piste,
      seat: Math.max(0, seats.indexOf(you)),
      seats: seats.length,
      jacket: prefs.jacket,
      startAt,
      best: best ? { run: best.run, label: `Bestzeit ${fmtTime(best.ms)}` } : null,
    };
    lastProgress = Date.now();
    // erst die Ladeanzeige/Leinwand zeigen, dann bauen
    requestAnimationFrame(() => {
      if (!dead && view?.phase === "race" && view.round === v.round) race?.start(startO);
    });
  }

  function finished(r: RaceResult, run: Recording): void {
    const v = view;
    if (!v) return;
    const total = r.ms + r.missed * MISS_PENALTY_MS;
    const before = loadBest(v.piste);
    const record = !before || total < before.ms;
    if (record) saveBest(v.piste, { ms: total, run });
    mine = { ...r, record, before: before?.ms ?? null, round: v.round };
    if (v.phase === "race" && myRunner()?.state === "run") api.sendMove({ type: "finish", round: v.round, ms: r.ms, missed: r.missed, style: Math.round(r.style), kmh: r.kmh });
    // ein letztes Mal die Zielposition verschicken
    lastRelay = 0;
    cardFrom = performance.now() + 1600;
    window.setTimeout(() => !dead && render(), 1650);
  }

  function quit(): void {
    if (view?.phase === "race" && myRunner()?.state === "run") {
      if (!confirm("Rennen aufgeben?")) return;
      race?.stop();
      api.sendMove({ type: "quit" });
    }
    menuOpen = true;
    race?.stop();
    render();
    prewarm();
  }

  const ticker = window.setInterval(() => {
    const v = view;
    if (!v || !race || v.phase !== "race" || raceRound !== v.round) return;
    const st = race.state();
    if (st === "idle") return;
    const now = Date.now();
    if (myRunner()?.state === "run" && st === "run" && now - lastProgress >= PROGRESS_EVERY_MS) {
      lastProgress = now;
      api.sendMove({ type: "progress", round: v.round, d: Math.round(race.progress().d) });
    }
    // Allein auf der Piste → nichts senden. Im Ziel reicht ein Lebenszeichen pro Sekunde.
    const others = players.some((p) => p.id !== you && p.connected !== false && v.runners[p.id]);
    if (others && now - lastRelay >= (st === "run" ? RELAY_EVERY_MS : 1000) - 15) {
      lastRelay = now;
      api.relay({ t: "s", r: v.round, j: JACKETS.indexOf(prefs.jacket), s: race.sample() } satisfies Msg);
    }
  }, 40);

  // ---------------------------------------------------------------- Bausteine

  function rows(list: Row[], points: boolean): HTMLElement {
    const top = list.find((r) => r.fin);
    return h(
      "div",
      { class: "alpin-table" },
      list.map((r) =>
        h(
          "div",
          { class: "alpin-row" + (r.id === you ? " me" : "") },
          h("span", { class: "alpin-place" }, !r.fin ? "–" : (["🥇", "🥈", "🥉"][r.place - 1] ?? `${r.place}.`)),
          h(
            "span",
            null,
            nameOf(r.id),
            h("small", null, r.fin ? `${r.missed ? `${r.missed} Tor${r.missed > 1 ? "e" : ""} verpasst · ` : "Alle Tore · "}Stil ${fmt(r.style)} · ${r.kmh} km/h` : `nicht im Ziel · ${fmt(r.d)} m`),
          ),
          h("b", null, r.fin ? (top && r !== top && r.total > top.total ? `+${fmtTime(r.total - top.total).replace(/^0:0?/, "")}` : fmtTime(r.total)) : ""),
          points ? h("span", { class: "alpin-pts" }, `+${r.points}`) : h("span"),
        ),
      ),
    );
  }
  function standings(v: View): HTMLElement {
    const list = Object.entries(v.points)
      .filter(([id]) => players.some((p) => p.id === id))
      .sort((a, b) => b[1] - a[1]);
    return h(
      "div",
      { class: "alpin-table" },
      list.map(([id, n], i) =>
        h("div", { class: "alpin-row" + (id === you ? " me" : "") }, h("span", { class: "alpin-place" }, `${i + 1}.`), h("span", null, nameOf(id)), h("span"), h("span", { class: "alpin-pts" }, String(n))),
      ),
    );
  }

  function pisteCards(v: View): HTMLElement {
    const open = (v.phase === "prep" || v.phase === "board") && roomPhase === "playing";
    const solo = players.length === 1;
    return h(
      "div",
      { class: "alpin-pisten" },
      PISTE_IDS.map((id) => {
        const p = PISTEN[id];
        const best = loadBest(id);
        const voters = Object.entries(v.votes).filter(([pid, x]) => x === id && players.some((q) => q.id === pid));
        return h(
          "button",
          {
            class: "alpin-piste",
            type: "button",
            disabled: !open,
            "aria-pressed": String(v.votes[you] === id),
            onclick: () => {
              boardTab = id;
              api.sendMove({ type: "vote", piste: id });
            },
          },
          h("div", { class: `alpin-pic alpin-lv${p.level}` }, h("img", { src: `/alpin/${id}.webp`, alt: "", loading: "lazy", width: 480, height: 300 }), h("span", null, p.levelName)),
          h(
            "div",
            { class: "alpin-info" },
            h("b", null, `${p.icon} ${p.name}`),
            h("small", null, p.text),
            h("small", null, `${fmt(p.length)} m · ${p.gates} Tore${best ? ` · Bestzeit ${fmtTime(best.ms)}` : ""}`),
            solo ? null : h("div", { class: "alpin-votes" }, voters.map(([pid]) => h("span", null, `✓ ${pid === you ? "Du" : nameOf(pid)}`))),
          ),
        );
      }),
    );
  }

  function startButton(v: View): HTMLElement {
    if (!isHost()) return h("p", { class: "alpin-wait" }, "Warte auf den Host …");
    const id = leading(v);
    const name = id ? PISTEN[id].name : "das Los entscheidet";
    const label = `${v.phase === "prep" ? "Los" : v.rounds && v.round + 1 === v.rounds ? "Letztes Rennen" : "Nächstes Rennen"}: ${name}`;
    return h(
      "button",
      {
        class: "btn btn-primary btn-lg",
        disabled: !!loadError,
        onclick: () => {
          race?.unlockAudio();
          api.sendMove({ type: "start" });
        },
      },
      label,
    );
  }

  // ---------------------------------------------------------------- Karte über dem Rennen

  function renderLayer(): void {
    const v = view;
    if (!v || raceEl.hidden) return replace(layer);
    const solo = players.length === 1;
    const st = race?.state() ?? "idle";
    if (st === "done" && performance.now() < cardFrom) return replace(layer); // erst jubeln, dann rechnen
    if (v.phase === "race") {
      if (loadError || myRunner()?.state === "run" || (st === "done" && !mine)) return replace(layer);
      const waiting = Object.entries(v.runners).filter(([, r]) => r.state === "run").map(([id]) => nameOf(id));
      replace(
        layer,
        h(
          "div",
          { class: "card alpin-over stack" },
          mine ? result(mine) : h("div", { class: "h2" }, "Du bist raus"),
          h("p", { class: "muted" }, `Noch unterwegs: ${waiting.join(", ")}`),
        ),
      );
      return;
    }
    if (v.phase === "board") {
      const fine = mine && mine.round === v.round;
      replace(
        layer,
        h(
          "div",
          { class: "card alpin-over stack" },
          solo ? (fine ? result(mine!) : h("div", { class: "h2" }, "Nicht im Ziel")) : [h("div", { class: "h2" }, `Rennen ${v.round}${v.rounds ? ` von ${v.rounds}` : ""}`), fine && mine!.record ? h("p", null, "⭐ Neue persönliche Bestzeit!") : null, rows(v.last, true)],
          solo && isHost()
            ? h("button", { class: "btn btn-primary btn-lg", onclick: () => again(v) }, "Nochmal fahren")
            : null,
          h(
            "button",
            {
              class: solo ? "btn" : "btn btn-primary btn-lg",
              onclick: () => {
                menuOpen = true;
                race?.stop();
                render();
                prewarm();
              },
            },
            solo ? "Andere Piste" : "Weiter zur Abstimmung",
          ),
        ),
      );
      return;
    }
    replace(layer);
  }
  function again(v: View): void {
    race?.unlockAudio();
    if (v.votes[you] !== v.piste) api.sendMove({ type: "vote", piste: v.piste });
    api.sendMove({ type: "start" });
  }

  function result(r: NonNullable<typeof mine>): HTMLElement {
    const total = r.ms + r.missed * MISS_PENALTY_MS;
    return h(
      "div",
      { class: "stack" },
      h("div", { class: "h2" }, r.record ? (r.before === null ? "Im Ziel!" : "⭐ Neue Bestzeit!") : "Im Ziel!"),
      h("div", { class: "alpin-big" }, fmtTime(total)),
      r.before !== null ? h("p", { class: "muted small" }, r.record ? `${fmtTime(r.before - total).replace(/^0:0?/, "")} s schneller als vorher` : `Bestzeit ${fmtTime(r.before)} (+${fmtTime(total - r.before).replace(/^0:0?/, "")})`) : null,
      h(
        "div",
        { class: "alpin-facts" },
        h("span", { class: "chip" }, r.missed ? `Tore ${r.passed}/${r.gates} (+${(r.missed * MISS_PENALTY_MS) / 1000} s)` : `Alle ${r.gates} Tore`),
        h("span", { class: "chip" }, `Stil ${fmt(r.style)}`),
        h("span", { class: "chip" }, `${r.kmh} km/h`),
        r.falls ? h("span", { class: "chip" }, `${r.falls} ${r.falls === 1 ? "Sturz" : "Stürze"}`) : null,
      ),
    );
  }

  // ---------------------------------------------------------------- Seite

  function renderMain(v: View): HTMLElement {
    const host = isHost();
    const open = v.phase === "prep" || v.phase === "board";
    const solo = players.length === 1;
    const status = v.phase === "prep" ? "" : v.phase === "done" ? `Fertig nach ${v.round} Rennen` : `Rennen ${v.round}${v.rounds ? ` von ${v.rounds}` : ""}`;
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "alpin-head" }, h("div", { class: "h2" }, "⛷️ Alpine Rush"), status ? h("span", { class: "muted" }, status) : null),
      loadError ? h("p", null, loadError) : null,
      (v.phase === "board" || v.phase === "done") && v.last.length ? [h("div", { class: "label" }, `Ergebnis: ${PISTEN[v.piste].name}`), rows(v.last, !solo)] : null,
      !solo && v.round > 1 && (v.phase === "board" || v.phase === "done") ? [h("div", { class: "label" }, "Gesamtwertung"), standings(v)] : null,
      open && roomPhase === "playing" ? [h("div", { class: "label" }, solo ? "Piste" : "Welche Piste? Tippt ab – die meisten Stimmen gewinnen"), pisteCards(v)] : null,
      open && host && !solo
        ? [
            h("div", { class: "label" }, "Anzahl Rennen"),
            h(
              "div",
              { class: "segmented", style: `grid-template-columns: repeat(${ROUND_OPTIONS.length}, minmax(0, 1fr))` },
              ROUND_OPTIONS.map((n) =>
                h("button", { type: "button", "aria-pressed": String(v.rounds === n), disabled: n > 0 && n < v.round + 1, onclick: () => api.sendMove({ type: "config", rounds: n }) }, n ? String(n) : "∞"),
              ),
            ),
          ]
        : null,
      open && roomPhase === "playing" ? startButton(v) : null,
      v.phase === "board" && host && roomPhase === "playing" ? h("button", { class: "btn btn-ghost", onclick: () => api.sendMove({ type: "end" }) }, "Spiel beenden") : null,
    );
  }

  function toggle(label: string, on: boolean, set: (v: boolean) => void): HTMLElement {
    return h(
      "label",
      { class: "alpin-toggle" },
      h("input", {
        type: "checkbox",
        checked: on,
        onchange: (e: Event) => {
          set((e.target as HTMLInputElement).checked);
          savePrefs();
        },
      }),
      label,
    );
  }

  function renderGear(): HTMLElement {
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, "Deine Jacke"),
      h(
        "div",
        { class: "alpin-jackets" },
        JACKETS.map((c) =>
          h("button", {
            class: "alpin-jacket",
            type: "button",
            style: `background:${c}`,
            "aria-label": "Jackenfarbe wählen",
            "aria-pressed": String(c === prefs.jacket),
            onclick: () => {
              prefs.jacket = c;
              savePrefs();
              render();
            },
          }),
        ),
      ),
      players.length === 1 ? toggle("Gegen deine eigene Bestzeit fahren", prefs.ghost, (v) => (prefs.ghost = v)) : null,
      toggle("Alle Effekte (Wackeln, Windlinien, viel Schnee)", prefs.fx, (v) => {
        prefs.fx = v;
        race?.setFx(v);
      }),
      toggle("Ton", prefs.sound, (v) => {
        prefs.sound = v;
        race?.setSound(v);
      }),
    );
  }

  function renderTimes(): HTMLElement | null {
    if (!account) return h("p", { class: "muted small center" }, "Mit Konto siehst du hier auch die Bestzeiten deiner Freunde.");
    const list = times.filter((t) => t.piste === boardTab).slice(0, 15);
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, "🏆 Bestzeiten"),
      h(
        "div",
        { class: "alpin-tabs" },
        PISTE_IDS.map((id) =>
          h("button", { class: "btn", type: "button", "aria-pressed": String(id === boardTab), "aria-label": PISTEN[id].name, onclick: () => ((boardTab = id), render()) }, `${PISTEN[id].icon} ${PISTEN[id].levelName}`),
        ),
      ),
      list.length
        ? h(
            "div",
            { class: "alpin-table" },
            list.map((t, i) => h("div", { class: "alpin-row" + (t.me ? " me" : "") }, h("span", { class: "alpin-place" }, `${i + 1}.`), h("span", null, t.displayName), h("b", null, fmtTime(t.ms)), h("span"))),
          )
        : h("p", { class: "muted" }, "Hier ist noch niemand gefahren."),
      h("p", { class: "muted small" }, "Du, deine Freunde und deine Gruppen. Strafsekunden zählen mit."),
    );
  }

  let scrollLock = false;
  function render(): void {
    const v = view;
    if (!v) return;
    const st = race?.state() ?? "idle";
    const show = outro ? !menuOpen : roomPhase === "playing" && !menuOpen && (v.phase === "race" ? !(loadError || (raceRound === v.round && st === "idle" && myRunner()?.state !== "run")) : v.phase === "board" && st !== "idle");
    raceEl.hidden = !show;
    if (show !== scrollLock) {
      scrollLock = show;
      document.documentElement.style.overflow = show ? "hidden" : "";
    }
    // Hinter dem Rennen nichts neu aufbauen (läuft sonst bei jedem Zug mitten in der Fahrt)
    if (!show) {
      replace(page, v.phase === "race" ? h("div", { class: "card stack" }, h("div", { class: "h2" }, "Rennen läuft"), h("p", { class: "muted" }, `Noch unterwegs: ${Object.entries(v.runners).filter(([, r]) => r.state === "run").map(([id]) => nameOf(id)).join(", ")}`)) : renderMain(v), v.phase === "done" ? null : renderGear(), renderTimes());
    }
    renderLayer();
  }

  // ---------------------------------------------------------------- Konto

  async function loadTimes(): Promise<void> {
    account = !!getSession().user;
    if (account) {
      try {
        const res = await request<{ times: TimeRow[] }>("/api/me/alpin");
        if (Array.isArray(res.times)) times = res.times;
      } catch {
        /* Liste bleibt, wie sie ist */
      }
    }
    if (!dead) render();
  }
  let sessionUser = getSession().user?.id ?? null;
  const offSession = onSession((s) => {
    const id = s.user?.id ?? null;
    if (id === sessionUser) return;
    sessionUser = id;
    void loadTimes();
  });
  void loadTimes();

  return {
    update(state) {
      const before = view;
      view = state.view;
      you = state.you;
      players = state.players;
      roomPhase = state.phase;
      const v = view;
      // Jede Nachricht kommt etwas verspätet an → der größte Wert liegt am nächsten an der Wahrheit
      offset = Math.max(offset, v.now - Date.now());
      if (before && !before.votes[you] && v.votes[you]) boardTab = v.votes[you]!;
      maybeStart();
      const st = race?.state() ?? "idle";
      // Server hat die Fahrt beendet (Zielschluss, Verbindung weg) → anhalten
      if (v.phase === "race" && raceRound === v.round && myRunner()?.state === "out" && st === "run") race?.stop();
      if ((v.phase === "board" || v.phase === "done") && (st === "run" || st === "ready")) race?.stop();
      if (v.phase === "done" || state.phase !== "playing") {
        const wait = cardFrom + 1600 - performance.now();
        if (st === "done" && wait > 0) {
          outro ||= window.setTimeout(() => {
            outro = 0;
            if (dead) return;
            race?.stop();
            menuOpen = true;
            render();
          }, wait);
        } else {
          race?.stop();
          menuOpen = true;
        }
      }
      for (const p of before ? Object.keys(before.runners) : []) if (!players.some((q) => q.id === p)) race?.dropRival(p);
      if (before?.phase === "race" && v.phase !== "race") window.setTimeout(() => !dead && void loadTimes(), 1500);
      if (v.phase !== before?.phase || JSON.stringify(v.votes) !== JSON.stringify(before?.votes)) prewarm();
      render();
    },
    relay(from, data) {
      const m = data as Msg;
      if (!view || !race || !m || m.t !== "s" || m.r !== view.round || from === you || !view.runners[from]) return;
      if (!Array.isArray(m.s) || m.s.length !== 10 || !m.s.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e7)) return;
      race.rival(from, nameOf(from), JACKETS[m.j] ?? JACKETS[0]!, m.s);
    },
    destroy() {
      dead = true;
      window.clearInterval(ticker);
      window.clearTimeout(warm);
      window.clearTimeout(outro);
      offSession();
      race?.destroy();
      raceEl.remove();
      document.documentElement.style.overflow = "";
    },
  };
});
