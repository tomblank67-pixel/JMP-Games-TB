/**
 * „Alpine Rush“ – das Rennen: Bildschleife, Kamera, Steuerung, HUD, Mitspieler.
 * Wird (samt Three.js) erst nachgeladen, wenn das Spiel offen ist (siehe client.ts).
 *
 * Die eigene Fahrt rechnet physics.ts in festen 60er-Schritten, gezeichnet wird dazwischen
 * interpoliert. Mitspieler kommen als schlanke Relay-Stichproben (~8/s) und werden bis zur
 * nächsten vorausgerechnet; ihre Höhe folgt aus derselben Geländeformel.
 * Ohne laufende Fahrt steht die Bildschleife still (Akku).
 */
import { NoToneMapping, PCFShadowMap, PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { h } from "../../client/dom";
import { createFx, Trail, type Fx } from "./client-fx";
import { buildWorld, type World } from "./client-scene";
import { SkierFigure, type SkierState } from "./client-skier";
import { createSound } from "./client-sound";
import { DT, laneOf, newSkier, speedOf, step, type Ev, type Input, type Skier } from "./physics";
import { fmtTime, MISS_PENALTY_MS, type PisteId } from "./rules";
import { buildTrack, clamp, lerp, smooth, type Track } from "./track";

export interface RaceResult {
  ms: number;
  missed: number;
  passed: number;
  gates: number;
  style: number;
  falls: number;
  kmh: number;
  combo: number;
}
/** [t ms, x cm, d cm, Richtung mrad, vx cm/s, vd cm/s, Lenkung %, Flags, Höhe cm, Sprung-Nr.] */
export type Sample = number[];
export const SAMPLE_LEN = 10;
const F_AIR = 1;
const F_TUCK = 2;
const F_BRAKE = 4;
const F_FALL = 8;
const F_DONE = 16;

/** Aufzeichnung der Bestzeit: je 5 Zahlen (x cm, d cm, Richtung mrad, Höhe cm, Flags), alle REC_STEPS Schritte */
export type Recording = number[];
const REC_STEPS = 12;
const REC_N = 5;

export interface StartOptions {
  piste: PisteId;
  seat: number;
  seats: number;
  jacket: string;
  /** Startzeit auf der Uhr dieses Geräts (Date.now()) */
  startAt: number;
  best?: { run: Recording; label: string } | null;
  /** nur für Tests: lenkt automatisch */
  pilot?: (t: Track, s: Skier) => Input;
}
export interface RaceCallbacks {
  onFinish(r: RaceResult, run: Recording): void;
  onQuit(): void;
  onSound(on: boolean): void;
  onQuality(q: number): void;
}
export interface Race {
  prepare(piste: PisteId): void;
  start(o: StartOptions): void;
  stop(): void;
  state(): "idle" | "ready" | "run" | "done";
  progress(): { d: number; time: number; missed: number };
  sample(): Sample;
  rival(id: string, name: string, jacket: string, s: Sample): void;
  dropRival(id: string): void;
  /** Rangfolge nach Strecke: IDs der Mitspieler vor mir */
  ahead(): string[];
  setSound(on: boolean): void;
  setFx(on: boolean): void;
  unlockAudio(): void;
  destroy(): void;
}

interface Rival {
  fig: SkierFigure;
  trail: Trail | null;
  s: Sample;
  x: number;
  d: number;
  a: number;
  y: number;
  steer: number;
  airT: number;
  fresh: boolean;
  best: boolean;
}

const coarse = matchMedia("(pointer: coarse)").matches;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const svg = (d: string, extra = "") => `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}><path d="${d}"/></svg>`;
function html(cls: string, inner: string, props: Record<string, unknown> = {}): HTMLElement {
  const e = h("div", { class: cls, ...props });
  e.innerHTML = inner; // nur feste Texte aus dieser Datei
  return e;
}

export function createRace(root: HTMLElement, cb: RaceCallbacks, quality: number | null): Race {
  // ---------------------------------------------------------------- Bühne
  const canvas = h("canvas", { class: "alpin-cv" });
  root.prepend(canvas);
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = NoToneMapping; // Licht ist so abgestimmt, dass Schnee gerade eben weiß wird
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const cam = new PerspectiveCamera(62, 1, 0.3, 1700);
  const sound = createSound();

  let q = quality ?? (coarse ? 1 : 2);
  let fxOn = !reduced;
  let track: Track | null = null;
  let world: World | null = null;
  let fx: Fx | null = null;
  let me: SkierFigure | null = null;
  let meJacket = "";
  let myTrail: Trail | null = null;
  const rivals = new Map<string, Rival>();

  function applyQuality(): void {
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(q >= 2 ? Math.min(dpr, 2) : q === 1 ? Math.min(dpr, 1.6) : q === 0 ? Math.min(dpr, 1.1) : 0.75);
    world?.setShadows(q >= 1, q >= 2 ? 2048 : 1024);
    fx?.setAmount((fxOn ? 1 : 0.35) * (q >= 1 ? 1 : 0.6));
    resize();
  }
  function resize(): void {
    const w = root.clientWidth;
    const hgt = root.clientHeight;
    if (!w || !hgt) return;
    renderer.setSize(w, hgt, false);
    cam.aspect = w / hgt;
    cam.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  function clearWorld(): void {
    for (const id of [...rivals.keys()]) dropRival(id);
    myTrail?.dispose();
    fx?.dispose();
    world?.dispose();
    me?.root.removeFromParent();
    myTrail = null;
    fx = null;
    world = null;
    track = null;
    renderer.renderLists.dispose();
  }

  /** Welt bauen (idempotent) und Shader vorab übersetzen */
  function prepare(piste: PisteId): void {
    if (track?.id === piste) return;
    clearWorld();
    track = buildTrack(piste);
    world = buildWorld(track);
    fx = createFx(world.scene, world.theme);
    myTrail = new Trail(world.scene, track, world.theme, 420);
    if (me) world.scene.add(me.root);
    applyQuality();
    cam.position.set(0, 20, 20);
    void renderer.compileAsync(world.scene, cam).catch(() => {});
  }

  // ---------------------------------------------------------------- HUD
  const el = (c: string, text = "") => h("div", { class: c }, text);
  const timeEl = el("alpin-time", "0:00,0");
  const subEl = el("alpin-sub");
  const placeEl = el("alpin-place-now");
  const speedEl = h("b", null, "0");
  const comboEl = el("alpin-combo");
  const popEl = el("alpin-pop");
  const countEl = el("alpin-count");
  const barEl = el("alpin-bar");
  const muteBtn = h("button", { class: "alpin-ib", type: "button", "aria-label": "Ton an/aus" });
  const quitBtn = h("button", { class: "alpin-ib", type: "button", "aria-label": "Rennen verlassen" });
  muteBtn.innerHTML = svg("M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z", 'class="snd"') + "";
  quitBtn.innerHTML = svg("M6 6l12 12M18 6L6 18");
  const steerPad = html("alpin-steer", `<span class="l">${svg("M15 5l-7 7 7 7")}</span><i></i><span class="r">${svg("M9 5l7 7-7 7")}</span>`);
  const btn = (cls: string, icon: string, label: string) => html(`alpin-tb ${cls}`, `${svg(icon)}<small>${label}</small>`);
  const tuckBtn = btn("tuck", "M5 7l7 6 7-6M5 13l7 6 7-6", "Hocke");
  const jumpBtn = btn("jump", "M12 20V5M5 12l7-7 7 7", "Sprung");
  const brakeBtn = btn("brake", "M6 6h12v12H6z", "Bremse");
  const pads = h("div", { class: "alpin-pads" }, steerPad, h("div", { class: "alpin-tbs" }, brakeBtn, jumpBtn, tuckBtn));
  const hint = html("alpin-hint", "<b>A</b><b>D</b> lenken · <b>W</b> Hocke · <b>Leertaste</b> Sprung · <b>S</b> bremsen");
  const hud = h(
    "div",
    { class: "alpin-hud" },
    h("div", { class: "alpin-pill" }, timeEl, subEl),
    placeEl,
    h("div", { class: "alpin-ibs" }, muteBtn, quitBtn),
  );
  const speedBox = h("div", { class: "alpin-speed" }, speedEl, h("small", null, "km/h"));
  const vignette = el("alpin-vig");
  const overlay = h("div", { class: "alpin-ov" }, vignette, hud, comboEl, popEl, countEl, barEl, speedBox, pads, hint);
  canvas.after(overlay);
  const touchUi = coarse || navigator.maxTouchPoints > 0;
  pads.hidden = !coarse;
  hint.hidden = coarse;

  let soundOn = true;
  const toggleSound = () => {
    setSound(!soundOn);
    cb.onSound(soundOn);
  };
  function setSound(on: boolean): void {
    soundOn = on;
    sound.set(on);
    muteBtn.classList.toggle("off", !on);
  }
  muteBtn.addEventListener("click", toggleSound);
  quitBtn.addEventListener("click", () => cb.onQuit());

  const cache = new Map<HTMLElement, string>();
  const text = (e: HTMLElement, t: string) => {
    if (cache.get(e) !== t) {
      cache.set(e, t);
      e.textContent = t;
    }
  };
  function pop(t: string, cls = ""): void {
    popEl.textContent = t;
    popEl.className = "alpin-pop";
    void popEl.offsetWidth;
    popEl.className = `alpin-pop go ${cls}`;
  }

  // Fortschrittsleiste: Punkte für alle
  const dots = new Map<string, HTMLElement>();
  function dot(id: string, color: string, mine: boolean): HTMLElement {
    let e = dots.get(id);
    if (!e) {
      e = h("i", { class: mine ? "me" : "", style: `background:${color}` });
      dots.set(id, e);
      barEl.append(e);
    }
    return e;
  }

  // ---------------------------------------------------------------- Eingabe
  const keys = new Set<string>();
  let padSteer: number | null = null;
  let padId = -1;
  const held = { tuck: false, brake: false };
  let jumpQ = false;
  const KEY: Record<string, string> = { ArrowLeft: "l", KeyA: "l", ArrowRight: "r", KeyD: "r", ArrowUp: "t", KeyW: "t", ArrowDown: "b", KeyS: "b", Space: "j" };
  const onKey = (e: KeyboardEvent) => {
    if (st === "idle" || root.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.type === "keydown" && e.code === "KeyM" && !e.repeat) return toggleSound();
    const k = KEY[e.code];
    if (!k || (st === "done" && e.code === "Space")) return;
    e.preventDefault();
    if (e.type === "keydown") {
      sound.unlock();
      if (k === "j" && !e.repeat) jumpQ = true;
      keys.add(k);
    } else keys.delete(k);
  };
  const onBlur = () => {
    keys.clear();
    held.tuck = held.brake = false;
    padSteer = null;
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", onBlur);

  const steerFrom = (e: PointerEvent) => {
    const r = steerPad.getBoundingClientRect();
    padSteer = clamp((e.clientX - (r.left + r.width / 2)) / (r.width * 0.27), -1, 1);
    steerPad.style.setProperty("--s", padSteer.toFixed(2));
  };
  const press = (e: HTMLElement, on: () => void, off: () => void) => {
    e.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      e.setPointerCapture(ev.pointerId);
      e.classList.add("on");
      sound.unlock();
      on();
    });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
      e.addEventListener(t, () => {
        e.classList.remove("on");
        off();
      });
  };
  press(tuckBtn, () => (held.tuck = true), () => (held.tuck = false));
  press(brakeBtn, () => (held.brake = true), () => (held.brake = false));
  press(jumpBtn, () => (jumpQ = true), () => {});
  // Lenken: überall in der linken Bildhälfte – der Daumen muss den Knopf nicht genau treffen
  overlay.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
    if (pads.hidden && touchUi) {
      pads.hidden = false;
      hint.hidden = true;
    }
    sound.unlock();
    if (e.clientX > root.clientWidth * 0.55 || padId >= 0) return;
    padId = e.pointerId;
    overlay.setPointerCapture(e.pointerId);
    steerPad.classList.add("on");
    steerFrom(e);
  });
  overlay.addEventListener("pointermove", (e) => {
    if (e.pointerId === padId) steerFrom(e);
  });
  const endSteer = (e: PointerEvent) => {
    if (e.pointerId !== padId) return;
    padId = -1;
    padSteer = null;
    steerPad.classList.remove("on");
    steerPad.style.setProperty("--s", "0");
  };
  overlay.addEventListener("pointerup", endSteer);
  overlay.addEventListener("pointercancel", endSteer);
  const noMenu = (e: Event) => e.preventDefault();
  root.addEventListener("contextmenu", noMenu);

  function readInput(): Input {
    const k = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
    const inp: Input = { steer: k || (padSteer ?? 0), tuck: keys.has("t") || held.tuck, brake: keys.has("b") || held.brake, jump: jumpQ };
    jumpQ = false;
    return inp;
  }

  // ---------------------------------------------------------------- Fahrt
  let st: "idle" | "ready" | "run" | "done" = "idle";
  let opt: StartOptions | null = null;
  let s: Skier | null = null;
  let prev = { x: 0, d: 0, y: 0, a: 0 };
  let startPerf = 0;
  let acc = 0;
  /** Zeit, die das Gerät nicht nachrechnen konnte – zählt trotzdem */
  let lost = 0;
  let topSpeed = 0;
  let raf = 0;
  let lastFrame = 0;
  let steps = 0;
  let rec: Recording = [];
  let lastCount = 9;
  let doneAt = 0;
  // Kamera
  const camPos = new Vector3();
  const camLook = new Vector3();
  let camYaw = 0;
  let fov = 62;
  let trauma = 0;
  let camReady = false;

  function start(o: StartOptions): void {
    prepare(o.piste);
    if (!track || !world) return;
    opt = o;
    for (const id of [...rivals.keys()]) dropRival(id);
    dots.clear();
    barEl.replaceChildren(...track.gates.map((g) => h("u", { style: `bottom:${((g.d / track!.length) * 100).toFixed(1)}%` })));
    if (!me || meJacket !== o.jacket) {
      me?.dispose();
      me = new SkierFigure(o.jacket, null);
      meJacket = o.jacket;
    }
    world.scene.add(me.root);
    world.resetRun();
    fx!.clear();
    myTrail!.clear();
    s = newSkier(track, laneOf(o.seat, o.seats));
    prev = { x: s.x, d: s.d, y: s.y, a: s.a };
    startPerf = performance.now() + (o.startAt - Date.now());
    acc = lost = topSpeed = trauma = steps = 0;
    rec = [];
    lastCount = 9;
    camReady = false;
    jumpQ = false;
    keys.clear();
    if (o.best?.run.length) addBest(o.best.run, o.best.label);
    st = "ready";
    overlay.classList.remove("done");
    hint.hidden = !pads.hidden;
    comboEl.classList.remove("on");
    countEl.className = "alpin-count";
    popEl.className = "alpin-pop";
    slow = { n: -40, sum: 0, before: 0, lock: slow.lock, tried: false };
    lastFrame = performance.now();
    resize();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  function stop(): void {
    st = "idle";
    cancelAnimationFrame(raf);
    raf = 0;
    sound.quiet();
  }

  function events(list: Ev[]): void {
    if (!s || !world || !fx || !track) return;
    const p = P.set(s.x, s.y, -s.d);
    for (const e of list) {
      switch (e.t) {
        case "gate":
          world.setGate(e.i, "hit");
          world.setNext(e.i + 1);
          sound.gate(e.combo);
          if (e.combo > 1) {
            text(comboEl, `${e.combo}× Tempo`);
            comboEl.className = "alpin-combo on" + (e.combo >= 8 ? " fire" : "");
            comboEl.style.animation = "none";
            void comboEl.offsetWidth;
            comboEl.style.animation = "";
          }
          break;
        case "miss":
          world.setGate(e.i, "miss");
          world.setNext(e.i + 1);
          sound.play("miss");
          comboEl.classList.remove("on");
          pop(`Tor verpasst  +${MISS_PENALTY_MS / 1000} s`, "bad");
          break;
        case "jump":
          sound.play("jump");
          if (e.perfect) pop("Perfekter Absprung!");
          fx.burst(p, 8, 2);
          break;
        case "land": {
          const k = clamp(e.hard / 14, 0.15, 1);
          if (e.air > 0.25) {
            sound.play("land", k);
            trauma = Math.min(1, trauma + k * 0.55);
            fx.burst(p, 12 + 30 * k, 3 + 3 * k, V.set(s.vx * 0.4, 0, -s.vd * 0.4));
          }
          if (e.perfect) {
            sound.play("perfect");
            pop(`Perfekte Landung!  +${e.style}`, "good");
          } else if (e.style > 0) pop(`${e.air.toFixed(1).replace(".", ",")} s Luft  +${e.style}`);
          break;
        }
        case "crash":
          sound.play("crash");
          trauma = 1;
          fx.burst(p, 60, 6);
          comboEl.classList.remove("on");
          pop(e.kind === "tree" ? "Baum!" : e.kind === "mast" ? "Mast!" : "Fels!", "bad");
          navigator.vibrate?.(120);
          break;
        case "snowman": {
          sound.play("puff");
          trauma = Math.min(1, trauma + 0.45);
          const o = track.obstacles[e.i]!;
          fx.burst(P2.set(o.x, track.ground(o.x, o.d) + 0.9, -o.d), 70, 5, V.set(s.vx * 0.5, 2, -s.vd * 0.5));
          world.hideSnowman(e.i);
          pop("Schneemann!");
          break;
        }
        case "bump":
          sound.play("fence");
          trauma = Math.min(1, trauma + 0.35);
          fx.burst(p, 14, 3);
          break;
        case "boost":
          sound.play("boost");
          pop("Boost!", "good");
          break;
        case "finish": {
          st = "done";
          doneAt = performance.now();
          const ms = Math.round((e.time + lost) * 1000);
          sound.play("finish");
          fx.confetti(P2.set(track.cx(track.length), track.ground(track.cx(track.length), track.length), -track.length - 8));
          overlay.classList.add("done");
          text(timeEl, fmtTime(ms));
          cb.onFinish({ ms, missed: s.missed, passed: s.passed, gates: track.gates.length, style: s.style, falls: s.falls, kmh: Math.round(topSpeed * 3.6), combo: s.maxCombo }, rec);
          break;
        }
      }
    }
  }

  const P = new Vector3();
  const P2 = new Vector3();
  const V = new Vector3();
  const N = new Vector3();
  const DIR = new Vector3();
  const LOOK = new Vector3();
  const WANT = new Vector3();
  const VEL = new Vector3();

  function normalAt(t: Track, x: number, d: number, out: Vector3): Vector3 {
    const e = 0.7;
    return out.set(t.ground(x - e, d) - t.ground(x + e, d), 2 * e, t.height(x, d + e) - t.height(x, d - e)).normalize();
  }

  // Bildrate beobachten und die Qualität anpassen
  let slow = { n: 0, sum: 0, before: 0, lock: false, tried: false };
  function watch(ms: number): void {
    if (slow.lock || st === "ready" || ms > 200) return;
    if (++slow.n <= 0) return;
    slow.sum += ms;
    if (slow.n < 80) return;
    const avg = slow.sum / slow.n;
    slow.n = -20;
    slow.sum = 0;
    if (slow.tried && avg > slow.before * 0.9) {
      // hat nichts gebracht (z. B. Stromsparmodus mit 30 Bildern/s) → wieder schön und Ruhe geben
      q++;
      slow.lock = true;
      applyQuality();
      cb.onQuality(q);
      return;
    }
    slow.tried = false;
    if (avg > 21 && q > -1) {
      q--;
      slow.before = avg;
      slow.tried = true;
      applyQuality();
      cb.onQuality(q);
    }
  }

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    if (!s || !track || !world || !fx || !me || !opt) return;
    const raw = now - lastFrame;
    lastFrame = now;
    const dt = clamp(raw / 1000, 0.001, 0.1);
    watch(raw);
    const clock = (now - startPerf) / 1000;

    // ---- Countdown
    if (st === "ready") {
      const left = Math.ceil(-clock);
      if (clock < 0 && left <= 3 && left !== lastCount) {
        lastCount = left;
        countEl.textContent = String(left);
        countEl.className = "alpin-count";
        void countEl.offsetWidth;
        countEl.className = "alpin-count go";
        sound.play("beep");
      }
      if (clock >= 0) {
        st = "run";
        acc = clock;
        countEl.textContent = "LOS!";
        countEl.className = "alpin-count";
        void countEl.offsetWidth;
        countEl.className = "alpin-count go last";
        sound.play("go");
      }
    } else acc += raw / 1000;

    // ---- Physik
    if (st !== "ready") {
      let n = 0;
      const evs: Ev[] = [];
      let inp = opt.pilot && st === "run" ? null : readInput();
      while (acc >= DT) {
        if (n++ >= 15) {
          lost += acc;
          acc = 0;
          break;
        }
        acc -= DT;
        prev.x = s.x;
        prev.d = s.d;
        prev.y = s.y;
        prev.a = s.a;
        step(track, s, inp ?? opt.pilot!(track, s), evs);
        if (inp) inp = inp.jump ? { ...inp, jump: false } : inp;
        if (st === "run" && s.finished === null && steps++ % REC_STEPS === 0)
          rec.push(Math.round(s.x * 100), Math.round(s.d * 100), Math.round(s.a * 1000), Math.round((s.y - track.height(s.x, s.d)) * 100), (s.air ? F_AIR : 0) | (s.tuck ? F_TUCK : 0) | (s.fall > 0 ? F_FALL : 0));
        if (s.d > track.length + 105) {
          s.vd *= 0.9;
          s.vx *= 0.9;
        }
      }
      // Tastendruck nicht verlieren, wenn in diesem Bild kein Schritt fällig war
      if (n === 0 && inp?.jump) jumpQ = true;
      if (evs.length) events(evs);
    }

    // ---- Zwischenbild
    const k = st === "ready" ? 0 : clamp(acc / DT, 0, 1);
    const x = lerp(prev.x, s.x, k);
    const d = lerp(prev.d, s.d, k);
    const y = lerp(prev.y, s.y, k);
    const a = lerp(prev.a, s.a, k);
    const v = speedOf(s);
    topSpeed = Math.max(topSpeed, v);
    P.set(x, y, -d);
    normalAt(track, x, d, N);
    // Geschmeidig: Boden und Ski liegen auf dem Netz der Landschaft, nicht darunter
    me.setLight(world.theme.night ? 1.7 + world.lightAt(x, d) * 0.9 : 1.1);
    me.update(dt, P, a, N, { v, steer: s.st, tuck: s.tuck, brake: s.brake && st !== "done", air: s.air, airT: s.airT, jumpNo: s.jumpNo, fall: s.fall, cheer: st === "done" && v < 7 });

    // ---- Schnee
    const carve = clamp((Math.abs(s.slip) - 0.8) / 5, 0, 1);
    const edge = clamp(Math.abs(s.st) * 0.5 + carve * 0.8, 0, 1);
    myTrail!.push(x, d, a, !s.air && s.fall <= 0, edge);
    if (!s.air && v > 5 && st !== "ready") {
      const power = s.brake && v > 5 ? 0.8 : s.onIce ? carve * 0.25 : clamp(carve * 0.9 + Math.abs(s.st) * clamp(v / 40, 0, 0.6) + s.deep * 0.6, 0, 1);
      if (power > 0.07 && Math.random() < 0.35 + power) {
        // Fontäne nach außen, weg von der Kurve
        const side = s.slip ? Math.sign(s.slip) : -Math.sign(s.st || 1);
        const rx = Math.cos(a);
        const rz = Math.sin(a);
        V.set(rx * side * (2 + power * 4) + s.vx * 0.35, 1.1 + power * 2.1, rz * side * (2 + power * 4) - s.vd * 0.35);
        P2.set(x - Math.sin(a) * 0.5 + rx * side * 0.25, y, -d + Math.cos(a) * 0.5 + rz * side * 0.25);
        fx.spray(P2, V, power);
      }
      if (s.fall > 0 && Math.random() < 0.6) fx.burst(P, 4, 2.5, V.set(s.vx * 0.3, 0.5, -s.vd * 0.3));
    }
    sound.drive(clamp(v / 42, 0, 1), s.onIce ? carve * 0.4 : carve, s.air, s.onIce);

    // ---- Mitspieler
    moveRivals(dt, clock * 1000, x, d);

    // ---- Kamera
    VEL.set(s.vx, s.vy, -s.vd);
    camera(dt, clock, x, d, y, v, now);
    DIR.set(Math.sin(a), 0, -Math.cos(a));
    DIR.y = -DIR.dot(N) / Math.max(0.3, N.y);
    DIR.normalize();
    world.update(now / 1000, cam, P, DIR, d);
    const fast = clamp((v - 23) / 15, 0, 1);
    const px = (renderer.domElement.height * 0.5) / Math.tan((cam.fov * Math.PI) / 360);
    fx.update(dt, now / 1000, cam, VEL, fxOn && st === "run" ? Math.min(1, fast + (s.boost > 0 ? 0.5 : 0)) : 0, px);

    renderer.render(world.scene, cam);
    if (now - lastHud > 90) {
      lastHud = now;
      updateHud(clock, v, d);
    }
  }
  let lastHud = 0;

  function camera(dt: number, clock: number, x: number, d: number, y: number, v: number, now: number): void {
    const t = track!;
    const portrait = cam.aspect < 0.8;
    const boost = s!.boost > 0 ? 1 : 0;
    // Blick folgt der Bewegungsrichtung, nicht den Ski (ruhiger beim Driften)
    const dir = v > 2 ? Math.atan2(s!.vx, s!.vd) : t.slope(d);
    const ahead = Math.atan2(t.cx(d + 24) - t.cx(d), 24);
    const wantYaw = dir * 0.6 + ahead * 0.4;
    if (!camReady) camYaw = wantYaw;
    camYaw += (wantYaw - camYaw) * (1 - Math.exp(-dt * 4.2));

    const dist = (portrait ? 7.4 : 6.3) + v * 0.035 - (s!.tuck ? 0.5 : 0);
    const hgt = (portrait ? 3.3 : 2.5) - (s!.tuck ? 0.35 : 0);
    const bx = Math.sin(camYaw);
    const bd = Math.cos(camYaw);
    const cx = x - bx * dist;
    const cd = d - bd * dist;
    WANT.set(cx, Math.max(y + hgt + (t.ground(cx, cd) - t.ground(x, d)) * 0.55, t.ground(cx, cd) + 1.5), -cd);
    const lx = x + bx * 9;
    const ld = d + bd * 9;
    LOOK.set(lx, lerp(y, t.ground(lx, ld), 0.7) + (portrait ? 1.5 : 1.25), -ld);

    if (st === "done") {
      // Siegerrunde: Kamera kreist um den Fahrer
      const q2 = smooth((now - doneAt - 900) / 2200);
      const an = 0.9 + (now - doneAt) / 5200;
      const ox = x + Math.sin(an) * 5.6;
      const od = d + Math.cos(an) * 5.6;
      WANT.lerp(P2.set(ox, Math.max(y + 1.9, t.ground(ox, od) + 1.1), -od), q2);
      LOOK.lerp(P2.set(x, y + 1.05, -d), q2);
    }
    if (!camReady) {
      camPos.copy(WANT);
      camLook.copy(LOOK);
      camReady = true;
    }
    if (st === "ready") {
      // Kameraflug: von der Piste zurück hinter den Fahrer
      const q3 = 1 - smooth((clock + 6.2) / 4.6);
      if (q3 > 0) {
        const fd = 8 + 150 * q3;
        const fx2 = t.cx(fd) + Math.sin(q3 * 2.6) * 11;
        P2.set(fx2, t.ground(fx2, fd) + 4 + 17 * Math.sin(q3 * 2.4), -fd);
        const w = smooth(q3 * 3.2);
        WANT.lerp(P2, w);
        LOOK.lerp(P2.set(t.cx(4), t.ground(t.cx(4), 4) + 2.2, -4), w);
      }
      camPos.copy(WANT);
      camLook.copy(LOOK);
    } else {
      camPos.x += (WANT.x - camPos.x) * (1 - Math.exp(-dt * 14));
      camPos.z += (WANT.z - camPos.z) * (1 - Math.exp(-dt * 22));
      camPos.y += (WANT.y - camPos.y) * (1 - Math.exp(-dt * 11));
      camLook.x += (LOOK.x - camLook.x) * (1 - Math.exp(-dt * 10));
      camLook.z += (LOOK.z - camLook.z) * (1 - Math.exp(-dt * 22));
      camLook.y += (LOOK.y - camLook.y) * (1 - Math.exp(-dt * 8));
    }
    cam.position.copy(camPos);
    trauma = Math.max(0, trauma - dt * 1.7);
    if (fxOn) {
      const rumble = clamp((v - 26) / 16, 0, 1) * (s!.air ? 0.2 : 1) * 0.018;
      const sh = trauma * trauma * 0.42 + rumble;
      const w = now / 1000;
      cam.position.x += Math.sin(w * 41) * sh;
      cam.position.y += Math.sin(w * 53 + 1) * sh * 0.8;
    }
    cam.lookAt(camLook);
    if (fxOn && st === "run") cam.rotateZ(-s!.st * 0.045 * clamp(v / 25, 0, 1));
    const wantFov = (portrait ? 71 : 58) + clamp((v - 12) / 30, 0, 1) * (portrait ? 11 : 15) + boost * 7;
    fov += (wantFov - fov) * (1 - Math.exp(-dt * 3.5));
    if (Math.abs(cam.fov - fov) > 0.02) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  function updateHud(clock: number, v: number, d: number): void {
    const t = track!;
    if (st === "run") {
      const ms = Math.max(0, clock * 1000);
      text(timeEl, fmtTime(ms).slice(0, -1));
    } else if (st === "ready") text(timeEl, "0:00,0");
    text(subEl, `Tor ${s!.passed}/${t.gates.length}${s!.missed ? ` · +${(s!.missed * MISS_PENALTY_MS) / 1000} s` : ""}`);
    if (clock > 5) hint.hidden = true;
    text(speedEl, String(Math.round(v * 3.6)));
    speedBox.classList.toggle("fast", s!.boost > 0 || v > 33);
    vignette.style.opacity = fxOn && st === "run" ? (clamp((v - 24) / 18, 0, 1) * 0.8).toFixed(2) : "0";
    dot("", meJacket, true).style.bottom = `${clamp(d / t.length, 0, 1) * 100}%`;
    let live = 0;
    for (const [id, r] of rivals) {
      dot(id, r.fig.material.userData.jacket as string, false).style.bottom = `${clamp(r.d / t.length, 0, 1) * 100}%`;
      if (!r.best) live++;
    }
    if (live) text(placeEl, `${ahead().length + 1}./${live + 1}`);
    placeEl.hidden = !live;
  }

  // ---------------------------------------------------------------- Mitspieler
  function addRival(id: string, name: string, jacket: string, best: boolean, smp: Sample): Rival {
    const fig = new SkierFigure(jacket, { name });
    fig.material.userData.jacket = jacket;
    world!.scene.add(fig.root);
    const r: Rival = { fig, trail: best ? null : new Trail(world!.scene, track!, world!.theme, 120), s: smp, x: smp[1]! / 100, d: smp[2]! / 100, a: smp[3]! / 1000, y: 0, steer: 0, airT: 0, fresh: true, best };
    rivals.set(id, r);
    return r;
  }
  let bestRun: Recording = [];
  function addBest(run: Recording, label: string): void {
    bestRun = run;
    addRival("best", label, "#f2f4f8", true, [0, run[0]!, run[1]!, 0, 0, 0, 0, 0, 0, 1]);
  }
  function dropRival(id: string): void {
    const r = rivals.get(id);
    if (!r) return;
    r.fig.dispose();
    r.trail?.dispose();
    rivals.delete(id);
    dots.get(id)?.remove();
    dots.delete(id);
  }
  function moveRivals(dt: number, clockMs: number, mx: number, md: number): void {
    const t = track!;
    for (const r of rivals.values()) {
      const m = r.s;
      let flags = m[7]!;
      let hgt = m[8]! / 100;
      let v: number;
      if (r.best) {
        // Aufzeichnung abspielen
        const f = clamp(clockMs / 1000 / (REC_STEPS * DT), 0, bestRun.length / REC_N - 1.001);
        const i = Math.floor(f);
        const u = f - i;
        const g = (c: number) => lerp(bestRun[i * REC_N + c]!, bestRun[(i + 1) * REC_N + c]!, u);
        const na = g(2) / 1000;
        r.steer += (clamp(((na - r.a) / dt) * 0.9, -1, 1) - r.steer) * Math.min(1, dt * 6);
        r.x = g(0) / 100;
        r.d = g(1) / 100;
        r.a = na;
        hgt = g(3) / 100;
        flags = bestRun[i * REC_N + 4]!;
        v = ((bestRun[(i + 1) * REC_N + 1]! - bestRun[i * REC_N + 1]!) / 100) / (REC_STEPS * DT);
      } else {
        const vx = m[4]! / 100;
        const vd = m[5]! / 100;
        v = Math.hypot(vx, vd);
        // vorausrechnen: Wo ist er JETZT (beide Uhren laufen ab dem gemeinsamen Start)?
        const age = clamp((clockMs - m[0]!) / 1000, 0, flags & F_DONE ? 0.3 : 0.9);
        const tx = m[1]! / 100 + vx * age;
        const td = m[2]! / 100 + vd * age;
        if (r.fresh || Math.abs(td - r.d) > 60) {
          r.x = tx;
          r.d = td;
          r.fresh = false;
        } else {
          const c = 1 - Math.exp(-dt * 7);
          const go = age < 0.9 ? 1 : 0;
          r.x += vx * dt * go + (tx - r.x - vx * dt * go) * c;
          r.d += vd * dt * go + (td - r.d - vd * dt * go) * c;
        }
        r.a += (m[3]! / 1000 - r.a) * (1 - Math.exp(-dt * 9));
        r.steer += (m[6]! / 100 - r.steer) * (1 - Math.exp(-dt * 9));
      }
      const air = !!(flags & F_AIR);
      r.airT = air ? r.airT + dt : 0;
      const ground = t.height(r.x, r.d);
      r.y = air ? r.y + (hgt - r.y) * (1 - Math.exp(-dt * 9)) : r.y * Math.exp(-dt * 14);
      P2.set(r.x, ground + Math.max(0, r.y), -r.d);
      normalAt(t, r.x, r.d, V);
      const state: SkierState = { v, steer: r.steer, tuck: !!(flags & F_TUCK), brake: !!(flags & F_BRAKE), air, airT: r.airT, jumpNo: m[9]! || 1, fall: flags & F_FALL ? 0.8 : 0, cheer: !!(flags & F_DONE) && v < 7 };
      const cd = P2.distanceTo(cam.position);
      const far = Math.abs(r.d - md) > 420;
      r.fig.root.visible = !far;
      if (far) continue;
      r.fig.update(dt, P2, r.a, V, state, cd);
      r.fig.setLight(world!.theme.night ? 1.1 + world!.lightAt(r.x, r.d) * 0.8 : 1.1);
      // direkt vor der Linse bzw. im eigenen Fahrer: ausblenden
      const same = Math.hypot(r.x - mx, r.d - md);
      r.fig.setOpacity((r.best ? 0.4 : 0.62) * smooth((cd - 2) / 4) * (0.35 + 0.65 * smooth(same / 1.6)));
      r.trail?.push(r.x, r.d, r.a, !air && v > 1, Math.abs(r.steer) * 0.7);
    }
  }
  function ahead(): string[] {
    if (!s) return [];
    const mine = st === "done" ? track!.length : s.d;
    return [...rivals].filter(([, r]) => !r.best && Math.min(r.d, track!.length) > mine).map(([id]) => id);
  }

  const lostCtx = (e: Event) => e.preventDefault(); // Three.js stellt den Kontext selbst wieder her
  canvas.addEventListener("webglcontextlost", lostCtx);

  return {
    prepare,
    start,
    stop,
    state: () => st,
    progress: () => ({ d: s?.d ?? 0, time: Math.max(0, performance.now() - startPerf), missed: s?.missed ?? 0 }),
    sample() {
      if (!s || !track) return new Array<number>(SAMPLE_LEN).fill(0);
      const clock = st === "ready" ? 0 : performance.now() - startPerf;
      const flags = (s.air ? F_AIR : 0) | (s.tuck ? F_TUCK : 0) | (s.brake ? F_BRAKE : 0) | (s.fall > 0 ? F_FALL : 0) | (st === "done" ? F_DONE : 0);
      return [clock, s.x * 100, s.d * 100, s.a * 1000, s.vx * 100, s.vd * 100, s.st * 100, flags, Math.max(0, s.y - track.height(s.x, s.d)) * 100, s.jumpNo].map(Math.round);
    },
    rival(id, name, jacket, smp) {
      if (!world || !track || st === "idle") return;
      const r = rivals.get(id);
      if (!r) addRival(id, name, jacket, false, smp);
      else if (smp[0]! >= r.s[0]!) r.s = smp;
    },
    dropRival,
    ahead,
    setSound,
    setFx(on) {
      fxOn = on;
      applyQuality();
    },
    unlockAudio: () => sound.unlock(),
    destroy() {
      stop();
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      root.removeEventListener("contextmenu", noMenu);
      canvas.removeEventListener("webglcontextlost", lostCtx);
      clearWorld();
      me?.dispose();
      sound.destroy();
      renderer.dispose();
      renderer.forceContextLoss(); // Grafikspeicher sofort freigeben
      canvas.remove();
      overlay.remove();
    },
  };
}
