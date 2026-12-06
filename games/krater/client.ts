/**
 * KRATERKRAWALL – Client-UI.
 *
 * - Canvas-Spielfeld mit Kamera: ein Finger schiebt, zwei Finger zoomen (Mausrad am PC).
 *   Ziehen vom EIGENEN Panzer aus zielt (Richtung = Winkel, Länge = Kraft).
 * - Steuerung darunter: Waffe, Winkel/Kraft (Regler + −/+ zum Feinjustieren),
 *   Fahren, Items, Feuer.
 * - Neue Schüsse werden animiert: Bahnen + Ereignisse kommen fertig vom Server,
 *   Krater werden mit derselben Gelände-Funktion (./logic) live nachgebaut.
 */
import { defineClient } from "../client-types";
import { h, injectStyle } from "../../client/dom";
import type { Move, Tank, View, LastShot } from "./server";
import {
  ITEMS,
  MAX_HP,
  PATH_DT,
  TANK_H,
  TANK_W,
  WEAPONS,
  WEAPON_BY_ID,
  WORLD_H,
  WORLD_W,
  addDirt,
  clamp,
  digCrater,
  groundAt,
  muzzle,
  tankCenterY,
  type ItemId,
  type WeaponId,
} from "./logic";

const CSS = `
.krater { display: grid; gap: var(--space-3); }
.krater-status { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); font-weight: 700; min-height: 2rem; }
.krater-time { font-variant-numeric: tabular-nums; color: var(--muted); }
.krater-time.krater-low { color: var(--danger); }
.krater-stage { position: relative; border-radius: var(--radius); overflow: hidden; border: 1px solid var(--border); background: var(--bg); }
.krater-canvas { display: block; width: 100%; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
.krater-hint button { pointer-events: auto; }
.krater-hint { pointer-events: none; position: absolute; left: var(--space-2); right: var(--space-2); top: var(--space-2); display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) var(--space-3); background: var(--surface); border: 1px solid var(--accent); border-radius: var(--radius); font-size: .9rem; }
.krater-bar { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); }
.krater-zoom { display: flex; gap: var(--space-2); }
.krater-zoom .btn { min-width: var(--tap); padding: 0 var(--space-3); }
.krater-msg { text-align: center; min-height: 1.45em; }
.krater-weapons, .krater-items { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.krater-pick { min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: var(--space-1); border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface-2); color: var(--text); font: inherit; font-size: .78rem; line-height: 1.15; text-align: center; touch-action: manipulation; cursor: pointer; }
.krater-pick b { font-size: 1.15rem; font-weight: 400; }
.krater-pick.krater-sel { border-color: var(--accent); }
.krater-pick:disabled { opacity: .4; cursor: default; }
.krater-row { display: grid; grid-template-columns: 3.6rem var(--tap) 1fr var(--tap); gap: var(--space-2); align-items: center; }
.krater-row .btn { padding: 0; font-size: 1.2rem; }
.krater-row input[type=range] { width: 100%; height: var(--tap); margin: 0; accent-color: var(--accent); }
.krater-val { font-variant-numeric: tabular-nums; font-weight: 700; }
.krater-val small { display: block; font-weight: 400; color: var(--muted); }
.krater-fuel { height: .75rem; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.krater-fuel > span { display: block; height: 100%; background: var(--warning); transition: width .15s; }
.krater-fire { width: 100%; font-size: 1.25rem; }
.krater-player { display: grid; grid-template-columns: 1.2rem 1fr 5.5rem 2.2rem; gap: var(--space-2); align-items: center; }
.krater-player.krater-dead { color: var(--muted); text-decoration: line-through; }
.krater-swatch { width: .9rem; height: .9rem; border-radius: 50%; }
.krater-hp { height: .6rem; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.krater-hp > span { display: block; height: 100%; background: var(--success); transition: width .3s; }
.krater-num { text-align: right; font-variant-numeric: tabular-nums; }
`;

/** Spielerfarben – nur Design-Variablen (Reihenfolge = Sitzplatz) */
const PLAYER_VARS = ["--accent", "--danger", "--warning", "--success", "--text", "--muted"];

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray";

interface Effect {
  kind: "boom" | "laser" | "text";
  t0: number;
  x: number;
  y: number;
  r?: number;
  dirt?: boolean;
  x2?: number;
  y2?: number;
  text?: string;
}

interface Anim {
  shot: LastShot;
  start: number;
  terrain: number[];
  tanks: { id: string; x: number; hp: number; shield: number; alive: boolean }[];
  applied: number;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("krater", CSS);
  const color = {
    bg: css("--sky"),
    ground: css("--ground"),
    groundEdge: css("--ground-edge"),
    text: css("--text"),
    muted: css("--muted"),
    accent: css("--accent"),
    danger: css("--danger"),
    warning: css("--warning"),
    success: css("--success"),
    surface: css("--surface"),
  };
  const playerColors = PLAYER_VARS.map(css);

  // ---------------------------------------------------------------- Zustand

  let view: View | null = null;
  let you = "";
  let players: { id: string; name: string; seat: number }[] = [];
  let phase: "lobby" | "playing" | "finished" = "playing";
  let clockOffset = 0; // Serverzeit − lokale Zeit
  let lastShotId = -1;
  let turnKey = "";
  let anim: Anim | null = null;
  let effects: Effect[] = [];
  let weapon: WeaponId = "erbse";
  let angle = 45;
  let power = 60;
  let teleportMode = false;

  const serverNow = () => Date.now() + clockOffset;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const colorOf = (id: string) => playerColors[(players.find((p) => p.id === id)?.seat ?? 0) % playerColors.length];
  const myTank = (): Tank | undefined => view?.tanks.find((t) => t.id === you);
  const isMyTurn = () => !!view && phase === "playing" && view.tanks[view.turn]?.id === you && !!myTank()?.alive;
  const canAct = () => isMyTurn() && !anim && serverNow() >= view!.busyUntil - 300;

  // ---------------------------------------------------------------- DOM

  const statusWho = h("span");
  const statusTime = h("span", { class: "krater-time" });
  const status = h("div", { class: "krater-status" }, statusWho, statusTime);

  const canvas = h("canvas", { class: "krater-canvas", "aria-label": "Spielfeld" });
  const g = canvas.getContext("2d")!;
  const hintText = h("span", null, "Tippe auf die Karte, wo du hinwillst.");
  const hint = h(
    "div",
    { class: "krater-hint", hidden: true },
    hintText,
    h("button", { class: "btn btn-small", type: "button", onclick: () => setTeleport(false) }, "Abbrechen"),
  );
  const stage = h("div", { class: "krater-stage" }, canvas, hint);

  const windEl = h("span", { class: "small" });
  const zoomBtn = (label: string, aria: string, fn: () => void) =>
    h("button", { class: "btn btn-small", type: "button", "aria-label": aria, onclick: fn }, label);
  const bar = h(
    "div",
    { class: "krater-bar" },
    windEl,
    h(
      "div",
      { class: "krater-zoom" },
      zoomBtn("−", "Herauszoomen", () => zoomAt(1 / 1.5, cw / 2, ch / 2)),
      zoomBtn("⤢", "Ganze Karte", () => fitAll()),
      zoomBtn("+", "Hineinzoomen", () => zoomAt(1.5, cw / 2, ch / 2)),
    ),
  );
  const msg = h("p", { class: "krater-msg" });

  // Wiederholen beim Gedrückthalten (Feinjustieren, Fahren)
  function holdButton(label: string, aria: string, fn: () => void, every = 90): HTMLButtonElement {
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
      stop();
      fn();
      timer = window.setTimeout(() => (timer = window.setInterval(() => (btn.disabled ? stop() : fn()), every)), 350);
    });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, stop);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    return btn;
  }

  // Waffen
  const weaponBtns = new Map<WeaponId, HTMLButtonElement>();
  const weaponGrid = h(
    "div",
    { class: "krater-weapons" },
    WEAPONS.map((w) => {
      const btn = h(
        "button",
        { class: "krater-pick", type: "button", onclick: () => ((weapon = w.id), refreshControls(), draw()) },
        h("b", null, w.icon),
        h("span", null, w.name),
        h("span", { class: "muted" }),
      );
      weaponBtns.set(w.id, btn);
      return btn;
    }),
  );
  const weaponDesc = h("p", { class: "muted small" });

  // Winkel & Kraft
  const angleRange = h("input", { type: "range", min: 0, max: 180, step: 1, "aria-label": "Winkel" });
  const powerRange = h("input", { type: "range", min: 1, max: 100, step: 1, "aria-label": "Kraft" });
  const angleVal = h("span", { class: "krater-val" });
  const powerVal = h("span", { class: "krater-val" });
  angleRange.addEventListener("input", () => setAim(Number(angleRange.value), power));
  powerRange.addEventListener("input", () => setAim(angle, Number(powerRange.value)));
  // Winkel-Knöpfe drehen im Uhrzeigersinn (◀ = nach links neigen)
  const angleRow = h(
    "div",
    { class: "krater-row" },
    angleVal,
    holdButton("−", "Winkel kleiner", () => setAim(angle - 1, power)),
    angleRange,
    holdButton("+", "Winkel größer", () => setAim(angle + 1, power)),
  );
  const powerRow = h(
    "div",
    { class: "krater-row" },
    powerVal,
    holdButton("−", "Weniger Kraft", () => setAim(angle, power - 1)),
    powerRange,
    holdButton("+", "Mehr Kraft", () => setAim(angle, power + 1)),
  );

  // Fahren
  const fuelBar = h("span");
  const driveL = holdButton("◀", "Nach links fahren", () => canAct() && api.sendMove({ type: "drive", dir: -1 }), 160);
  const driveR = holdButton("▶", "Nach rechts fahren", () => canAct() && api.sendMove({ type: "drive", dir: 1 }), 160);
  const driveRow = h(
    "div",
    { class: "krater-row" },
    h("span", { class: "krater-val" }, "⛽", h("small", null, "fahren")),
    driveL,
    h("div", { class: "krater-fuel" }, fuelBar),
    driveR,
  );

  // Items
  const itemBtns = new Map<ItemId, HTMLButtonElement>();
  const itemGrid = h(
    "div",
    { class: "krater-items" },
    ITEMS.map((it) => {
      const btn = h(
        "button",
        { class: "krater-pick", type: "button", title: it.desc, onclick: () => useItem(it.id) },
        h("b", null, it.icon),
        h("span", null, it.name),
        h("span", { class: "muted" }),
      );
      itemBtns.set(it.id, btn);
      return btn;
    }),
  );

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

  const controls = h(
    "section",
    { class: "card stack" },
    weaponGrid,
    weaponDesc,
    angleRow,
    powerRow,
    driveRow,
    itemGrid,
    fireBtn,
  );
  const waitInfo = h("p", { class: "muted center small" });
  const playersCard = h("section", { class: "card stack" });
  const surrenderBtn = h(
    "button",
    {
      class: "btn btn-ghost btn-small",
      type: "button",
      onclick: () => confirm("Wirklich aufgeben? Dein Panzer scheidet aus.") && api.sendMove({ type: "surrender" }),
    },
    "🏳️ Aufgeben",
  );
  const footer = h("div", { class: "center" }, surrenderBtn);

  root.append(h("div", { class: "krater" }, status, stage, bar, msg, waitInfo, controls, playersCard, footer));

  // ---------------------------------------------------------------- Aktionen

  function setAim(a: number, p: number) {
    angle = clamp(Math.round(a), 0, 180);
    power = clamp(Math.round(p), 1, 100);
    angleRange.value = String(angle);
    powerRange.value = String(power);
    replace2(angleVal, `${angle}°`, "Winkel");
    replace2(powerVal, String(power), "Kraft");
    draw();
  }

  function replace2(el: HTMLElement, big: string, small: string) {
    el.replaceChildren(big, h("small", null, small));
  }

  function useItem(id: ItemId) {
    if (!canAct()) return;
    if (id === "teleport") return setTeleport(!teleportMode);
    api.sendMove({ type: "item", item: id });
  }

  function setTeleport(on: boolean) {
    teleportMode = on;
    hint.hidden = !on;
    canvas.style.cursor = on ? "crosshair" : "";
    refreshControls();
  }

  // ---------------------------------------------------------------- Kamera

  let cw = 0;
  let ch = 0;
  let dpr = 1;
  const cam = { zoom: 1, cx: WORLD_W / 2, cy: WORLD_H / 2 };
  const scale = () => (cw / WORLD_W) * cam.zoom;

  function clampCam() {
    const s = scale();
    const vw = cw / s;
    const vh = ch / s;
    cam.cx = clamp(cam.cx, vw / 2, WORLD_W - vw / 2);
    const top = Math.max(WORLD_H, vh);
    cam.cy = clamp(cam.cy, vh / 2, top - vh / 2);
  }
  const toScreen = (x: number, y: number): [number, number] => {
    const s = scale();
    return [(x - cam.cx) * s + cw / 2, ch / 2 - (y - cam.cy) * s];
  };
  const toWorld = (sx: number, sy: number): [number, number] => {
    const s = scale();
    return [(sx - cw / 2) / s + cam.cx, (ch / 2 - sy) / s + cam.cy];
  };

  function zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = toWorld(sx, sy);
    cam.zoom = clamp(cam.zoom * factor, 1, 5);
    const s = scale();
    cam.cx = wx - (sx - cw / 2) / s;
    cam.cy = wy - (ch / 2 - sy) / s;
    clampCam();
    draw();
  }

  function fitAll() {
    cam.zoom = 1;
    cam.cx = WORLD_W / 2;
    cam.cy = 0;
    clampCam();
    draw();
  }

  function centerOn(x: number, y: number) {
    cam.cx = x;
    cam.cy = y;
    clampCam();
  }

  function resize() {
    const w = Math.round(stage.clientWidth);
    if (!w) return;
    cw = w;
    ch = Math.round(clamp(w * 0.68, 220, window.innerHeight * 0.6));
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.height = `${ch}px`;
    clampCam();
    draw();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  // ---------------------------------------------------------------- Eingabe auf dem Spielfeld

  const pointers = new Map<number, { x: number; y: number }>();
  type Gesture =
    | { kind: "pan"; sx: number; sy: number; cx: number; cy: number; moved: boolean }
    | { kind: "aim" }
    | { kind: "pinch"; dist0: number; zoom0: number; wx: number; wy: number };
  let gesture: Gesture | null = null;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function startPan(p: { x: number; y: number }) {
    gesture = { kind: "pan", sx: p.x, sy: p.y, cx: cam.cx, cy: cam.cy, moved: false };
  }

  function aimFrom(p: { x: number; y: number }) {
    const t = myTank();
    if (!t) return;
    const [tx, ty] = toScreen(t.x, tankCenterY(t));
    const dx = p.x - tx;
    const dy = ty - p.y;
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (a < 0) a = dx >= 0 ? 0 : 180;
    const dist = Math.hypot(dx, dy);
    setAim(a, (dist / (Math.min(cw, ch) * 0.42)) * 100);
  }

  canvas.addEventListener("pointerdown", (e) => {
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const [wx, wy] = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
      gesture = { kind: "pinch", dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom0: cam.zoom, wx, wy };
      return;
    }
    if (pointers.size > 2) return;
    const t = myTank();
    if (t && canAct() && !teleportMode) {
      const [tx, ty] = toScreen(t.x, tankCenterY(t));
      if (Math.hypot(p.x - tx, p.y - ty) < 40) {
        gesture = { kind: "aim" };
        return;
      }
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
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      cam.zoom = clamp((gesture.zoom0 * dist) / gesture.dist0, 1, 5);
      const s = scale();
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      cam.cx = gesture.wx - (mx - cw / 2) / s;
      cam.cy = gesture.wy - (ch / 2 - my) / s;
      clampCam();
      draw();
    } else if (gesture.kind === "aim") {
      aimFrom(p);
    } else if (gesture.kind === "pan") {
      const dx = p.x - gesture.sx;
      const dy = p.y - gesture.sy;
      if (Math.hypot(dx, dy) > 6) gesture.moved = true;
      if (gesture.moved) {
        const s = scale();
        cam.cx = gesture.cx - dx / s;
        cam.cy = gesture.cy + dy / s;
        clampCam();
        draw();
      }
    }
  });

  const endPointer = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.delete(e.pointerId);
    if (gesture?.kind === "pan" && !gesture.moved && e.type === "pointerup" && teleportMode && canAct()) {
      const [wx] = toWorld(p.x, p.y);
      const x = Math.round(clamp(wx, TANK_W / 2, WORLD_W - TANK_W / 2));
      api.sendMove({ type: "item", item: "teleport", x });
      setTeleport(false);
    }
    // Nach dem Zoomen mit dem verbleibenden Finger nahtlos weiterschieben
    if (pointers.size === 1) startPan([...pointers.values()][0]);
    else if (pointers.size === 0) gesture = null;
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const p = local(e);
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    },
    { passive: false },
  );

  // ---------------------------------------------------------------- Animation

  function startAnim(shot: LastShot, before: View) {
    anim = {
      shot,
      start: performance.now(),
      terrain: [...before.terrain],
      tanks: before.tanks.map((t) => ({ id: t.id, x: t.x, hp: t.hp, shield: t.shield, alive: t.alive })),
      applied: 0,
    };
    setTeleport(false);
    loop();
  }

  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  function frame() {
    raf = 0;
    const nowMs = performance.now();
    if (anim) {
      const t = (nowMs - anim.start) / 1000;
      const evs = anim.shot.events;
      while (anim.applied < evs.length && evs[anim.applied].t <= t) {
        const ev = evs[anim.applied++];
        if (ev.type === "boom") {
          if (ev.dirt) addDirt(anim.terrain, ev.x, ev.y, ev.r);
          else digCrater(anim.terrain, ev.x, ev.y, ev.r);
          effects.push({ kind: "boom", t0: nowMs, x: ev.x, y: ev.y, r: ev.r, dirt: ev.dirt });
        } else {
          effects.push({ kind: "laser", t0: nowMs, x: ev.x1, y: ev.y1, x2: ev.x2, y2: ev.y2 });
        }
        for (const hit of ev.hits) {
          const tk = anim.tanks.find((x) => x.id === hit.id);
          if (!tk || !tk.alive) continue;
          const absorbed = Math.min(tk.shield, hit.dmg);
          tk.shield -= absorbed;
          tk.hp = Math.max(0, tk.hp - (hit.dmg - absorbed));
          if (tk.hp === 0) tk.alive = false;
          const ty = groundAt(anim.terrain, tk.x) + TANK_H + 14;
          effects.push({ kind: "text", t0: nowMs, x: tk.x, y: ty, text: absorbed >= hit.dmg ? "🛡️" : `−${hit.dmg - absorbed}` });
          if (hit.id === you) navigator.vibrate?.(80);
        }
        refreshPlayers();
      }
      if (t >= anim.shot.duration) {
        anim = null;
        refreshAll();
      }
    }
    effects = effects.filter((fx) => nowMs - fx.t0 < (fx.kind === "text" ? 1300 : 700));
    draw();
    if (anim || effects.length) loop();
  }

  // ---------------------------------------------------------------- Zeichnen

  function draw() {
    if (!cw || !view) return;
    const v = view;
    const s = scale();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = color.bg;
    g.fillRect(0, 0, cw, ch);

    const terrain = anim ? anim.terrain : v.terrain;

    // Gelände
    g.beginPath();
    const [x0] = toScreen(0, 0);
    g.moveTo(x0, ch);
    const step = Math.max(1, Math.floor(1 / (s * 2))); // bei weitem Zoom nicht jede Spalte
    for (let i = 0; i < terrain.length; i += step) {
      const [sx, sy] = toScreen((i + 0.5) * (WORLD_W / terrain.length), terrain[i]);
      g.lineTo(sx, sy);
    }
    const [xe, ye] = toScreen(WORLD_W, terrain[terrain.length - 1]);
    g.lineTo(xe, ye);
    g.lineTo(xe, ch);
    g.closePath();
    g.fillStyle = color.ground;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = color.groundEdge;
    g.stroke();

    // Panzer
    const current = phase === "playing" ? v.tanks[v.turn]?.id : null;
    for (const t of v.tanks) {
      const a = anim?.tanks.find((x) => x.id === t.id);
      const x = a ? a.x : t.x;
      const y = groundAt(terrain, x);
      const hp = a ? a.hp : t.hp;
      const shield = a ? a.shield : t.shield;
      const alive = a ? a.alive : t.alive;
      const ang = t.id === you && isMyTurn() ? angle : t.angle;
      drawTank(t.id, x, y, ang, hp, shield, alive, t.id === current && !anim);
    }

    // Zielhilfe: Pfeil in Schussrichtung, Länge ~ Kraft
    if (canAct()) {
      const t = myTank()!;
      const m = muzzle(t, angle);
      const [mx, my] = toScreen(m.x, m.y);
      const len = 20 + power * 0.9;
      const rad = (angle * Math.PI) / 180;
      g.setLineDash([4, 5]);
      g.strokeStyle = color.text;
      g.globalAlpha = 0.6;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(mx, my);
      g.lineTo(mx + Math.cos(rad) * len, my - Math.sin(rad) * len);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }

    // Geschosse
    if (anim) {
      const t = (performance.now() - anim.start) / 1000;
      for (const tr of anim.shot.tracks) {
        const n = tr.pts.length / 2;
        const f = (t - tr.t0) / PATH_DT;
        if (f < 0 || f > n - 1) continue;
        const i = Math.floor(f);
        const k = f - i;
        const j = Math.min(i + 1, n - 1);
        const px = tr.pts[i * 2] * (1 - k) + tr.pts[j * 2] * k;
        const py = tr.pts[i * 2 + 1] * (1 - k) + tr.pts[j * 2 + 1] * k;
        // Schweif
        g.strokeStyle = color.warning;
        g.globalAlpha = 0.5;
        g.lineWidth = 2;
        g.beginPath();
        for (let q = Math.max(0, i - 8); q <= i; q++) {
          const [sx, sy] = toScreen(tr.pts[q * 2], tr.pts[q * 2 + 1]);
          if (q === Math.max(0, i - 8)) g.moveTo(sx, sy);
          else g.lineTo(sx, sy);
        }
        const [sx, sy] = toScreen(px, py);
        g.lineTo(sx, sy);
        g.stroke();
        g.globalAlpha = 1;
        if (sy < 0) {
          // Über dem Bildrand: kleiner Pfeil
          g.fillStyle = color.warning;
          g.beginPath();
          g.moveTo(sx, 4);
          g.lineTo(sx - 6, 14);
          g.lineTo(sx + 6, 14);
          g.fill();
        } else {
          g.fillStyle = color.text;
          g.beginPath();
          g.arc(sx, sy, Math.max(2.5, 4 * Math.min(s, 1.5)), 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Effekte
    const nowMs = performance.now();
    for (const fx of effects) {
      const p = (nowMs - fx.t0) / (fx.kind === "text" ? 1300 : 700);
      const [sx, sy] = toScreen(fx.x, fx.y);
      if (fx.kind === "boom") {
        const r = (fx.r ?? 20) * s * (0.4 + 0.8 * Math.min(1, p * 2));
        g.globalAlpha = Math.max(0, 1 - p);
        g.fillStyle = fx.dirt ? color.ground : p < 0.3 ? color.warning : color.danger;
        g.beginPath();
        g.arc(sx, sy, r, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      } else if (fx.kind === "laser") {
        const [ex, ey] = toScreen(fx.x2!, fx.y2!);
        g.globalAlpha = Math.max(0, 1 - p);
        g.strokeStyle = color.danger;
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(ex, ey);
        g.stroke();
        g.strokeStyle = color.text;
        g.lineWidth = 1.5;
        g.stroke();
        g.globalAlpha = 1;
      } else {
        g.globalAlpha = Math.max(0, 1 - p * p);
        g.fillStyle = color.danger;
        g.font = "800 15px system-ui, sans-serif";
        g.textAlign = "center";
        g.fillText(fx.text ?? "", sx, sy - p * 30);
        g.globalAlpha = 1;
      }
    }
  }

  function drawTank(id: string, x: number, y: number, ang: number, hp: number, shield: number, alive: boolean, active: boolean) {
    // Ohne Zoom wären Panzer auf dem Handy winzig → mindestens in lesbarer Größe zeichnen
    const s = Math.max(scale(), 0.75);
    const col = alive ? colorOf(id) : color.muted;
    const [sx, sy] = toScreen(x, y);
    const w = TANK_W * s;
    const hgt = TANK_H * s;
    const cx = sx;
    const cy = sy - (TANK_H / 2 + 2) * s;

    g.globalAlpha = alive ? 1 : 0.5;
    // Rohr
    const rad = (ang * Math.PI) / 180;
    g.strokeStyle = col;
    g.lineWidth = Math.max(2, 3 * s);
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(rad) * 16 * s, cy - Math.sin(rad) * 16 * s);
    g.stroke();
    // Kuppel
    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, 6 * s, Math.PI, 0);
    g.fill();
    // Wanne
    g.beginPath();
    g.roundRect(sx - w / 2, sy - hgt * 0.75, w, hgt * 0.75, 3 * s);
    g.fill();
    g.globalAlpha = 1;

    if (!alive) return;
    // Schild
    if (shield > 0) {
      g.strokeStyle = color.accent;
      g.globalAlpha = 0.7;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy - 2 * s, 22 * s, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    // Lebensbalken + Name
    const bw = Math.max(28, w * 1.2);
    const by = sy - hgt - Math.max(14, 20 * s);
    g.fillStyle = color.surface;
    g.fillRect(sx - bw / 2, by, bw, 4);
    g.fillStyle = hp > 40 ? color.success : hp > 20 ? color.warning : color.danger;
    g.fillRect(sx - bw / 2, by, (bw * hp) / MAX_HP, 4);
    g.fillStyle = color.text;
    g.font = `${id === you ? 800 : 600} 11px system-ui, sans-serif`;
    g.textAlign = "center";
    g.fillText(id === you ? "Du" : nameOf(id), sx, by - 4);
    if (active) {
      const bob = Math.sin(performance.now() / 200) * 2;
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(sx, by - 18 + bob);
      g.lineTo(sx - 6, by - 26 + bob);
      g.lineTo(sx + 6, by - 26 + bob);
      g.fill();
    }
  }

  // ---------------------------------------------------------------- Anzeige aktualisieren

  function refreshControls() {
    const v = view;
    const me = myTank();
    if (!v || !me) {
      controls.hidden = true;
      return;
    }
    const mine = isMyTurn();
    controls.hidden = !mine;
    const act = canAct();
    for (const w of WEAPONS) {
      const btn = weaponBtns.get(w.id)!;
      const n = me.ammo[w.id];
      btn.classList.toggle("krater-sel", weapon === w.id);
      btn.disabled = !act || n === 0;
      (btn.lastChild as HTMLElement).textContent = n < 0 ? "∞" : `×${n}`;
    }
    if (me.ammo[weapon] === 0) weapon = "erbse";
    weaponDesc.textContent = `${WEAPON_BY_ID[weapon].icon} ${WEAPON_BY_ID[weapon].desc}`;
    for (const it of ITEMS) {
      const btn = itemBtns.get(it.id)!;
      const n = me.items[it.id];
      btn.classList.toggle("krater-sel", it.id === "teleport" && teleportMode);
      btn.disabled =
        !act ||
        me.itemUsed ||
        n <= 0 ||
        (it.id === "heilung" && me.hp >= MAX_HP) ||
        (it.id === "schild" && me.shield > 0);
      (btn.lastChild as HTMLElement).textContent = `×${n}`;
    }
    for (const el of [angleRange, powerRange, fireBtn]) el.disabled = !act;
    for (const btn of angleRow.querySelectorAll("button")) btn.disabled = !act;
    for (const btn of powerRow.querySelectorAll("button")) btn.disabled = !act;
    driveL.disabled = driveR.disabled = !act || me.fuel <= 0;
    fuelBar.style.width = `${(me.fuel / 100) * 100}%`;
    fireBtn.textContent = act ? `🔥 Feuer! (${WEAPON_BY_ID[weapon].name})` : "Warte kurz …";
  }

  function refreshStatus() {
    const v = view;
    if (!v) return;
    const cur = v.tanks[v.turn];
    if (phase !== "playing") {
      statusWho.textContent = "Spiel vorbei";
      statusTime.textContent = "";
    } else {
      statusWho.textContent = anim
        ? `${anim.shot.by === you ? "Du schießt" : `${nameOf(anim.shot.by)} schießt`} …`
        : cur.id === you
          ? "🎯 Du bist dran!"
          : `${nameOf(cur.id)} ist dran`;
      const left = Math.max(0, Math.ceil((v.turnDeadline - serverNow()) / 1000));
      statusTime.textContent = `⏱ ${left} s`;
      statusTime.classList.toggle("krater-low", left <= 10);
    }
    windEl.textContent =
      v.wind === 0 ? "🍃 Windstill" : `💨 Wind ${v.wind < 0 ? "←" : "→"} ${Math.abs(v.wind)}`;
    msg.textContent = anim ? "" : v.message;
    const me = myTank();
    waitInfo.hidden = phase !== "playing" || isMyTurn();
    waitInfo.textContent = me && !me.alive ? "Dein Panzer ist Schrott – schau den anderen zu." : "Warte auf deinen Zug …";
    surrenderBtn.hidden = phase !== "playing" || !me?.alive;
  }

  function refreshPlayers() {
    const v = view;
    if (!v) return;
    const cur = anim ? anim.shot.by : v.tanks[v.turn]?.id;
    const shown = (t: Tank) => anim?.tanks.find((x) => x.id === t.id) ?? t;
    playersCard.replaceChildren(
      h("h2", { class: "h2" }, `Runde ${v.round}`),
      ...v.tanks.map((t) => {
        const a = shown(t);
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
          h("div", { class: "krater-hp" }, h("span", { style: `width:${a.hp}%` })),
          h("span", { class: "krater-num small" }, String(a.hp)),
        );
      }),
    );
  }

  function refreshAll() {
    refreshControls();
    refreshStatus();
    refreshPlayers();
    draw();
  }

  // Countdown + „Warte kurz“ → „Feuer“ freischalten, sobald die Animation beim Server vorbei ist
  const ticker = window.setInterval(() => {
    if (!view) return;
    refreshStatus();
    refreshControls();
    if (isMyTurn() && !anim) draw(); // Pfeil über dem aktiven Panzer wippt
  }, 250);

  // ---------------------------------------------------------------- Update vom Server

  setAim(angle, power);

  return {
    update(state) {
      const prev = view;
      view = state.view;
      you = state.you;
      players = state.players;
      phase = state.phase;
      clockOffset = view.now - Date.now();

      // Neuer Schuss? → animieren (nicht beim ersten Laden/Neuladen)
      const shot = view.shot;
      if (shot && shot.id !== lastShotId) {
        if (prev && lastShotId !== -1) startAnim(shot, prev);
        lastShotId = shot.id;
      } else if (lastShotId === -1) {
        lastShotId = 0;
      }

      // Neuer Zug → Zielwerte vom eigenen Panzer übernehmen, Kamera ggf. hinfahren
      const key = `${view.round}-${view.turn}`;
      if (key !== turnKey) {
        turnKey = key;
        const me = myTank();
        if (isMyTurn() && me) setAim(me.angle, me.power);
        setTeleport(false);
        const cur = view.tanks[view.turn];
        if (cam.zoom > 1 && cur) centerOn(cur.x, cur.y + 60);
      }
      refreshAll();
    },
    destroy() {
      clearInterval(ticker);
      cancelAnimationFrame(raf);
      ro.disconnect();
    },
  };
});
