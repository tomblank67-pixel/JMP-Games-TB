/**
 * KRATERKRAWALL – Client-UI (Steuerung, Layout, Ton). Das Spielfeld selbst
 * (Kamera, Landschaft, Effekte, Schuss-Animation) steckt in ./client-render.ts.
 *
 * Bedienung:
 * - Eigener Zug: mit EINEM Finger irgendwo auf der Karte ziehen = zielen wie mit einer
 *   Schleuder (nach hinten ziehen, Länge = Kraft). Zwei Finger schieben/zoomen.
 *   −/+ zum Feinjustieren, Waffen und Items als Auswahl-Fenster.
 * - Sonst: ein Finger schiebt die Karte, zwei Finger zoomen. Am PC: Mausrad zoomt,
 *   rechte Maustaste schiebt.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, modal } from "../../client/dom";
import type { Move, Tank, View } from "./server";
import { ITEMS, MAX_HP, TANK_W, WEAPONS, WEAPON_BY_ID, WORLD_W, clamp, type ItemId, type WeaponId } from "./logic";
import { Battlefield, readPalette } from "./client-render";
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
.krater-round { width: 44px; height: 44px; padding: 0; justify-content: center; border: none; cursor: pointer; font-size: 1.15rem; color: var(--text); }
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
.krater-row3 .btn { padding: 0; }
.krater-fuel { position: relative; height: var(--tap); border-radius: var(--radius); background: var(--surface-2); overflow: hidden; display: grid; place-items: center; font-size: .75rem; color: var(--muted); }
.krater-fuel > span { position: absolute; left: 0; top: 0; bottom: 0; background: var(--fun-3); opacity: .7; transition: width .15s; }
.krater-fuel > em { position: relative; font-style: normal; font-weight: 700; }
.krater-fire { font-size: 1.1rem; padding: 0 var(--space-2) !important; }
.krater-wait { text-align: center; padding: var(--space-3); }
.krater-players { display: grid; gap: var(--space-2); }
.krater-player { display: grid; grid-template-columns: 1rem 1fr 5rem 2rem; gap: var(--space-2); align-items: center; font-size: .95rem; }
.krater-player.krater-dead { color: var(--muted); text-decoration: line-through; }
.krater-swatch { width: .9rem; height: .9rem; border-radius: 50%; box-shadow: inset 0 0 0 1.5px rgb(0 0 0 / .2); }
.krater-hp { height: .55rem; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.krater-hp > span { display: block; height: 100%; background: var(--success); transition: width .3s; }
.krater-hp > span.mid { background: var(--warning); }
.krater-hp > span.low { background: var(--danger); }
.krater-right { text-align: right; font-variant-numeric: tabular-nums; }
.krater-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-2); }
.krater-card { display: grid; grid-template-columns: 2rem 1fr; grid-template-rows: auto auto; column-gap: var(--space-2); align-items: center; text-align: left; padding: var(--space-2) var(--space-3); min-height: 64px; border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; cursor: pointer; touch-action: manipulation; }
.krater-card b { grid-row: span 2; font-size: 1.5rem; font-weight: 400; text-align: center; }
.krater-card strong { font-size: .92rem; display: flex; justify-content: space-between; gap: var(--space-1); }
.krater-card small { color: var(--muted); font-size: .75rem; line-height: 1.2; }
.krater-card.krater-sel { border-color: var(--accent); background: var(--surface-2); }
.krater-card:disabled { opacity: .45; cursor: default; }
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

const PLAYER_VARS = ["--fun-1", "--fun-5", "--fun-3", "--fun-4", "--fun-6", "--fun-2"];
const HINT_KEY = "krater-aimhint";

export default defineClient<View, Move>((root, api) => {
  injectStyle("krater", CSS);
  const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "gray";
  const playerColors = PLAYER_VARS.map(cssVar);
  const sfx = new Sfx();

  // ---------------------------------------------------------------- Zustand

  let view: View | null = null;
  let you = "";
  let players: { id: string; name: string; seat: number }[] = [];
  let phase: "lobby" | "playing" | "finished" = "playing";
  let clockOffset = 0;
  let lastShotId = -1;
  let turnKey = "";
  let weapon: WeaponId = "erbse";
  let angle = 45;
  let power = 60;
  let teleportMode = false;
  let msgKey = "";
  let msgTimer: number | undefined;
  let hintDone = (() => {
    try {
      return localStorage.getItem(HINT_KEY) === "1";
    } catch {
      return false;
    }
  })();

  const serverNow = () => Date.now() + clockOffset;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const colorOf = (id: string) => playerColors[(players.find((p) => p.id === id)?.seat ?? 0) % playerColors.length];
  const myTank = (): Tank | undefined => view?.tanks.find((t) => t.id === you);
  const isMyTurn = () => !!view && phase === "playing" && view.tanks[view.turn]?.id === you && !!myTank()?.alive;
  const canAct = () => isMyTurn() && !bf.anim && serverNow() >= view!.busyUntil - 300;

  // ---------------------------------------------------------------- Spielfeld

  const canvas = h("canvas", { class: "krater-canvas", "aria-label": "Spielfeld" });
  const bf = new Battlefield(canvas, {
    nameOf,
    colorOf,
    onEvent(ev, hits) {
      if (ev.type === "boom") (ev.dirt ? sfx.thud() : sfx.boom(ev.r));
      for (const hit of hits) {
        if (hit.killed) sfx.wreck(0.05);
        else if (hit.dmg > 0) sfx.clank(0.05);
        if (hit.id === you) navigator.vibrate?.(hit.killed ? 300 : 90);
      }
      refreshPlayers();
    },
    onShotEnd() {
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
  const hud = h("div", { class: "krater-hud" }, whoPill, timePill, windPill);

  const msg = h("div", { class: "krater-msg", role: "status" });
  const hintText = h("span");
  const hintCancel = h(
    "button",
    { class: "btn btn-small", type: "button", onclick: () => setTeleport(false) },
    "Abbrechen",
  );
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
  const driveL = holdButton("◀", "Nach links fahren", () => canAct() && api.sendMove({ type: "drive", dir: -1 }), 150);
  const driveR = holdButton("▶", "Nach rechts fahren", () => canAct() && api.sendMove({ type: "drive", dir: 1 }), 150);
  const fireBtn = h(
    "button",
    {
      class: "btn btn-primary btn-lg krater-fire",
      type: "button",
      onclick: () => {
        if (!canAct()) return;
        setTeleport(false);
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
  container.append(stage, side, playersCard, h("div", { class: "btn-row krater-extra" }, soundBtn, fsBtn, surrenderBtn));
  root.append(container);
  container.addEventListener("pointerdown", () => sfx.unlock(), { capture: true });

  // Tag/Nacht gewechselt → Farben des Spielfelds neu lesen
  const onTheme = () => (bf.pal = readPalette());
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

  function setTeleport(on: boolean) {
    teleportMode = on;
    canvas.style.cursor = on ? "crosshair" : "";
    refreshHint();
    refreshControls();
  }

  function refreshHint() {
    if (teleportMode) {
      hintText.textContent = "✨ Tippe auf die Karte, wo du hinwillst";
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
            weapon = w.id;
            bf.aim.weapon = weapon;
            refreshControls();
            close();
          },
        },
        h("b", null, w.icon),
        h("strong", null, h("span", null, w.name), h("span", { class: "muted" }, n < 0 ? "∞" : `×${n}`)),
        h("small", null, w.desc),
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
        me.itemUsed ? "Nur ein Item pro Zug"
        : n <= 0 ? "Aufgebraucht"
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
    if (id === "teleport") return setTeleport(true);
    api.sendMove({ type: "item", item: id });
  }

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
    if (canAct() && !teleportMode && leftButton) {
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
    if (gesture?.kind === "pan" && !gesture.moved && e.type === "pointerup" && teleportMode && canAct()) {
      const [wx] = bf.toWorld(p.x, p.y);
      api.sendMove({ type: "item", item: "teleport", x: Math.round(clamp(wx, TANK_W / 2, WORLD_W - TANK_W / 2)) });
      setTeleport(false);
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

  // ---------------------------------------------------------------- Anzeige

  function refreshControls() {
    const me = myTank();
    const mine = isMyTurn();
    panel.hidden = !mine || !me;
    waitCard.hidden = mine || phase !== "playing";
    bf.aim.show = canAct();
    if (!me) return;
    const act = canAct();
    if (me.ammo[weapon] === 0) weapon = "erbse";
    bf.aim.weapon = weapon;
    const w = WEAPON_BY_ID[weapon];
    const n = me.ammo[weapon];
    weaponBtn.replaceChildren(
      h("b", null, w.icon),
      h("span", null, w.name),
      h("span", { class: "krater-ammo" }, n < 0 ? "∞" : `×${n}`, " ▾"),
    );
    const itemsLeft = ITEMS.reduce((sum, it) => sum + me.items[it.id], 0);
    itemBtn.replaceChildren(h("b", null, "🎒"), h("span", { class: "krater-ammo" }, me.itemUsed ? "✓" : `×${itemsLeft}`));
    itemBtn.setAttribute("aria-label", "Items");
    weaponBtn.disabled = itemBtn.disabled = !act;
    for (const b of [...angleBox.querySelectorAll("button"), ...powerBox.querySelectorAll("button")]) b.disabled = !act;
    driveL.disabled = driveR.disabled = !act || me.fuel <= 0;
    fuelFill.style.width = `${clamp(me.fuel, 0, 100)}%`;
    fuelText.textContent = me.fuel > 0 ? "⛽ fahren" : "⛽ leer";
    fireBtn.disabled = !act;
    fireBtn.textContent = act ? "🔥 Feuer!" : "Warte …";
    refreshHint();
  }

  function refreshStatus() {
    const v = view;
    if (!v) return;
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
          : `${nameOf(cur.id)} ist dran`;
      const left = Math.max(0, Math.ceil((v.turnDeadline - serverNow()) / 1000));
      timePill.hidden = !!bf.anim;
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
      me && !me.alive
        ? "💀 Dein Panzer ist Schrott – schau den anderen zu."
        : cur
          ? `⏳ Warte auf ${nameOf(cur.id)} …`
          : "";
    surrenderBtn.hidden = phase !== "playing" || !me?.alive;

    // Kommentar nach dem Schuss kurz einblenden
    if (!bf.anim) {
      const key = `${v.message}|${v.shotCount}|${v.round}|${v.turn}`;
      if (key !== msgKey) {
        msgKey = key;
        msg.textContent = v.message;
        msg.classList.add("show");
        clearTimeout(msgTimer);
        msgTimer = window.setTimeout(() => msg.classList.remove("show"), 3500);
      }
    }
  }

  function refreshPlayers() {
    const v = view;
    if (!v) return;
    const cur = bf.anim ? bf.anim.shot.by : v.tanks[v.turn]?.id;
    playersCard.replaceChildren(
      h("div", { class: "row-between" }, h("h2", { class: "h2" }, `Runde ${v.round}`)),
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
            t.id === you ? `${nameOf(t.id)} (du)` : nameOf(t.id),
            a.shield > 0 ? " 🛡️" : "",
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

  function refreshAll() {
    bf.current = phase === "playing" && view ? (view.tanks[view.turn]?.id ?? null) : null;
    refreshControls();
    refreshStatus();
    refreshPlayers();
  }

  const ticker = window.setInterval(() => {
    if (!view) return;
    refreshStatus();
    const act = canAct();
    if (act !== bf.aim.show) refreshControls();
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

  // ---------------------------------------------------------------- Update vom Server

  /** Effekte für Dinge, die zwischen zwei Ständen passiert sind (Items, Fahren). */
  function diffEffects(prev: View, next: View) {
    if (next.shotCount !== prev.shotCount) return;
    for (const t of next.tanks) {
      const o = prev.tanks.find((x) => x.id === t.id);
      if (!o) continue;
      if (Math.abs(t.x - o.x) > 30) {
        bf.fxTeleport(t.id, o.x, o.y);
        sfx.teleport();
      } else if (t.x !== o.x) sfx.drive();
      if (t.hp > o.hp) {
        bf.fxHeal(t.id);
        sfx.heal();
      }
      if (t.shield > 0 && o.shield === 0) {
        bf.fxShield(t.id);
        sfx.shield();
      }
    }
  }

  return {
    update(state) {
      const prev = view;
      view = state.view;
      you = state.you;
      players = state.players;
      phase = state.phase;
      clockOffset = view.now - Date.now();
      bf.setView(view, you);

      const shot = view.shot;
      if (shot && shot.id !== lastShotId) {
        // Neuer Schuss → animieren (nicht beim ersten Laden/Neuladen)
        if (prev && lastShotId !== -1) {
          bf.playShot(shot, prev);
          setTeleport(false);
          if (shot.weapon === "laser") sfx.laser();
          else {
            sfx.fire();
            const longest = Math.max(...shot.tracks.map((tr) => tr.t0 + (tr.pts.length / 2) * 0.033));
            sfx.whistle(longest - 0.2);
          }
        }
        lastShotId = shot.id;
      } else {
        if (lastShotId === -1) lastShotId = 0;
        if (prev) diffEffects(prev, view);
      }

      const key = `${view.round}-${view.turn}`;
      if (key !== turnKey) {
        const firstUpdate = turnKey === "";
        turnKey = key;
        const me = myTank();
        if (isMyTurn() && me) {
          setAim(me.angle, me.power);
          if (!firstUpdate) {
            sfx.turn();
            navigator.vibrate?.(30);
          }
        }
        setTeleport(false);
        const cur = view.tanks[view.turn];
        if (cur && !bf.anim) bf.focus(cur.x, cur.y);
      }
      refreshAll();
    },
    destroy() {
      window.removeEventListener("themechange", onTheme);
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
