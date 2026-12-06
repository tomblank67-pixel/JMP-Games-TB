/**
 * KRATERKRAWALL – Client-UI (Vorbereitung, Steuerung, Layout, Ton). Das Spielfeld selbst
 * (Kamera, Landschaft, Effekte, Schuss-Animation) steckt in ./client-render.ts.
 *
 * Vorbereitung (Phase "prep"): Host stellt Modus, Übung, Karte, Zugzeit und Computer-Gegner
 * ein; jeder wählt Team und Aussehen. Dann „Los geht's“.
 *
 * Bedienung in der Partie:
 * - Eigener Zug: mit EINEM Finger irgendwo auf der Karte ziehen = zielen wie mit einer
 *   Schleuder (nach hinten ziehen, Länge = Kraft). Zwei Finger schieben/zoomen.
 *   −/+ zum Feinjustieren, Waffen und Items als Auswahl-Fenster.
 * - Fahren: ◀/▶ gedrückt halten (oder Pfeiltasten). Der eigene Panzer fährt sofort lokal
 *   los (flüssig); der Server bekommt laufend die neue Position und prüft den Treibstoff.
 * - Sonst: ein Finger schiebt die Karte, zwei Finger zoomen. Am PC: Mausrad zoomt,
 *   rechte Maustaste schiebt.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, modal } from "../../client/dom";
import type { Fx, Move, Tank, View } from "./server";
import {
  DRIVE_SPEED,
  FUEL_PER_TURN,
  ITEMS,
  JETPACK_RANGE,
  MAPS,
  MAP_BY_ID,
  MAX_HP,
  MAX_X,
  MIN_X,
  WEAPONS,
  WEAPON_BY_ID,
  clamp,
  driveAlong,
  pathLen,
  type ItemId,
  type WeaponId,
} from "./logic";
import {
  BOT_LEVELS,
  COLOR_COUNT,
  COLOR_VARS,
  FLAGS,
  HATS,
  MAX_TANKS,
  TEAM_COLOR,
  TURN_SECS,
  type Style,
} from "./rules";
import { Battlefield, paintTank, readPalette } from "./client-render";
import { Sfx } from "./client-sound";

const CSS = `
.krater { display: grid; gap: var(--space-3); }
.krater-stage { position: relative; height: clamp(260px, calc(100dvh - 330px), 640px); border-radius: var(--radius-lg); overflow: hidden; background: var(--sky); box-shadow: var(--shadow); }
.krater-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.krater-hud { position: absolute; left: var(--space-2); right: var(--space-2); top: var(--space-2); display: flex; gap: var(--space-2); align-items: flex-start; pointer-events: none; }
.krater-hud > * { pointer-events: auto; }
.krater-pill { display: inline-flex; align-items: center; gap: var(--space-2); min-height: 36px; padding: 0 var(--space-3); border-radius: 999px; background: var(--glass); box-shadow: var(--shadow); font-weight: 700; font-size: .9rem; white-space: nowrap; }
.krater-who { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.krater-who.krater-mine { background: var(--accent); color: var(--on-accent); }
.krater-time { font-variant-numeric: tabular-nums; }
.krater-time.krater-low { color: var(--danger); animation: krater-pulse 1s infinite; }
.krater-wind-bar { display: inline-flex; gap: 2px; }
.krater-wind-bar i { width: 4px; height: 12px; border-radius: 2px; background: var(--border); }
.krater-wind-bar i.on { background: var(--fun-5); }
.krater-msg { position: absolute; left: 50%; top: 56px; transform: translateX(-50%); max-width: calc(100% - 2 * var(--space-3)); padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--glass); box-shadow: var(--shadow); font-weight: 600; text-align: center; pointer-events: none; opacity: 0; transition: opacity .3s; }
.krater-msg.show { opacity: 1; }
.krater-hint { position: absolute; left: var(--space-2); right: calc(44px + 2 * var(--space-2)); bottom: var(--space-2); display: flex; justify-content: center; text-align: center; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--glass); box-shadow: var(--shadow); font-size: .85rem; pointer-events: none; }
.krater-hint button { pointer-events: auto; }
.krater-zoom { position: absolute; right: var(--space-2); bottom: var(--space-2); display: flex; flex-direction: column; gap: var(--space-2); }
.krater-zoom .krater-pill { width: 44px; height: 44px; padding: 0; justify-content: center; border: none; color: var(--text); font-size: 1.2rem; cursor: pointer; }
.krater-panel { display: grid; gap: var(--space-2); padding: var(--space-3); }
.krater-aim { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.krater-num { display: grid; grid-template-columns: var(--tap) 1fr var(--tap); align-items: center; background: var(--surface-2); border-radius: var(--radius); }
.krater-num .btn { padding: 0; min-width: 0; font-size: 1.3rem; border: none; background: transparent; }
.krater-num div { text-align: center; line-height: 1.05; font-variant-numeric: tabular-nums; }
.krater-num b { font-size: 1.15rem; }
.krater-num small { display: block; color: var(--muted); font-size: .7rem; }
.krater-row2 { display: grid; grid-template-columns: 1fr auto; gap: var(--space-2); }
.krater-choose { justify-content: flex-start; gap: var(--space-2); padding: 0 var(--space-3); min-width: 0; }
.krater-choose span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.krater-choose .krater-ammo { margin-left: auto; color: var(--muted); font-weight: 600; }
.krater-row3 { display: grid; grid-template-columns: var(--tap) 1fr var(--tap) 1.25fr; gap: var(--space-2); align-items: center; }
.krater-row3 .btn { padding: 0; touch-action: none; }
.krater-fuel { position: relative; height: var(--tap); border-radius: var(--radius); background: var(--surface-2); overflow: hidden; display: grid; place-items: center; font-size: .75rem; color: var(--muted); }
.krater-fuel > span { position: absolute; left: 0; top: 0; bottom: 0; background: var(--fun-3); opacity: .7; }
.krater-fuel > em { position: relative; font-style: normal; font-weight: 700; }
.krater-fire { font-size: 1.1rem; padding: 0 var(--space-2) !important; }
.krater-wait { text-align: center; padding: var(--space-3); }
.krater-players { display: grid; gap: var(--space-2); }
.krater-player { display: grid; grid-template-columns: 1rem 1fr 5rem 2rem; gap: var(--space-2); align-items: center; font-size: .95rem; }
.krater-player.krater-dead { color: var(--muted); text-decoration: line-through; }
.krater-swatch { width: .9rem; height: .9rem; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--border); }
.krater-hp { height: .55rem; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.krater-hp > span { display: block; height: 100%; background: var(--success); transition: width .3s; }
.krater-hp > span.mid { background: var(--warning); }
.krater-hp > span.low { background: var(--danger); }
.krater-right { text-align: right; font-variant-numeric: tabular-nums; }
.krater-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.krater-card { display: grid; grid-template-columns: 2rem 1fr; grid-template-rows: auto auto; column-gap: var(--space-2); align-items: center; text-align: left; padding: var(--space-2) var(--space-3); min-height: 64px; border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; cursor: pointer; touch-action: manipulation; }
.krater-card b { grid-row: span 2; font-size: 1.5rem; font-weight: 400; text-align: center; }
.krater-card strong { font-size: .92rem; display: flex; justify-content: space-between; gap: var(--space-1); }
.krater-card small { color: var(--muted); font-size: .75rem; line-height: 1.2; }
.krater-card.krater-sel { border-color: var(--accent); background: var(--surface-2); }
.krater-card:disabled { opacity: .45; cursor: default; }
.krater-opts { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: var(--space-2); }
.krater-opt { display: grid; justify-items: center; align-content: center; gap: 2px; min-height: 64px; padding: var(--space-2); border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; touch-action: manipulation; text-align: center; line-height: 1.15; }
.krater-opt b { font-size: 1.4rem; font-weight: 400; }
.krater-opt small { color: var(--muted); font-size: .68rem; font-weight: 600; }
.krater-opt.krater-sel { border-color: var(--accent); background: var(--surface-2); }
.krater-opt:disabled { opacity: .55; cursor: default; }
.krater-seg { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.krater-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.krater-chips .krater-opt { min-height: var(--tap); min-width: var(--tap); grid-auto-flow: column; gap: var(--space-1); padding: 0 var(--space-3); }
.krater-chips .krater-opt b { font-size: 1.1rem; }
.krater-line { display: grid; grid-template-columns: 1rem 1fr auto auto; gap: var(--space-2); align-items: center; min-height: var(--tap); }
.krater-line .btn { min-height: 40px; padding: 0 var(--space-3); }
.krater-line .krater-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.krater-swatches { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.krater-sw { width: var(--tap); height: var(--tap); border-radius: 50%; border: 3px solid var(--surface); box-shadow: 0 0 0 2px var(--border); cursor: pointer; font: inherit; color: var(--on-accent); font-weight: 900; }
.krater-sw.krater-sel { box-shadow: 0 0 0 3px var(--text); }
.krater-sw:disabled { opacity: .25; cursor: default; }
.krater-preview { display: block; width: 150px; height: 96px; margin: 0 auto; }
.krater-awards { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.krater-awards li { display: grid; grid-template-columns: 2rem 1fr; align-items: center; gap: var(--space-2); }
.krater-awards li > b { font-size: 1.5rem; font-weight: 400; text-align: center; }
.krater-stats { width: 100%; border-collapse: collapse; font-size: .85rem; font-variant-numeric: tabular-nums; }
.krater-stats th, .krater-stats td { padding: var(--space-1); text-align: right; }
.krater-stats th:first-child, .krater-stats td:first-child { text-align: left; }
.krater-stats th { color: var(--muted); font-weight: 600; font-size: .75rem; }
.krater:fullscreen { background: var(--bg); padding: max(var(--space-2), env(safe-area-inset-top)) max(var(--space-2), env(safe-area-inset-right)) max(var(--space-2), env(safe-area-inset-bottom)) max(var(--space-2), env(safe-area-inset-left)); grid-template-rows: 1fr auto; overflow: auto; }
.krater:fullscreen .krater-stage { height: auto; min-height: 200px; }
.krater:fullscreen .krater-extra { display: none; }
@media (orientation: landscape) {
  .krater:fullscreen { grid-template-columns: 1fr minmax(270px, 36%); grid-template-rows: 1fr; }
  .krater:fullscreen .krater-side { overflow: auto; align-self: end; }
}
@media (orientation: landscape) and (max-height: 560px) {
  .krater-stage { height: calc(100dvh - 84px); min-height: 220px; }
}
@keyframes krater-pulse { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .krater-time.krater-low { animation: none; } }
`;

const HINT_KEY = "krater-aimhint";
const AIM_KEY = "krater-aim";

type TargetMode = null | "teleport" | "jetpack";

export default defineClient<View, Move>((root, api) => {
  injectStyle("krater", CSS);
  const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "gray";
  let colors = COLOR_VARS.map(cssVar);
  const sfx = new Sfx();

  // ---------------------------------------------------------------- Zustand

  let view: View | null = null;
  let you = "";
  let phase: "lobby" | "playing" | "finished" = "playing";
  let clockOffset = 0;
  let lastShotId = -1;
  let fxSeen = -1;
  let fxQueue: Fx[] = [];
  let turnKey = "";
  let weapon: WeaponId = "erbse";
  let angle = 45;
  let power = 60;
  let target: TargetMode = null;
  let msgKey = "";
  let msgTimer: number | undefined;
  let lastDriveSound = 0;
  let hintDone = (() => {
    try {
      return localStorage.getItem(HINT_KEY) === "1";
    } catch {
      return false;
    }
  })();
  /** Winkel/Kraft je Waffe merken (für den nächsten Zug) */
  const aimMemory: Partial<Record<WeaponId, [number, number]>> = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(AIM_KEY) ?? "{}");
    } catch {
      return {};
    }
  })();
  const rememberAim = () => {
    aimMemory[weapon] = [angle, power];
    try {
      sessionStorage.setItem(AIM_KEY, JSON.stringify(aimMemory));
    } catch {
      /* egal */
    }
  };

  const serverNow = () => Date.now() + clockOffset;
  const tankOf = (id: string): Tank | undefined => view?.tanks.find((t) => t.id === id);
  const nameOf = (id: string) => tankOf(id)?.name ?? view?.lineup.find((p) => p.id === id)?.name ?? "?";
  const colorOf = (id: string) => {
    const t = tankOf(id);
    if (t && t.team >= 0) return colors[TEAM_COLOR[t.team as 0 | 1]];
    return colors[(t?.style ?? view?.prep.style[id])?.color ?? 0] ?? colors[0];
  };
  const myTank = (): Tank | undefined => tankOf(you);
  const isMyTurn = () =>
    !!view && view.phase === "play" && phase === "playing" && view.tanks[view.turn]?.id === you && !!myTank()?.alive;
  const canAct = () => isMyTurn() && !bf.anim && serverNow() >= view!.busyUntil - 300;
  const isHost = () => !!view && view.hostId === you;

  // ---------------------------------------------------------------- Spielfeld

  const canvas = h("canvas", { class: "krater-canvas", "aria-label": "Spielfeld" });
  let lastFlame = 0;
  const bf = new Battlefield(canvas, {
    nameOf,
    colorOf,
    styleOf: (id) => tankOf(id)?.style ?? null,
    onEvent(ev, hits) {
      if (ev.type === "boom") {
        if (ev.dirt) sfx.thud();
        else if (ev.r >= 100) sfx.nuke();
        else sfx.boom(ev.r);
      } else if (ev.type === "bounce") sfx.bounce();
      else if (ev.type === "fire" && performance.now() - lastFlame > 120) {
        lastFlame = performance.now();
        sfx.flame();
      }
      for (const hit of hits) {
        if (hit.killed) sfx.wreck(0.05);
        else if (hit.dmg > 0) sfx.clank(0.05);
        if (hit.id === you) navigator.vibrate?.(hit.killed ? 300 : 90);
      }
      refreshPlayers();
    },
    onShotEnd() {
      flushFx();
      refreshAll();
    },
  });

  // ---------------------------------------------------------------- DOM: Bühne

  const whoPill = h("span", { class: "krater-pill krater-who" });
  const timePill = h("span", { class: "krater-pill krater-time" });
  const windBar = h("span", { class: "krater-wind-bar" }, [1, 2, 3, 4, 5].map(() => h("i")));
  const windText = h("span");
  const windPill = h("span", { class: "krater-pill", title: "Wind" }, windText, windBar);
  const soundBtn = h(
    "button",
    { class: "btn btn-ghost btn-small", type: "button", "aria-label": "Ton an/aus" },
    sfx.enabled ? "🔊 Ton an" : "🔇 Ton aus",
  );
  soundBtn.addEventListener("click", () => (soundBtn.textContent = sfx.toggle() ? "🔊 Ton an" : "🔇 Ton aus"));
  const container = h("div", { class: "krater" });
  const fsBtn = h("button", { class: "btn btn-ghost btn-small", type: "button" }, "⛶ Vollbild");
  fsBtn.hidden = !document.fullscreenEnabled;
  fsBtn.addEventListener("click", () => {
    sfx.unlock();
    if (document.fullscreenElement) void document.exitFullscreen();
    else void container.requestFullscreen?.().catch(() => api.toast("Vollbild geht hier leider nicht"));
  });
  const styleBtn = h("button", { class: "btn btn-ghost btn-small", type: "button", onclick: () => openStyle() }, "🎨 Aussehen");
  const hud = h("div", { class: "krater-hud" }, whoPill, timePill, windPill);

  const msg = h("div", { class: "krater-msg", role: "status" });
  const hintText = h("span");
  const hintCancel = h("button", { class: "btn btn-small", type: "button", onclick: () => setTarget(null) }, "Abbrechen");
  const hint = h("div", { class: "krater-hint", hidden: true }, hintText, hintCancel);

  const zoomBtn = (label: string, aria: string, fn: () => void) =>
    h("button", { class: "krater-pill", type: "button", "aria-label": aria, onclick: fn }, label);
  const zoom = h(
    "div",
    { class: "krater-zoom" },
    zoomBtn("+", "Hineinzoomen", () => bf.zoomAt(1.4, bf.cw / 2, bf.ch / 2)),
    zoomBtn("−", "Herauszoomen", () => bf.zoomAt(1 / 1.4, bf.cw / 2, bf.ch / 2)),
    zoomBtn("⤢", "Ganze Karte", () => bf.fitAll()),
  );
  const stage = h("div", { class: "krater-stage" }, canvas, hud, msg, hint, zoom);

  // ---------------------------------------------------------------- DOM: Steuerung

  /** Knopf, der beim Gedrückthalten wiederholt */
  function holdButton(label: string, aria: string, fn: () => void, every = 70): HTMLButtonElement {
    let timer: number | undefined;
    const stop = () => {
      clearTimeout(timer);
      clearInterval(timer);
      timer = undefined;
    };
    const btn = h("button", { class: "btn", type: "button", "aria-label": aria }, label);
    btn.addEventListener("pointerdown", (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      sfx.unlock();
      stop();
      fn();
      timer = window.setTimeout(() => (timer = window.setInterval(() => (btn.disabled ? stop() : fn()), every)), 320);
    });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, stop);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    return btn;
  }

  /** Fahrknopf: solange gedrückt, fährt der Panzer (flüssig, lokal vorweg) */
  function driveButton(label: string, aria: string, dir: -1 | 1): HTMLButtonElement {
    const btn = h("button", { class: "btn", type: "button", "aria-label": aria }, label);
    btn.addEventListener("pointerdown", (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      sfx.unlock();
      startDrive(dir);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(ev, () => stopDrive());
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    return btn;
  }

  const angleVal = h("div");
  const powerVal = h("div");
  const angleBox = h(
    "div",
    { class: "krater-num" },
    holdButton("−", "Winkel kleiner", () => setAim(angle - 1, power)),
    angleVal,
    holdButton("+", "Winkel größer", () => setAim(angle + 1, power)),
  );
  const powerBox = h(
    "div",
    { class: "krater-num" },
    holdButton("−", "Weniger Kraft", () => setAim(angle, power - 1)),
    powerVal,
    holdButton("+", "Mehr Kraft", () => setAim(angle, power + 1)),
  );

  const weaponBtn = h("button", { class: "btn krater-choose", type: "button", onclick: () => openWeapons() });
  const itemBtn = h("button", { class: "btn krater-choose", type: "button", onclick: () => openItems() });

  const fuelFill = h("span");
  const fuelText = h("em");
  const driveL = driveButton("◀", "Nach links fahren", -1);
  const driveR = driveButton("▶", "Nach rechts fahren", 1);
  const fireBtn = h(
    "button",
    {
      class: "btn btn-primary btn-lg krater-fire",
      type: "button",
      onclick: () => {
        if (!canAct()) return;
        stopDrive();
        setTarget(null);
        rememberAim();
        api.sendMove({ type: "fire", weapon, angle, power });
      },
    },
    "🔥 Feuer!",
  );

  const panel = h(
    "section",
    { class: "card krater-panel" },
    h("div", { class: "krater-aim" }, angleBox, powerBox),
    h("div", { class: "krater-row2" }, weaponBtn, itemBtn),
    h(
      "div",
      { class: "krater-row3" },
      driveL,
      h("div", { class: "krater-fuel", "aria-label": "Treibstoff" }, fuelFill, fuelText),
      driveR,
      fireBtn,
    ),
  );
  const waitCard = h("section", { class: "card krater-wait" });
  const playersCard = h("section", { class: "card krater-players krater-extra" });
  const statsCard = h("section", { class: "card stack", hidden: true });
  const surrenderBtn = h(
    "button",
    {
      class: "btn btn-ghost btn-small",
      type: "button",
      onclick: () => confirm("Wirklich aufgeben? Dein Panzer scheidet aus.") && api.sendMove({ type: "surrender" }),
    },
    "🏳️ Aufgeben",
  );
  const side = h("div", { class: "krater-side stack" }, panel, waitCard);
  const footer = h("div", { class: "btn-row krater-extra" }, styleBtn, soundBtn, fsBtn, surrenderBtn);
  const game = h("div", { class: "krater-game", style: "display: contents" }, stage, side, statsCard, playersCard, footer);
  const prepRoot = h("div", { class: "stack", hidden: true });
  container.append(prepRoot, game);
  root.append(container);
  container.addEventListener("pointerdown", () => sfx.unlock(), { capture: true });

  // Tag/Nacht gewechselt → Farben neu lesen
  const onTheme = () => {
    bf.pal = readPalette();
    colors = COLOR_VARS.map(cssVar);
    if (view?.phase === "prep") renderPrep();
  };
  window.addEventListener("themechange", onTheme);
  const ro = new ResizeObserver(() => bf.resize(canvas.clientWidth, canvas.clientHeight));
  ro.observe(stage);

  // ---------------------------------------------------------------- Aktionen

  function setAim(a: number, p: number) {
    angle = clamp(Math.round(a), 0, 180);
    power = clamp(Math.round(p), 1, 100);
    angleVal.replaceChildren(h("b", null, `${angle}°`), h("small", null, "Winkel"));
    powerVal.replaceChildren(h("b", null, String(power)), h("small", null, "Kraft"));
    bf.aim.angle = angle;
    bf.aim.power = power;
  }

  function setWeapon(w: WeaponId) {
    if (w !== weapon) rememberAim();
    weapon = w;
    bf.aim.weapon = w;
    const mem = aimMemory[w];
    if (mem) setAim(mem[0], mem[1]);
    refreshControls();
  }

  function setTarget(mode: TargetMode) {
    target = mode;
    canvas.style.cursor = mode ? "crosshair" : "";
    const me = myTank();
    bf.range = mode === "jetpack" && me ? [me.x - JETPACK_RANGE, me.x + JETPACK_RANGE] : null;
    refreshHint();
    refreshControls();
  }

  function refreshHint() {
    if (target) {
      hintText.textContent =
        target === "teleport" ? "✨ Tippe auf die Karte, wo du hinwillst" : "🎒 Tippe auf ein Ziel im markierten Bereich";
      hintCancel.hidden = false;
      hint.hidden = false;
    } else if (canAct() && !hintDone) {
      hintText.textContent = "👆 Nach hinten ziehen = zielen · 2 Finger = Karte bewegen";
      hintCancel.hidden = true;
      hint.hidden = false;
    } else hint.hidden = true;
  }

  function openWeapons() {
    const me = myTank();
    if (!me) return;
    let close = () => {};
    const cards = WEAPONS.map((w) => {
      const n = me.ammo[w.id];
      return h(
        "button",
        {
          class: `krater-card${w.id === weapon ? " krater-sel" : ""}`,
          type: "button",
          disabled: n === 0,
          onclick: () => {
            setWeapon(w.id);
            close();
          },
        },
        h("b", null, w.icon),
        h("strong", null, h("span", null, w.name), h("span", { class: "muted" }, n < 0 ? "∞" : `×${n}`)),
        h("small", null, n === 0 ? "📦 Gibt’s in Kisten" : w.desc),
      );
    });
    close = sheet(h("h2", { class: "h2" }, "Waffe wählen"), h("div", { class: "krater-grid" }, cards));
  }

  function openItems() {
    const me = myTank();
    if (!me) return;
    let close = () => {};
    const cards = ITEMS.map((it) => {
      const n = me.items[it.id];
      const why =
        n <= 0 ? "📦 Gibt’s in Kisten"
        : me.itemUsed ? "Nur ein Item pro Zug"
        : it.id === "heilung" && me.hp >= MAX_HP ? "Du bist schon fit"
        : it.id === "schild" && me.shield > 0 ? "Schild hält noch"
        : "";
      return h(
        "button",
        {
          class: "krater-card",
          type: "button",
          disabled: !!why || !canAct(),
          onclick: () => {
            close();
            useItem(it.id);
          },
        },
        h("b", null, it.icon),
        h("strong", null, h("span", null, it.name), h("span", { class: "muted" }, `×${n}`)),
        h("small", null, why || it.desc),
      );
    });
    close = sheet(
      h("h2", { class: "h2" }, "Items"),
      h("p", { class: "muted small" }, "Ein Item pro Zug – danach darfst du noch schießen."),
      h("div", { class: "krater-grid" }, cards),
    );
  }

  /** Auswahl-Fenster (unten). Im Vollbild muss es IM Vollbild-Element hängen, sonst ist es unsichtbar. */
  function sheet(...children: HTMLElement[]): () => void {
    const close = modal(h("div", { class: "card stack" }, ...children));
    const backdrop = document.querySelectorAll(".modal-backdrop");
    const el = backdrop[backdrop.length - 1];
    if (el && document.fullscreenElement === container) container.append(el);
    return close;
  }

  function useItem(id: ItemId) {
    if (!canAct()) return;
    stopDrive();
    if (id === "teleport" || id === "jetpack") return setTarget(id);
    api.sendMove({ type: "item", item: id });
  }

  // ---------------------------------------------------------------- Fahren (lokal vorweg, flüssig)

  let drive: { dir: -1 | 1; x: number; last: number; sentAt: number; sentX: number; raf: number } | null = null;
  let pendingX: number | null = null;
  let pendingUntil = 0;

  /** Treibstoff, der nach der lokalen Fahrt noch übrig ist */
  const fuelLeft = (me: Tank) =>
    drive || bf.localDrive ? Math.max(0, me.fuel - pathLen(view!.terrain, me.x, bf.localDrive?.x ?? me.x)) : me.fuel;

  function sendDrive(x: number) {
    api.sendMove({ type: "drive", x });
    pendingX = x;
    pendingUntil = performance.now() + 2500;
    if (drive) {
      drive.sentX = x;
      drive.sentAt = performance.now();
    }
  }

  function startDrive(dir: -1 | 1) {
    const me = myTank();
    if (!me || !canAct() || target) return;
    stopDrive();
    const x = bf.localDrive?.x ?? me.x;
    drive = { dir, x, last: performance.now(), sentAt: 0, sentX: pendingX ?? me.x, raf: 0 };
    drive.raf = requestAnimationFrame(driveFrame);
  }

  function driveFrame(now: number) {
    if (!drive || !view) return;
    const me = myTank();
    if (!me || !canAct()) return stopDrive(false);
    const dt = Math.min(0.05, (now - drive.last) / 1000);
    drive.last = now;
    const budget = Math.max(0, me.fuel - pathLen(view.terrain, me.x, drive.x) - 0.3);
    const before = drive.x;
    if (budget > 0) drive.x = driveAlong(view.terrain, drive.x, drive.dir, Math.min(budget, DRIVE_SPEED * dt)).x;
    drive.x = clamp(drive.x, MIN_X, MAX_X);
    bf.localDrive = { id: you, x: drive.x };
    if (now - drive.sentAt > 120 && Math.abs(drive.x - drive.sentX) >= 0.3) sendDrive(drive.x);
    if (drive.x !== before && now - lastDriveSound > 170) {
      lastDriveSound = now;
      sfx.drive();
    }
    refreshFuel(me);
    drive.raf = requestAnimationFrame(driveFrame);
  }

  function stopDrive(sendFinal = true) {
    if (!drive) return;
    cancelAnimationFrame(drive.raf);
    const d = drive;
    drive = null;
    if (sendFinal && canAct() && Math.abs(d.x - d.sentX) >= 0.1) sendDrive(d.x);
    if (pendingX === null) bf.localDrive = null;
  }

  /** Server hat die lokale Fahrt eingeholt? Dann wieder seine Position zeigen. */
  function reconcileDrive() {
    const me = myTank();
    if (drive) return;
    if (!me || !isMyTurn() || pendingX === null || Math.abs(me.x - pendingX) < 0.15 || performance.now() > pendingUntil) {
      pendingX = null;
      bf.localDrive = null;
    }
  }

  const keys = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (!view || view.phase !== "play" || (e.target as HTMLElement)?.closest?.("input, textarea")) return;
    if (e.type === "keydown") {
      if (e.repeat) return;
      if (!canAct()) return;
      e.preventDefault();
      startDrive(e.key === "ArrowLeft" ? -1 : 1);
    } else stopDrive();
  };
  window.addEventListener("keydown", keys);
  window.addEventListener("keyup", keys);

  // ---------------------------------------------------------------- Eingabe auf dem Spielfeld

  const pointers = new Map<number, { x: number; y: number }>();
  type Gesture =
    | { kind: "pan"; sx: number; sy: number; cx: number; cy: number; moved: boolean }
    | { kind: "aim"; x0: number; y0: number; moved: boolean }
    | { kind: "pinch"; dist0: number; zoom0: number; wx: number; wy: number };
  let gesture: Gesture | null = null;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const startPan = (p: { x: number; y: number }) => {
    gesture = { kind: "pan", sx: p.x, sy: p.y, cx: bf.cam.cx, cy: bf.cam.cy, moved: false };
  };
  const startPinch = () => {
    const [a, b] = [...pointers.values()];
    const [wx, wy] = bf.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
    gesture = { kind: "pinch", dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom0: bf.cam.zoom, wx, wy };
    bf.drag = null;
  };

  canvas.addEventListener("pointerdown", (e) => {
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) return startPinch();
    if (pointers.size > 2) return;
    const leftButton = e.pointerType !== "mouse" || e.button === 0;
    if (canAct() && !target && leftButton) {
      gesture = { kind: "aim", x0: p.x, y0: p.y, moved: false };
      return;
    }
    startPan(p);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (!gesture) return;
    if (gesture.kind === "pinch" && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const zoom = clamp((gesture.zoom0 * Math.hypot(a.x - b.x, a.y - b.y)) / gesture.dist0, 1, 5);
      const s = bf.scale(zoom);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      bf.setManual(zoom, gesture.wx - (mx - bf.cw / 2) / s, gesture.wy - (bf.ch / 2 - my) / s);
    } else if (gesture.kind === "aim") {
      const dx = gesture.x0 - p.x; // Schleuder: nach hinten ziehen
      const dy = p.y - gesture.y0; // Bildschirm-y zeigt nach unten
      const len = Math.hypot(dx, dy);
      if (!gesture.moved && len < 10) return;
      gesture.moved = true;
      let a = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (a < 0) a = dx >= 0 ? 0 : 180;
      setAim(a, (len / (Math.min(bf.cw, bf.ch) * 0.45)) * 100);
      bf.drag = { x0: gesture.x0, y0: gesture.y0, x1: p.x, y1: p.y };
    } else if (gesture.kind === "pan") {
      const dx = p.x - gesture.sx;
      const dy = p.y - gesture.sy;
      if (!gesture.moved && Math.hypot(dx, dy) > 6) gesture.moved = true;
      if (gesture.moved) {
        const s = bf.scale();
        bf.setManual(bf.cam.zoom, gesture.cx - dx / s, gesture.cy + dy / s);
      }
    }
  });

  const endPointer = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.delete(e.pointerId);
    if (gesture?.kind === "aim" && gesture.moved && !hintDone) {
      hintDone = true;
      try {
        localStorage.setItem(HINT_KEY, "1");
      } catch {
        /* egal */
      }
      refreshHint();
    }
    if (gesture?.kind === "pan" && !gesture.moved && e.type === "pointerup" && target && canAct()) {
      const [wx] = bf.toWorld(p.x, p.y);
      const x = Math.round(clamp(wx, MIN_X, MAX_X));
      const me = myTank();
      if (target === "jetpack" && me && Math.abs(x - me.x) > JETPACK_RANGE) {
        api.toast("Zu weit – das Jetpack schafft nur den markierten Bereich");
      } else {
        api.sendMove({ type: "item", item: target, x });
        setTarget(null);
      }
    }
    bf.drag = null;
    if (pointers.size === 1) startPan([...pointers.values()][0]);
    else if (pointers.size === 0) gesture = null;
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const p = local(e);
      bf.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    },
    { passive: false },
  );

  // ---------------------------------------------------------------- Aussehen

  /** Kleines Vorschaubild eines Panzers */
  function tankPreview(style: Style, color: string): HTMLCanvasElement {
    const c = h("canvas", { class: "krater-preview", width: 300, height: 192 });
    const g = c.getContext("2d");
    if (g) {
      const pal = readPalette();
      g.scale(2, 2);
      g.translate(75, 78);
      g.scale(2.6, 2.6);
      // Rohr
      g.strokeStyle = pal.text;
      g.lineCap = "round";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(0, -12);
      g.lineTo(12, -22);
      g.stroke();
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke();
      paintTank(g, pal, color, style, true, 0.6);
    }
    return c;
  }

  /** Auswahl für Farbe, Hut, Fähnchen */
  function stylePicker(style: Style, taken: Set<number>, teamMode: boolean): HTMLElement {
    const send = (m: Partial<Style>) => api.sendMove({ type: "style", ...m });
    const opt = (sel: boolean, icon: string, name: string, onclick: () => void) =>
      h("button", { class: `krater-opt${sel ? " krater-sel" : ""}`, type: "button", onclick }, h("b", null, icon), name);
    const t = myTank();
    const previewColor = t && t.team >= 0 ? colors[TEAM_COLOR[t.team as 0 | 1]] : colors[style.color];
    return h(
      "div",
      { class: "stack" },
      tankPreview(style, previewColor),
      h("span", { class: "label" }, "Farbe"),
      teamMode ? h("p", { class: "muted small" }, "Im Team-Modus fährst du in Teamfarbe.") : null,
      h(
        "div",
        { class: "krater-swatches" },
        Array.from({ length: COLOR_COUNT }, (_, i) =>
          h(
            "button",
            {
              class: `krater-sw${i === style.color ? " krater-sel" : ""}`,
              type: "button",
              style: `background:${colors[i]}`,
              disabled: taken.has(i),
              "aria-label": `Farbe ${i + 1}${taken.has(i) ? " (vergeben)" : ""}`,
              onclick: () => send({ color: i }),
            },
            i === style.color ? "✓" : "",
          ),
        ),
      ),
      h("span", { class: "label" }, "Hut"),
      h("div", { class: "krater-chips" }, HATS.map((x) => opt(style.hat === x.id, x.icon, x.name, () => send({ hat: x.id })))),
      h("span", { class: "label" }, "Fähnchen"),
      h("div", { class: "krater-chips" }, FLAGS.map((x) => opt(style.flag === x.id, x.icon, x.name, () => send({ flag: x.id })))),
    );
  }

  let styleSheetClose: (() => void) | null = null;
  let styleSheetBody: HTMLElement | null = null;
  function openStyle() {
    const me = myTank();
    if (!me) return;
    styleSheetBody = h("div");
    renderStyleSheet();
    const close = sheet(h("h2", { class: "h2" }, "🎨 Dein Panzer"), styleSheetBody);
    styleSheetClose = () => {
      close();
      styleSheetClose = null;
      styleSheetBody = null;
    };
    // Schließen per Hintergrund: Verweise aufräumen
    const backdrop = document.querySelectorAll(".modal-backdrop");
    backdrop[backdrop.length - 1]?.addEventListener("click", () => {
      styleSheetBody = null;
      styleSheetClose = null;
    });
  }
  function renderStyleSheet() {
    const me = myTank();
    if (!styleSheetBody || !me || !view) return;
    const taken = new Set(view.tanks.filter((t) => t.id !== you).map((t) => t.style.color));
    styleSheetBody.replaceChildren(
      stylePicker(me.style, taken, me.team >= 0),
      h("button", { class: "btn btn-primary", type: "button", onclick: () => styleSheetClose?.() }, "Fertig"),
    );
  }

  // ---------------------------------------------------------------- Vorbereitung

  function renderPrep() {
    const v = view;
    if (!v) return;
    const prep = v.prep;
    const host = isHost();
    const hostName = v.lineup.find((p) => p.id === v.hostId)?.name ?? "der Host";
    const config = (m: Omit<Extract<Move, { type: "config" }>, "type">) => host && api.sendMove({ type: "config", ...m });
    const opt = (sel: boolean, icon: string, name: string, small: string | null, onclick: () => void) =>
      h(
        "button",
        { class: `krater-opt${sel ? " krater-sel" : ""}`, type: "button", disabled: !host, onclick },
        h("b", null, icon),
        name,
        small ? h("small", null, small) : null,
      );

    // Einstellungen
    const settings = h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, host ? "⚙️ Einstellungen" : `⚙️ Einstellungen (wählt ${hostName})`),
      h("span", { class: "label" }, "Modus"),
      h(
        "div",
        { class: "krater-seg" },
        opt(!prep.teams, "⚔️", "Jeder gegen jeden", null, () => config({ teams: false })),
        opt(prep.teams, "🤝", "Teams", "Rot gegen Blau", () => config({ teams: true })),
      ),
      h(
        "div",
        { class: "krater-seg" },
        opt(prep.practice, "🎯", "Übungsmodus", prep.practice ? "an: alles unbegrenzt" : "aus", () => config({ practice: !prep.practice })),
        h(
          "p",
          { class: "muted small", style: "margin:0; align-self:center" },
          "Alle Waffen unbegrenzt. Zielscheiben 🎯 schießen nicht zurück.",
        ),
      ),
      h("span", { class: "label" }, "Karte"),
      h(
        "div",
        { class: "krater-opts" },
        opt(prep.map === "zufall", "🎲", "Zufall", prep.teams ? "gern Team-Karten" : null, () => config({ map: "zufall" })),
        MAPS.map((m) => opt(prep.map === m.id, m.icon, m.name, m.team ? "👥 Team" : null, () => config({ map: m.id }))),
      ),
      prep.map !== "zufall" ? h("p", { class: "muted small", style: "margin:0" }, MAP_BY_ID[prep.map].desc) : null,
      h("span", { class: "label" }, "Zeit pro Zug"),
      h(
        "div",
        { class: "krater-chips" },
        TURN_SECS.map((s) => opt(prep.turnSec === s, "⏱", `${s} s`, null, () => config({ turnSec: s }))),
      ),
      h("p", { class: "muted small", style: "margin:0" }, "🍃 Wind kommt und geht von selbst."),
    );

    // Aufstellung
    const total = v.lineup.length + prep.bots.length;
    const teamBtn = (team: 0 | 1, can: boolean, onclick: () => void) =>
      h(
        "button",
        { class: "btn btn-small", type: "button", disabled: !can, onclick },
        team === 0 ? "🔴 Rot" : "🔵 Blau",
      );
    const lineup = h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, `Panzer (${total}/${MAX_TANKS})`),
      ...v.lineup.map((p) => {
        const st = prep.style[p.id];
        const team = prep.teamOf[p.id] ?? 0;
        const col = prep.teams ? colors[TEAM_COLOR[team]] : colors[st?.color ?? 0];
        return h(
          "div",
          { class: "krater-line" },
          h("span", { class: "krater-swatch", style: `background:${col}` }),
          h("span", { class: "krater-name" }, p.id === you ? `${p.name} (du)` : p.name, p.id === v.hostId ? " 👑" : ""),
          prep.teams
            ? teamBtn(team, p.id === you || host, () =>
                api.sendMove({ type: "team", team: team === 0 ? 1 : 0, player: p.id === you ? undefined : p.id }),
              )
            : h("span"),
          h("span"),
        );
      }),
      ...prep.bots.map((b, i) => {
        const lvl = BOT_LEVELS.find((l) => l.id === b.level) ?? BOT_LEVELS[1];
        const next = BOT_LEVELS[(BOT_LEVELS.indexOf(lvl) + 1) % BOT_LEVELS.length];
        const col = prep.teams ? colors[TEAM_COLOR[b.team]] : colors[b.style.color];
        return h(
          "div",
          { class: "krater-line" },
          h("span", { class: "krater-swatch", style: `background:${col}` }),
          h(
            "span",
            { class: "krater-name" },
            `🤖 ${b.name} `,
            h(
              "button",
              {
                class: "btn btn-small",
                type: "button",
                disabled: !host,
                title: lvl.desc,
                onclick: () => api.sendMove({ type: "botLevel", index: i, level: next.id }),
              },
              `${lvl.icon} ${lvl.name}`,
            ),
          ),
          prep.teams ? teamBtn(b.team, host, () => api.sendMove({ type: "botTeam", index: i })) : h("span"),
          host
            ? h(
                "button",
                { class: "btn btn-ghost btn-small", type: "button", "aria-label": `${b.name} entfernen`, onclick: () => api.sendMove({ type: "removeBot", index: i }) },
                "✕",
              )
            : h("span"),
        );
      }),
      host && total < MAX_TANKS
        ? h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "addBot" }) }, "🤖 Computer-Gegner dazu")
        : null,
      host && prep.bots.length ? h("p", { class: "muted small", style: "margin:0" }, "Tippe auf die Stufe, um sie zu ändern.") : null,
    );

    // Eigenes Aussehen
    const myStyle = prep.style[you];
    const taken = new Set<number>([
      ...v.lineup.filter((p) => p.id !== you).map((p) => prep.style[p.id]?.color ?? -1),
      ...prep.bots.map((b) => b.style.color),
    ]);
    const look = myStyle
      ? h("section", { class: "card stack" }, h("h2", { class: "h2" }, "🎨 Dein Panzer"), stylePicker(myStyle, taken, prep.teams))
      : null;

    const start = host
      ? h(
          "button",
          { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "start" }) },
          "🚀 Los geht’s!",
        )
      : h("p", { class: "card center muted" }, `⏳ Warte, bis ${hostName} startet …`);

    prepRoot.replaceChildren(settings, lineup, ...(look ? [look] : []), start);
    // Vorschau in der Teamfarbe
    if (look && prep.teams) {
      const c = look.querySelector("canvas");
      if (c) c.replaceWith(tankPreview(myStyle!, colors[TEAM_COLOR[prep.teamOf[you] ?? 0]]));
    }
  }

  // ---------------------------------------------------------------- Anzeige

  function refreshFuel(me: Tank) {
    const left = fuelLeft(me);
    fuelFill.style.width = `${clamp((left / FUEL_PER_TURN) * 100, 0, 100)}%`;
    fuelText.textContent = left > 0.5 ? "⛽ fahren" : "⛽ leer";
  }

  function refreshControls() {
    const me = myTank();
    const mine = isMyTurn();
    panel.hidden = !mine || !me;
    waitCard.hidden = mine || phase !== "playing";
    bf.aim.show = canAct() && !target;
    if (!me) return;
    const act = canAct();
    if (me.ammo[weapon] === 0) setWeaponQuiet("erbse");
    bf.aim.weapon = weapon;
    const w = WEAPON_BY_ID[weapon];
    const n = me.ammo[weapon];
    weaponBtn.replaceChildren(
      h("b", null, w.icon),
      h("span", null, w.name),
      h("span", { class: "krater-ammo" }, n < 0 ? "∞" : `×${n}`, " ▾"),
    );
    const itemsLeft = ITEMS.reduce((sum, it) => sum + me.items[it.id], 0);
    itemBtn.replaceChildren(
      h("b", null, me.double ? "✌️" : "🎒"),
      h("span", { class: "krater-ammo" }, me.itemUsed ? "✓" : `×${itemsLeft}`),
    );
    itemBtn.setAttribute("aria-label", "Items");
    weaponBtn.disabled = itemBtn.disabled = !act;
    for (const b of [...angleBox.querySelectorAll("button"), ...powerBox.querySelectorAll("button")]) b.disabled = !act;
    driveL.disabled = driveR.disabled = !act || me.fuel <= 0.5 || !!target;
    refreshFuel(me);
    fireBtn.disabled = !act;
    fireBtn.textContent = act ? (me.double ? "🔥 Feuer! ✌️" : "🔥 Feuer!") : "Warte …";
    refreshHint();
  }

  function setWeaponQuiet(w: WeaponId) {
    weapon = w;
    bf.aim.weapon = w;
  }

  function refreshStatus() {
    const v = view;
    if (!v || v.phase !== "play") return;
    const cur = v.tanks[v.turn];
    const shooting = bf.anim?.shot.by;
    whoPill.classList.toggle("krater-mine", isMyTurn() && !bf.anim);
    if (phase !== "playing") {
      whoPill.textContent = "🏁 Spiel vorbei";
      timePill.hidden = true;
    } else {
      whoPill.textContent = shooting
        ? `${shooting === you ? "Du schießt" : `${nameOf(shooting)} schießt`} …`
        : cur.id === you
          ? "🎯 Du bist dran!"
          : `${cur.bot ? "🤖 " : ""}${nameOf(cur.id)} ist dran`;
      const left = Math.max(0, Math.ceil((v.turnDeadline - serverNow()) / 1000));
      timePill.hidden = !!bf.anim || !!cur.bot;
      timePill.textContent = `⏱ ${left}`;
      timePill.classList.toggle("krater-low", left <= 10);
    }
    const w = v.wind;
    windText.textContent = w === 0 ? "🍃" : w < 0 ? "💨 ←" : "💨 →";
    const bars = Math.ceil((Math.abs(w) / 10) * 5);
    windBar.querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", i < bars));
    windPill.title = w === 0 ? "Windstill" : `Wind ${Math.abs(w)} nach ${w < 0 ? "links" : "rechts"}`;

    const me = myTank();
    waitCard.textContent =
      !me
        ? "👀 Du schaust zu."
        : !me.alive
          ? "💀 Dein Panzer ist Schrott – schau den anderen zu."
          : cur
            ? `⏳ Warte auf ${cur.bot ? "🤖 " : ""}${nameOf(cur.id)} …`
            : "";
    surrenderBtn.hidden = phase !== "playing" || !me?.alive;
    styleBtn.hidden = !me;

    // Kommentar nach dem Schuss kurz einblenden
    if (!bf.anim && v.message) {
      const key = `${v.message}|${v.shotCount}|${v.round}|${v.turn}`;
      if (key !== msgKey) {
        msgKey = key;
        msg.textContent = v.message;
        msg.classList.add("show");
        clearTimeout(msgTimer);
        msgTimer = window.setTimeout(() => msg.classList.remove("show"), 3800);
      }
    }
  }

  function refreshPlayers() {
    const v = view;
    if (!v || v.phase !== "play") return;
    const cur = bf.anim ? bf.anim.shot.by : v.tanks[v.turn]?.id;
    playersCard.replaceChildren(
      h(
        "div",
        { class: "row-between" },
        h("h2", { class: "h2" }, `Runde ${v.round}`),
        h("span", { class: "muted small" }, `${MAP_BY_ID[v.map]?.icon ?? ""} ${MAP_BY_ID[v.map]?.name ?? ""}`),
      ),
      ...v.tanks.map((t) => {
        const a = bf.anim?.tanks.get(t.id) ?? t;
        return h(
          "div",
          { class: `krater-player${a.alive ? "" : " krater-dead"}` },
          h("span", { class: "krater-swatch", style: `background:${colorOf(t.id)}` }),
          h(
            "span",
            null,
            phase === "playing" && t.id === cur ? "▶ " : "",
            t.bot ? "🤖 " : "",
            t.id === you ? `${t.name} (du)` : t.name,
            a.shield > 0 ? " 🛡️" : "",
            t.double ? " ✌️" : "",
          ),
          h(
            "div",
            { class: "krater-hp" },
            h("span", { class: a.hp > 50 ? "" : a.hp > 25 ? "mid" : "low", style: `width:${a.hp}%` }),
          ),
          h("span", { class: "krater-right small" }, String(a.hp)),
        );
      }),
    );
  }

  /** Auszeichnungen + Zahlen am Ende */
  function refreshStats() {
    const v = view;
    statsCard.hidden = !v || v.phase !== "play" || phase !== "finished";
    if (statsCard.hidden || !v) return;
    const best = (key: keyof Tank["stats"]) =>
      v.tanks.reduce<Tank | null>((b, t) => (t.stats[key] > 0 && (!b || t.stats[key] > b.stats[key]) ? t : b), null);
    const who = (t: Tank) => (t.id === you ? `${t.name} (du)` : `${t.bot ? "🤖 " : ""}${t.name}`);
    const award = (icon: string, title: string, t: Tank | null, detail: (t: Tank) => string) =>
      t ? h("li", null, h("b", null, icon), h("span", null, h("strong", null, title), h("br"), `${who(t)} – ${detail(t)}`)) : null;
    statsCard.replaceChildren(
      h("h2", { class: "h2" }, "🏅 Auszeichnungen"),
      h(
        "ul",
        { class: "krater-awards" },
        award("🎯", "Meister-Schütze", best("dmg"), (t) => `${t.stats.dmg} Schaden`),
        award("💀", "Abräumer", best("kills"), (t) => `${t.stats.kills} K.O.`),
        award("🤦", "Eigentor-König", best("self"), (t) => `${t.stats.self} Schaden an sich ${v.prep.teams ? "und am Team" : "selbst"}`),
        award("👷", "Bauarbeiter des Jahres", best("dug"), (t) => `${t.stats.dug} Schubkarren Erde bewegt`),
        award("📦", "Schatzsucher", best("crates"), (t) => `${t.stats.crates} Kiste${t.stats.crates === 1 ? "" : "n"}`),
      ),
      h(
        "table",
        { class: "krater-stats" },
        h("tr", null, h("th", null, "Panzer"), h("th", null, "Schüsse"), h("th", null, "Treffer"), h("th", null, "Schaden"), h("th", null, "Kisten")),
        ...v.tanks.map((t) =>
          h(
            "tr",
            null,
            h("td", null, who(t)),
            h("td", null, String(t.stats.shots)),
            h("td", null, String(t.stats.hits)),
            h("td", null, String(t.stats.dmg)),
            h("td", null, String(t.stats.crates)),
          ),
        ),
      ),
    );
  }

  function refreshAll() {
    const v = view;
    const inPrep = v?.phase === "prep";
    prepRoot.hidden = !inPrep;
    game.hidden = inPrep;
    game.style.display = inPrep ? "none" : "contents";
    if (inPrep) {
      renderPrep();
      return;
    }
    bf.current = phase === "playing" && v ? (v.tanks[v.turn]?.id ?? null) : null;
    refreshControls();
    refreshStatus();
    refreshPlayers();
    refreshStats();
    renderStyleSheet();
  }

  const ticker = window.setInterval(() => {
    if (!view || view.phase !== "play") return;
    refreshStatus();
    const act = canAct();
    if (act !== bf.aim.show && !target) refreshControls();
  }, 250);

  const onFs = () => {
    // Meldungen (Toast) hängen am <body> – im Vollbild wären sie unsichtbar
    let t = document.getElementById("toast");
    if (document.fullscreenElement === container) {
      if (!t) t = h("div", { id: "toast", class: "toast", role: "status", "aria-live": "polite" });
      container.append(t);
    } else if (t && t.parentElement === container) document.body.append(t);
    fsBtn.textContent = document.fullscreenElement ? "⛶ Vollbild aus" : "⛶ Vollbild";
    setTimeout(() => bf.resize(canvas.clientWidth, canvas.clientHeight), 50);
  };
  document.addEventListener("fullscreenchange", onFs);

  setAim(angle, power);

  // ---------------------------------------------------------------- Effekte vom Server

  /** Neue Effekte einreihen; Kisten/Funde erst nach der laufenden Schuss-Animation zeigen. */
  function takeFx(v: View) {
    if (fxSeen < 0) {
      fxSeen = v.fxSeq;
      return;
    }
    for (const f of v.fx) {
      if (f.seq <= fxSeen) continue;
      if (f.kind === "crate" || f.kind === "pickup") {
        fxQueue.push(f);
        if (f.kind === "crate") bf.hiddenCrates.add(f.crate);
      } else playFx(f);
    }
    fxSeen = Math.max(fxSeen, v.fxSeq);
    if (!bf.anim) flushFx();
  }

  function flushFx() {
    const q = fxQueue;
    fxQueue = [];
    for (const f of q) playFx(f);
  }

  function playFx(f: Fx) {
    switch (f.kind) {
      case "crate":
        bf.dropCrate(f.crate);
        break;
      case "pickup":
        bf.fxPickup(f.x, f.y, f.text);
        sfx.pickup();
        if (f.id === you) navigator.vibrate?.([30, 40, 30]);
        break;
      case "teleport":
        bf.fxTeleport(f.id, f.x0, f.y0);
        sfx.teleport();
        break;
      case "jetpack":
        bf.fxJetpack(f.id, f.x0, f.y0, f.x1, f.y1);
        sfx.jetpack();
        break;
      case "heal":
        bf.fxHeal(f.id);
        sfx.heal();
        break;
      case "shield":
        bf.fxShield(f.id);
        sfx.shield();
        break;
      case "double":
        bf.fxDouble(f.id);
        sfx.shield();
        break;
    }
  }

  // ---------------------------------------------------------------- Update vom Server

  return {
    update(state) {
      const prev = view;
      view = state.view;
      you = state.you;
      phase = state.phase;
      clockOffset = view.now - Date.now();

      if (view.phase === "prep") {
        bf.setView(view, you);
        fxSeen = view.fxSeq;
        lastShotId = 0;
        turnKey = "";
        refreshAll();
        return;
      }
      const started = prev?.phase === "prep";
      bf.setView(view, you);

      const shot = view.shot;
      if (shot && shot.id !== lastShotId) {
        // Neuer Schuss → animieren (nicht beim ersten Laden/Neuladen)
        if (prev && prev.phase === "play" && lastShotId !== -1) {
          bf.playShot(shot, prev);
          setTarget(null);
          stopDrive(false);
          if (shot.weapon === "laser") sfx.laser();
          else {
            sfx.fire();
            const longest = Math.max(...shot.tracks.map((tr) => tr.t0 + (tr.pts.length / 2) * 0.033));
            if (shot.weapon === "rakete") sfx.rocket(longest);
            else sfx.whistle(longest - 0.2);
          }
        }
        if (shot.by === you && shot.tracks[0]) bf.ghost = shot.tracks[0].pts;
        lastShotId = shot.id;
      } else {
        if (lastShotId === -1) lastShotId = 0;
        // Andere fahren: Brummen (ohne Schuss)
        if (prev && prev.phase === "play" && !bf.anim) {
          const moved = view.tanks.some((t) => t.id !== you && prev.tanks.find((o) => o.id === t.id)?.x !== t.x);
          if (moved && performance.now() - lastDriveSound > 170) {
            lastDriveSound = performance.now();
            sfx.drive();
          }
        }
      }
      if (started) fxSeen = 0;
      takeFx(view);
      reconcileDrive();

      const key = `${view.round}-${view.turn}`;
      if (key !== turnKey) {
        const firstUpdate = turnKey === "";
        turnKey = key;
        stopDrive(false);
        pendingX = null;
        bf.localDrive = null;
        const me = myTank();
        if (isMyTurn() && me) {
          if (me.ammo[weapon] === 0) setWeaponQuiet("erbse");
          const mem = aimMemory[weapon];
          if (mem) setAim(mem[0], mem[1]);
          else setAim(me.angle, me.power);
          if (!firstUpdate) {
            sfx.turn();
            navigator.vibrate?.(30);
          }
        }
        setTarget(null);
        const cur = view.tanks[view.turn];
        if (cur && !bf.anim) bf.focus(cur.x, cur.y);
      }
      refreshAll();
    },
    destroy() {
      stopDrive(false);
      window.removeEventListener("themechange", onTheme);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("keyup", keys);
      clearInterval(ticker);
      clearTimeout(msgTimer);
      ro.disconnect();
      bf.destroy();
      sfx.close();
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement === container) void document.exitFullscreen();
    },
  };
});
