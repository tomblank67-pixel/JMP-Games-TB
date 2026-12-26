/**
 * „Fuchs im Anflug“ – Spiel-UI.
 *
 * Eine 3D-Bühne (client-scene.ts) für alles: in der Vorbereitung/zwischen den Runden als Bild auf der
 * Seite, im Flug bildschirmfüllend. Der Browser rechnet die Flugbahn mit logic.ts selbst weiter
 * (Bots, Treffer), der Server schickt nur bei Tastendrücken neue Stände.
 * Eigener Druck wirkt sofort (Vorhersage) und wird vom Server bestätigt oder korrigiert.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { currentTheme, isCalm } from "../../client/theme";
import { Sfx } from "./client-sound";
import { Scene } from "./client-scene";
import { COOL, GRACE, PERFECT, advance, alive, cloneFlight, newFlight, press, type BotLevel, type Flight, type Tempo } from "./logic";
import { GOALS, type Config, type Move, type View } from "./server";

const SEAT_VAR = ["--fun-1", "--fun-5", "--fun-3", "--fun-6"];
const LEVEL: Record<BotLevel, string> = { easy: "Leicht", normal: "Mittel", hard: "Schwer" };
const TEMPO: Record<Tempo, string> = { slow: "Gemütlich", normal: "Normal", turbo: "Turbo" };

const CSS = `
.fuchs { display: grid; gap: var(--space-4); }
.fuchs-slot { position: relative; height: min(78vw, 400px); border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow); background: var(--sky); }
.fuchs-stage { position: absolute; inset: 0; overflow: hidden; background: var(--sky); user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.fuchs-stage.full { position: fixed; z-index: 30; touch-action: none; }
.fuchs-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.fuchs-hud { position: absolute; inset: 0; pointer-events: none; color: white; display: none; }
.fuchs-stage.full .fuchs-hud { display: block; }
.fuchs-top { position: absolute; top: calc(env(safe-area-inset-top) + 10px); left: calc(env(safe-area-inset-left) + 12px); right: calc(env(safe-area-inset-right) + 12px); display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
.fuchs-pill { background: rgb(0 0 0 / 0.42); border-radius: 999px; padding: 0 16px; min-height: 48px; display: flex; align-items: center; gap: 8px; font-weight: 700; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.fuchs-btns { display: flex; gap: 8px; }
.fuchs-ib { pointer-events: auto; width: 48px; height: 48px; border: 0; border-radius: 50%; background: rgb(0 0 0 / 0.42); color: white; font-size: 20px; cursor: pointer; touch-action: manipulation; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.fuchs-ib:focus-visible { outline: 3px solid var(--fun-3); outline-offset: 2px; }
.fuchs-tag { position: absolute; left: 0; top: 0; will-change: transform; display: flex; flex-direction: column; align-items: center; background: rgb(0 0 0 / 0.5); border-radius: 12px; padding: 3px 10px 4px; font-size: 13px; line-height: 1.25; font-weight: 700; white-space: nowrap; border-bottom: 3px solid var(--c); }
.fuchs-tag span { max-width: 96px; overflow: hidden; text-overflow: ellipsis; }
.fuchs-tag small { font-size: 12px; letter-spacing: 1px; }
.fuchs-tag.out { opacity: 0.6; }
.fuchs-tag.me { background: color-mix(in srgb, var(--c) 45%, black); }
.fuchs-hit { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 18px); width: min(300px, 74vw); height: 84px; margin-left: calc(min(300px, 74vw) / -2); border: 0; border-radius: 28px; pointer-events: auto; cursor: pointer; touch-action: none; font: inherit; font-weight: 900; font-size: 26px; letter-spacing: 1px; color: color-mix(in srgb, var(--c) 22%, black); background: linear-gradient(color-mix(in srgb, var(--c) 72%, white), var(--c)); box-shadow: 0 9px 0 color-mix(in srgb, var(--c) 58%, black), 0 16px 26px rgb(0 0 0 / 0.35), inset 0 3px 0 rgb(255 255 255 / 0.5); }
.fuchs-hit small { display: block; font-size: 12px; font-weight: 700; letter-spacing: 0; opacity: 0.75; }
.fuchs-hit.down { transform: translateY(7px); box-shadow: 0 2px 0 color-mix(in srgb, var(--c) 58%, black), 0 6px 12px rgb(0 0 0 / 0.35), inset 0 3px 0 rgb(255 255 255 / 0.5); }
.fuchs-hit.cool { filter: saturate(0.4) brightness(0.85); }
.fuchs-watch { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 30px); transform: translateX(-50%); }
.fuchs-pop { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 128px); transform: translateX(-50%); font-weight: 900; font-size: 34px; white-space: nowrap; opacity: 0; text-shadow: 0 3px 0 rgb(0 0 0 / 0.45), 0 0 16px rgb(0 0 0 / 0.4); }
.fuchs-pop.go { animation: fuchs-pop 0.95s ease-out; }
.fuchs-big { position: absolute; left: 0; right: 0; top: 13%; text-align: center; font-weight: 900; font-size: 92px; line-height: 1; opacity: 0; text-shadow: 0 5px 0 rgb(0 0 0 / 0.5), 0 0 8px rgb(0 0 0 / 0.45), 0 0 34px rgb(0 0 0 / 0.5); }
.fuchs-big.text { font-size: clamp(30px, 9vw, 58px); padding: 0 16px; }
.fuchs-big.go { animation: fuchs-big 0.95s ease-out both; }
.fuchs-big.stay { opacity: 1; }
.fuchs-seats, .fuchs-opts { display: grid; gap: var(--space-2); }
.fuchs-seat { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: var(--space-3); align-items: center; min-height: var(--tap); padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); font-weight: 600; }
.fuchs-seat i { width: 16px; height: 16px; border-radius: 50%; background: var(--c); }
.fuchs-seat span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fuchs-seat.me { outline: 2px solid var(--accent); }
.fuchs-opt { display: grid; gap: var(--space-1); }
.fuchs-seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: var(--space-1); }
.fuchs-seg button { min-height: var(--tap); border: 2px solid transparent; border-radius: var(--radius); background: var(--surface-2); color: var(--text); font: inherit; font-weight: 600; font-size: 0.92rem; padding: 0 4px; cursor: pointer; touch-action: manipulation; }
.fuchs-seg button[aria-pressed="true"] { border-color: var(--accent); background: var(--surface); }
.fuchs-seg button:disabled { opacity: 0.45; cursor: default; }
@keyframes fuchs-pop { 0% { opacity: 0; transform: translate(-50%, 16px) scale(0.6); } 20% { opacity: 1; transform: translate(-50%, 0) scale(1.15); } 35% { transform: translate(-50%, 0) scale(1); } 75% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -26px) scale(1); } }
@keyframes fuchs-big { 0% { opacity: 0; transform: scale(1.8); } 25% { opacity: 1; transform: scale(1); } 75% { opacity: 1; } 100% { opacity: 0; transform: scale(0.85); } }
@media (max-height: 480px) { .fuchs-hit { height: 60px; font-size: 20px; } .fuchs-pop { bottom: 92px; font-size: 26px; } .fuchs-big { font-size: 64px; } }
@media (prefers-reduced-motion: reduce) { .fuchs-pop.go, .fuchs-big.go { animation-timing-function: steps(1, start); } }
`;

export default defineClient<View, Move>((root, api) => {
  injectStyle("fuchs", CSS);
  const sfx = new Sfx();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  let view: View | null = null;
  let you = "";
  let over = false;
  /** Serverzeit − eigene Uhr. Größter gemessener Wert = Nachricht mit dem kürzesten Netzweg. */
  let offset = -Infinity;
  /** Flug, den dieser Browser gerade zeigt (läuft dem Serverstand voraus) */
  let flight: Flight | null = null;
  let flightKey = "";
  let demo: Flight | null = null;
  /** Eigene Drücker, die der Server noch nicht bestätigt hat */
  let pending: { n: number; at: number; sent: number }[] = [];
  const seen = new Set<string>();
  let small = false; // Spieler hat das Vollbild verkleinert
  let lastBeep = 99;
  let ended = "";
  let raf = 0;
  let lastFrame = 0;

  // ---------------------------------------------------------------- DOM

  const canvas = h("canvas", { "aria-label": "Hof-Insel mit Windmühle, um die der Fuchs fliegt" });
  const roundEl = h("div", { class: "fuchs-pill" });
  const soundBtn = h("button", { class: "fuchs-ib", type: "button", onclick: () => { sfx.toggle(); paintSound(); } });
  const sizeBtn = h("button", { class: "fuchs-ib", type: "button", "aria-label": "Verkleinern", title: "Verkleinern", onclick: () => { small = true; layout(); render(); } }, "✕");
  const tags = [0, 1, 2, 3].map((i) => {
    const name = h("span"), hens = h("small");
    const el = h("div", { class: "fuchs-tag", style: `--c:var(${SEAT_VAR[i]})` }, name, hens);
    return { el, name, hens, text: "" };
  });
  const hitBtn = h("button", { class: "fuchs-hit", type: "button" }, "WIPPE!", h("small", null, "tippen oder Leertaste"));
  const watchEl = h("div", { class: "fuchs-pill fuchs-watch", hidden: true }, "Du schaust zu 👀");
  const popEl = h("div", { class: "fuchs-pop", role: "status" });
  const bigEl = h("div", { class: "fuchs-big", "aria-live": "polite" });
  const hud = h("div", { class: "fuchs-hud" }, tags.map((t) => t.el), h("div", { class: "fuchs-top" }, roundEl, h("div", { class: "fuchs-btns" }, soundBtn, sizeBtn)), bigEl, popEl, watchEl, hitBtn);
  const stage = h("div", { class: "fuchs-stage" }, canvas, hud);
  const slot = h("div", { class: "fuchs-slot" });
  const panel = h("div", { class: "stack" });
  root.append(h("div", { class: "fuchs" }, slot, panel));
  slot.append(stage);

  let scene: Scene | null = null;
  try {
    scene = new Scene(canvas);
  } catch (e) {
    console.error("fuchs: 3D", e);
    replace(stage, h("p", { class: "center", style: "padding:var(--space-5)" }, "Dein Browser zeigt hier kein 3D (WebGL 2). Bitte aktualisiere ihn oder schalte die Grafik-Beschleunigung ein."));
  }

  function paintSound(): void {
    soundBtn.textContent = sfx.on ? "🔊" : "🔇";
    soundBtn.setAttribute("aria-label", sfx.on ? "Ton aus" : "Ton an");
  }
  paintSound();

  const now = () => Date.now() + offset;
  const isHost = () => !!view && view.hostId === you;
  const flying = () => !!view && view.phase === "fly" && !over;
  const full = () => flying() && !small && !!scene;

  /** Bühne ins Vollbild (an body, damit keine Karte sie einsperrt) oder zurück auf die Seite */
  function layout(): void {
    const f = full();
    if (stage.classList.contains("full") !== f) {
      stage.classList.toggle("full", f);
      (f ? document.body : slot).append(stage);
    }
    resize();
  }
  function resize(): void {
    const r = stage.getBoundingClientRect();
    scene?.resize(r.width, r.height);
  }

  const restart = (el: HTMLElement, cls: string) => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  };
  function pop(text: string, color: string): void {
    popEl.textContent = text;
    popEl.style.color = `color-mix(in srgb, var(${color}) 70%, white)`;
    restart(popEl, "go");
  }
  function big(text: string, stay = false): void {
    bigEl.textContent = text;
    bigEl.classList.toggle("text", text.length > 2);
    bigEl.classList.toggle("stay", stay);
    if (!stay) restart(bigEl, "go");
    else bigEl.classList.remove("go");
  }

  // ---------------------------------------------------------------- Eingabe

  function hitLever(): void {
    sfx.unlock();
    const v = view;
    if (!v || !flight || !flying() || v.mySeat === null) return;
    const seat = v.mySeat;
    const at = now();
    if (at < flight.seg.t0 && flight.seg.n === 0) return; // Countdown
    advance(flight, at, grace);
    const n = flight.seg.n;
    if (!press(flight, seat, at)) return;
    pending.push({ n, at, sent: Date.now() });
    api.sendMove({ type: "press", at });
    effects();
  }
  const down = (e: PointerEvent) => {
    if (!full() || (e.target as HTMLElement).closest(".fuchs-ib")) return;
    e.preventDefault();
    hitBtn.classList.add("down");
    hitLever();
  };
  const upAny = () => hitBtn.classList.remove("down");
  const key = (e: KeyboardEvent) => {
    if ((e.code !== "Space" && e.code !== "Enter") || !full()) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest("input, textarea, .modal, .fuchs-ib") && t !== document.body) return;
    e.preventDefault();
    if (e.repeat) return;
    hitBtn.classList.add("down");
    hitLever();
  };
  const unlock = () => sfx.unlock();
  stage.addEventListener("pointerdown", down);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("pointerup", upAny);
  window.addEventListener("pointercancel", upAny);
  window.addEventListener("keydown", key);
  window.addEventListener("keyup", upAny);
  window.addEventListener("pointerdown", unlock);

  // ---------------------------------------------------------------- Flug: Vorhersage + Effekte

  /** Eigener Platz: Verpasst steht sofort fest. Andere: etwas länger warten als der Server. */
  const grace = (seat: number) => (seat === view?.mySeat ? 0 : GRACE + 90);

  /** Serverstand übernehmen und bis jetzt weiterrechnen (inkl. eigener, noch unbestätigter Drücker) */
  function adopt(v: View): void {
    if (!v.flight) return;
    const f = cloneFlight(v.flight);
    const k = `${v.round}:${f.seed}`;
    pending = pending.filter((p) => p.n >= f.seg.n && Date.now() - p.sent < 2500 && k === flightKey);
    for (const p of pending) {
      advance(f, p.at, grace);
      if (f.seg.n <= p.n && v.mySeat !== null) press(f, v.mySeat, p.at);
    }
    advance(f, now(), grace);
    if (k !== flightKey) {
      flightKey = k;
      pending = [];
      seen.clear();
      lastBeep = 99;
      ended = "";
      small = false;
      for (const e of f.events) seen.add(e.key);
      scene?.reset(f);
      bigEl.classList.remove("stay", "go");
      popEl.classList.remove("go");
    }
    flight = f;
  }

  function effects(): void {
    const f = flight;
    if (!f || !view) return;
    for (const e of f.events) {
      if (seen.has(e.key)) continue;
      // Eigenes „zu früh“ kann beim Server um 1 ms anders gerundet sein
      if (e.type === "whiff" && [...seen].some((s) => s.startsWith(`whiff:${e.seat}:`) && Math.abs(Number(s.split(":")[2]) - e.at) < COOL)) continue;
      seen.add(e.key);
      const mine = e.seat === view.mySeat;
      scene?.event(e, mine);
      if (e.type === "flip") {
        sfx.flip(e.q, mine);
        if (mine) {
          navigator.vibrate?.(e.q === 2 ? [18, 30, 18] : 18);
          if (e.q === 2) pop(f.seg.turn ? "PERFEKT! ↩︎" : "PERFEKT! 🌀", "--fun-3");
          else if (e.q === 1) pop("Gut!", "--fun-4");
          else pop(e.dt < 0 ? "Streifer – etwas später!" : "Streifer – etwas früher!", "--fun-2");
        }
      } else if (e.type === "whiff") {
        if (mine) {
          sfx.whiff();
          if (e.dt < -PERFECT && e.dt > -900) pop("Zu früh!", "--fun-5");
          else pop("Daneben!", "--fun-5");
        }
      } else if (e.type === "hit") {
        sfx.hit(mine);
        if (mine) {
          navigator.vibrate?.(120);
          pop("Huhn stibitzt! 🪶", "--fun-1");
        }
      } else if (e.type === "egg") {
        sfx.egg();
        if (mine) pop("Goldei-Huhn ist zurück! 🥚", "--fun-3");
      } else if (e.type === "out") {
        if (mine && f.winner === null) big("Stall leer!");
        else if (f.winner === null) big(`${view.seats[e.seat].name} ist raus`);
      }
    }
    if (f.winner !== null && ended !== flightKey) {
      ended = flightKey;
      const mine = f.winner === view.mySeat;
      big(mine ? "Runde gewonnen! 🎉" : `${view.seats[f.winner].name} gewinnt die Runde`, true);
      if (mine) sfx.win();
      else sfx.lose();
    }
  }

  /** Vorführung in der Vorbereitung: vier Bots */
  function demoFlight(t: number): Flight {
    if (!demo || (demo.winner !== null && t > demo.overAt + 5000)) {
      demo = newFlight(["bot", "bot", "bot", "bot"], Math.floor(Math.random() * 1e9), "normal", "hard", t + 200);
      seen.clear();
      scene?.reset(demo);
    }
    advance(demo, t);
    for (const e of demo.events) {
      if (seen.has(e.key)) continue;
      seen.add(e.key);
      scene?.event(e, false);
    }
    return demo;
  }

  function hudFrame(f: Flight, t: number): void {
    const v = view!;
    const left = Math.ceil((f.seg.t0 - t) / 1000);
    if (f.seg.n === 0 && left !== lastBeep && left <= 3 && left >= 0) {
      lastBeep = left;
      if (left > 0) big(String(left));
      else big("Achtung, Fuchs!");
      sfx.beep(left === 0);
    }
    const me = v.mySeat;
    const playing = me !== null && alive(f, me);
    hitBtn.hidden = !playing || f.winner !== null;
    watchEl.hidden = playing || f.winner !== null;
    if (me !== null) hitBtn.classList.toggle("cool", t < f.cool[me] && f.seg.n > 0);
    tags.forEach((g, i) => {
      const seat = v.seats[i];
      g.el.hidden = seat.kind === "empty";
      if (g.el.hidden) return;
      const txt = `${i === me ? "Du" : seat.name}|${"🐔".repeat(f.hens[i]) || "leer"}${v.wins[i] ? ` ${"★".repeat(v.wins[i])}` : ""}`;
      if (txt !== g.text) {
        g.text = txt;
        [g.name.textContent, g.hens.textContent] = txt.split("|");
        g.el.classList.toggle("out", f.hens[i] === 0);
        g.el.classList.toggle("me", i === me);
      }
      // Eigenes Schild seitlich neben den Hof, die anderen über ihre Hühner
      const [x, y] = scene!.project(i, i === me ? [-1.9, 0.2, 6.6] : [0, 1.75, 5.7]);
      const w = g.el.offsetWidth / 2 + 6;
      g.el.style.transform = `translate(${Math.max(w, Math.min(scene!.w - w, x)).toFixed(1)}px, ${Math.max(66, y).toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  function frame(ts: number): void {
    raf = requestAnimationFrame(frame);
    if (!scene || !view || document.hidden) return;
    const f = full();
    // Auf der Seite genügen 30 Bilder/s (Akku)
    if (!f && ts - lastFrame < 30) return;
    if (!f) {
      const r = slot.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
    }
    const dt = lastFrame ? (ts - lastFrame) / 1000 : 0.016;
    lastFrame = ts;
    const t = now();
    scene.calm = isCalm() || reduced.matches;
    scene.night = currentTheme() === "night";
    let show: Flight | null;
    if (view.phase === "fly" || (flight && view.phase !== "prep")) {
      show = flight;
      if (show && flying()) {
        advance(show, t, grace);
        effects();
      }
    } else show = demoFlight(t);
    // Seitenbild: nicht als „langsames Gerät“ zählen, nur weil wir absichtlich drosseln
    scene.frame({ flight: show, seat: view.mySeat, full: f }, t, f ? dt : Math.min(dt, 0.025));
    sfx.engine(scene.engine.h, scene.engine.speed, f && !!show && show.winner === null && t > show.seg.t0);
    if (f && show) hudFrame(show, t);
  }

  // ---------------------------------------------------------------- Seite (Vorbereitung, Zwischenstand)

  const set = (config: Partial<Config>) => api.sendMove({ type: "config", config });
  function option<T extends string | number>(label: string, value: T, all: [T, string, boolean?][], pick: (v: T) => void): HTMLElement {
    return h("div", { class: "fuchs-opt", role: "group", "aria-label": label },
      h("span", { class: "label" }, label),
      h("div", { class: "fuchs-seg" }, all.map(([v, text, off]) => h("button", { type: "button", "aria-pressed": String(v === value), disabled: !isHost() || !!off, onclick: () => pick(v) }, text))));
  }

  function seatRows(right: (i: number) => string): HTMLElement {
    const v = view!;
    return h("div", { class: "fuchs-seats" }, v.seats.map((s, i) => (s.kind === "empty" ? null : h("div", { class: `fuchs-seat${i === v.mySeat ? " me" : ""}`, style: `--c:var(${SEAT_VAR[i]})` }, h("i"), h("span", null, s.name), h("b", null, right(i))))));
  }

  function render(): void {
    const v = view;
    if (!v) return;
    if (full()) return replace(panel);
    if (v.phase === "prep") {
      const humans = v.seats.filter((s) => s.kind === "human").length;
      const ready = v.ready.includes(you);
      const c = v.config;
      replace(panel,
        h("section", { class: "card stack" },
          h("h2", { class: "h2" }, "Wer verteidigt die Hühner?"),
          seatRows((i) => (v.seats[i].kind === "bot" ? `🤖 ${LEVEL[c.level]}` : v.seats[i].id === v.hostId ? "Host" : v.ready.includes(v.seats[i].id!) ? "✅ bereit" : "…")),
          isHost()
            ? h("button", { class: "btn btn-primary btn-lg", type: "button", disabled: humans + c.bots < 2, onclick: () => { sfx.unlock(); api.sendMove({ type: "go" }); } }, "🦊 Losfliegen")
            : h("button", { class: `btn btn-lg${ready ? "" : " btn-primary"}`, type: "button", onclick: () => { sfx.unlock(); api.sendMove({ type: "ready", ready: !ready }); } }, ready ? "✅ Bereit – warte auf den Host" : "Ich bin bereit"),
        ),
        h("section", { class: "card stack" },
          h("h2", { class: "h2" }, isHost() ? "Einstellungen" : "Einstellungen (Host)"),
          h("div", { class: "fuchs-opts" },
            humans < 4 ? option("Bots", c.bots, [0, 1, 2, 3].filter((n) => n <= 4 - humans).map((n) => [n, n ? `${n} 🤖` : "Keine", humans + n < 2]), (bots) => set({ bots })) : null,
            c.bots ? option("Bot-Stärke", c.level, (Object.keys(LEVEL) as BotLevel[]).map((k) => [k, LEVEL[k]]), (level) => set({ level })) : null,
            option("Tempo", c.tempo, (Object.keys(TEMPO) as Tempo[]).map((k) => [k, TEMPO[k]]), (tempo) => set({ tempo })),
            option("Rundensiege zum Gewinnen", c.goal, GOALS.map((n) => [n, String(n)]), (goal) => set({ goal }))),
          h("p", { class: "muted small" }, "Drück die Wippe, wenn der Ring auf deiner Pfanne klein wird und weiß aufleuchtet. Drei perfekte Treffer (Goldeier) holen ein Huhn zurück.")));
    } else if (v.phase === "fly" && !over) {
      replace(panel, h("section", { class: "card stack" },
        h("p", { class: "center" }, "Die Runde läuft weiter!"),
        h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => { small = false; layout(); render(); } }, "Zurück ins Spiel")));
    } else {
      const w = v.flight?.winner ?? null;
      replace(panel, h("section", { class: "card stack" },
        h("h2", { class: "h2" }, v.phase === "board" && w !== null ? `🐔 Runde ${v.round} geht an ${v.seats[w].name}` : "Endstand"),
        seatRows((i) => "★".repeat(v.wins[i]) + "☆".repeat(Math.max(0, v.config.goal - v.wins[i]))),
        v.phase === "board"
          ? isHost()
            ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "next" }) }, "Nächste Runde")
            : h("p", { class: "muted center" }, "Gleich geht es weiter …")
          : null));
    }
  }

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  raf = requestAnimationFrame(frame);
  let panelKey = "";

  return {
    update(s) {
      view = s.view;
      you = s.you;
      over = s.phase === "finished";
      // Langsam vergessen, falls die Handy-Uhr nachgestellt wird
      const o = view.now - Date.now();
      offset = o > offset || offset - o > 3000 ? o : offset - (offset - o) * 0.02;
      if (view.mySeat !== null) hitBtn.style.setProperty("--c", `var(${SEAT_VAR[view.mySeat]})`);
      if (view.phase === "prep") {
        flight = null;
        flightKey = "";
      } else {
        demo = null;
        adopt(view);
        effects();
      }
      roundEl.textContent = `🦊 Runde ${view.round}`;
      layout();
      // Seite nur neu bauen, wenn sich etwas Sichtbares geändert hat (nicht bei jedem Tastendruck)
      const k = JSON.stringify([view.phase, over, small, view.config, view.ready, view.seats, view.wins, view.round, view.hostId]);
      if (k !== panelKey) {
        panelKey = k;
        render();
      }
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointerup", upAny);
      window.removeEventListener("pointercancel", upAny);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", upAny);
      window.removeEventListener("pointerdown", unlock);
      sfx.close();
      scene?.destroy();
      stage.remove();
    },
  };
});
