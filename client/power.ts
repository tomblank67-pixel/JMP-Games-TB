/**
 * Akku sparen – alles Zentrale an einer Stelle. Spiele müssen dafür fast nichts tun.
 *
 * 1. Ruhezustand: Wer IDLE_MS lang nichts tippt und keinen neuen Spielstand bekommt, dessen
 *    Endlos-Animationen werden angehalten (<html data-idle> für die Szene, Web Animations für
 *    alles andere). Die nächste Berührung oder Server-Nachricht weckt alles wieder auf.
 * 2. Endlos-Animationen in CSS (Pulsieren, Wellen, Fahnen …) laufen nicht mit 60–120 Bildern/s,
 *    sondern mit DECO_FPS. Einmalige Animationen und schnelle Effekte (< 1 s) bleiben unberührt.
 * 3. `frameLoop()` ersetzt requestAnimationFrame-Schleifen in Canvas-Spielen: höchstens ~60 Bilder/s
 *    (auch auf 120-Hz-Displays) und weniger, wenn gerade nichts passiert.
 * 4. `audioWake()` legt den Audio-Ausgang schlafen, wenn länger kein Ton kam.
 */

const IDLE_MS = 20_000;
/** Mit „Akku sparen“ (html[data-calm]) früher zur Ruhe kommen */
const IDLE_CALM_MS = 6_000;
/** So lange nach einer Eingabe/Nachricht zeichnet frameLoop mit voller Bildrate */
const HOT_MS = 800;
const DECO_FPS = 15;
const FULL_FPS = 60;
/** Diese Deko steuert allein das CSS (styles.css: Schritt-Takt, html[data-idle], html[data-calm]) */
const CSS_ONLY = ".scene, .brand-mt, .coming-soon, .waiting";

let lastActive = performance.now();
let lastHot = lastActive;
let idle = false;
let idleTimer = 0;
const kicks = new Set<() => void>();

// ------------------------------------------------------------ Ruhezustand

/**
 * Es ist etwas passiert (Eingabe oder neuer Spielstand) → aufwachen.
 * `hot = false` (Echtzeit-Relay): nur wach bleiben, ohne die Bildrate hochzusetzen.
 */
export function activity(hot = true): void {
  lastActive = performance.now();
  if (idle) setIdle(false);
  if (!hot) return;
  lastHot = lastActive;
  for (const kick of kicks) kick();
}

export function isIdle(): boolean {
  return idle;
}

function setIdle(on: boolean): void {
  idle = on;
  const root = document.documentElement;
  if (on) root.dataset.idle = "1";
  else {
    delete root.dataset.idle;
    armIdle();
  }
  syncDeco();
}

function armIdle(): void {
  clearTimeout(idleTimer);
  const limit = document.documentElement.dataset.calm ? IDLE_CALM_MS : IDLE_MS;
  const left = lastActive + limit - performance.now();
  // Nicht bei jeder Berührung neu stellen: beim Ablauf nachsehen, ob inzwischen etwas war
  if (left <= 0) setIdle(true);
  else idleTimer = window.setTimeout(armIdle, left + 50);
}

// ------------------------------------------------------------ Endlos-Animationen (CSS)

/** Gedrosselt: angehalten und von Hand weitergestellt */
const deco = new Set<Animation>();
/** Schnelle Endlos-Animationen: laufen normal, im Ruhezustand angehalten */
const fast = new Set<Animation>();
let decoTimer = 0;
let decoLast = 0;

function adopt(el: Element): void {
  if (el.closest(CSS_ONLY)) return;
  for (const a of el.getAnimations({ subtree: true })) {
    if (a.playState !== "running" || (a.effect as KeyframeEffect | null)?.target !== el) continue;
    const t = a.effect!.getComputedTiming();
    if (t.iterations !== Infinity) continue;
    if (Number(t.duration) < 1000) {
      fast.add(a);
      if (idle) a.pause();
    } else {
      a.pause();
      deco.add(a);
    }
  }
  syncDeco();
}

function decoTick(): void {
  const now = performance.now();
  const dt = Math.min(250, now - decoLast);
  decoLast = now;
  for (const a of deco) {
    if (a.playState !== "paused") deco.delete(a); // Element weg oder Klasse geändert
    else a.currentTime = Number(a.currentTime ?? 0) + dt;
  }
  syncDeco();
}

function syncDeco(): void {
  for (const a of fast) {
    if (a.playState === "idle") fast.delete(a);
    else if (idle && a.playState === "running") a.pause();
    else if (!idle && a.playState === "paused") a.play();
  }
  const run = deco.size > 0 && !idle && !document.hidden;
  if (run && !decoTimer) {
    decoLast = performance.now();
    decoTimer = window.setInterval(decoTick, 1000 / DECO_FPS);
  } else if (!run && decoTimer) {
    clearInterval(decoTimer);
    decoTimer = 0;
  }
}

/** Einmal beim Start aufrufen (client/main.ts). */
export function initPower(): void {
  const on = () => activity();
  for (const type of ["pointerdown", "pointermove", "touchmove", "wheel", "keydown", "scroll"]) {
    window.addEventListener(type, on, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? syncDeco() : (activity(), syncDeco())));
  if ("getAnimations" in Element.prototype) {
    document.addEventListener("animationstart", (e) => e.target instanceof Element && adopt(e.target), true);
  }
  armIdle();
}

// ------------------------------------------------------------ Zeichen-Schleife für Canvas-Spiele

/**
 * Ruft `draw(now)` immer wieder auf – so oft, wie `fps()` es gerade verlangt (max. ~60).
 * Kurz nach Eingaben und neuen Spielständen wird immer mit voller Rate gezeichnet.
 * Im unsichtbaren Tab ruht die Schleife (wie requestAnimationFrame). Liefert eine Stopp-Funktion.
 */
export function frameLoop(draw: (now: number) => void, fps: () => number = () => FULL_FPS): () => void {
  let raf = 0;
  let timer = 0;
  let last = -1e9;
  let stopped = false;
  const rate = () => (performance.now() - lastHot < HOT_MS ? FULL_FPS : Math.max(1, Math.min(FULL_FPS, fps())));
  const frame = (now: number) => {
    raf = 0;
    if (stopped) return;
    // 0,62 statt 1: 60/90 Hz zeichnen jedes Bild, 120/144 Hz gleichmäßig jedes zweite
    if (now - last < (1000 / FULL_FPS) * 0.62) return void (raf = requestAnimationFrame(frame));
    last = now;
    try {
      draw(now);
    } finally {
      plan();
    }
  };
  const plan = () => {
    if (stopped) return;
    const f = rate();
    if (f >= 50) raf = requestAnimationFrame(frame);
    else
      timer = window.setTimeout(() => {
        timer = 0;
        raf = requestAnimationFrame(frame);
      }, 1000 / f - 12);
  };
  const kick = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    raf = requestAnimationFrame(frame);
  };
  kicks.add(kick);
  raf = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    kicks.delete(kick);
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
}

// ------------------------------------------------------------ Ton

/** Ein laufender AudioContext hält den Audio-Chip wach, auch wenn nichts zu hören ist. */
const AUDIO_SLEEP_MS = 20_000;
/** So lange darf das Aufwecken dauern; danach gilt der Ton als gesperrt */
const AUDIO_WAKE_MS = 1_500;
const audio = new WeakMap<AudioContext, { used: number; timer: number; asleep: boolean; wokeAt: number }>();

/**
 * Vor jedem Ton (und beim Entsperren per Tippen) aufrufen. Liefert true, wenn Töne geplant werden dürfen.
 * Legt sich der Ausgang schlafen, weckt ihn der nächste Ton wieder – die Uhr des AudioContext steht
 * solange, deshalb geht kein Ton verloren.
 * `unlock`: aus einer Nutzer-Geste heraus, startet auch einen vom Browser gesperrten Ausgang.
 */
export function audioWake(ctx: AudioContext, unlock = false): boolean {
  const now = performance.now();
  let s = audio.get(ctx);
  if (!s) audio.set(ctx, (s = { used: now, timer: 0, asleep: false, wokeAt: -1e9 }));
  s.used = now;
  if (ctx.state !== "running" && (unlock || s.asleep)) {
    if (s.asleep) s.wokeAt = now;
    s.asleep = false;
    void ctx.resume().catch(() => undefined);
  }
  if (!s.timer) {
    const st = s;
    const check = () => {
      st.timer = 0;
      if (ctx.state === "closed") return;
      const left = st.used + AUDIO_SLEEP_MS - performance.now();
      if (left > 0) st.timer = window.setTimeout(check, left + 50);
      else if (ctx.state === "running") {
        st.asleep = true;
        void ctx.suspend().catch(() => undefined);
      }
    };
    s.timer = window.setTimeout(check, AUDIO_SLEEP_MS);
  }
  return ctx.state === "running" || now - s.wokeAt < AUDIO_WAKE_MS;
}
