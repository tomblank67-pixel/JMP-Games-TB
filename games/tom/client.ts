/**
 * „Schlag den Tom“ – Client-UI.
 *
 * Phasen (aus der View):
 *   prep → Foto wählen/zuschneiden, Rundenzeit, „Los“ (Host)
 *   run  → Countdown, Spielfeld 3×3, HUD mit Punkten, Zeit und Live-Ranking
 *   done → Siegerehrung (Podium + Statistik)
 *
 * Die UI reagiert sofort auf Taps (Animation, Sound, Vibration); ob ein Treffer
 * zählt, entscheidet allein der Server – der Punktestand kommt immer von ihm.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import { Sfx } from "./client-sound";
import {
  COLS,
  DURATIONS,
  HOLES,
  MAX_PHOTO_CHARS,
  MAX_TAPS_PER_SEC,
  PHOTO_SIZE,
  POINTS,
  accuracy,
  type Kind,
  type Spawn,
} from "./rules";
import type { Move, PlayerStats, View } from "./server";
import { frameLoop } from "../../client/power";

const DEFAULT_PHOTO = "/tom/tom.svg";
const HIT_HOLD_MS = 420;
const OUCH = ["Autsch!", "Au!", "Hey!", "Grrr!", "Aua!"];

const CSS = `
html.tom-active, body.tom-active { overscroll-behavior: none; }
.tom { display: grid; gap: var(--space-3); user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.tom button { touch-action: manipulation; }

/* ---------- Vorbereitung */
.tom-prep-photo { display: grid; justify-items: center; gap: var(--space-2); }
.tom-avatar { width: min(52vw, 200px); aspect-ratio: 1; border-radius: 50%; overflow: hidden;
  background: var(--sky); border: 5px solid var(--fun-2); box-shadow: var(--shadow); }
.tom-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tom-durations { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.tom-durations .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.tom-legend { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); text-align: center; }
.tom-legend > div { display: grid; justify-items: center; gap: var(--space-1); }
.tom-legend .tom-face { width: 56px; position: relative; }
.tom-legend strong { font-size: 1.1rem; }
.tom-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

/* ---------- Zuschneiden */
.tom-crop { display: grid; gap: var(--space-3); justify-items: center; }
.tom-crop canvas { width: min(72vw, 300px); aspect-ratio: 1; border-radius: var(--radius);
  touch-action: none; background: var(--surface-2); cursor: grab; }
.tom-crop input[type=range] { width: 100%; accent-color: var(--accent); }

/* ---------- HUD */
.tom-hud { display: grid; grid-template-columns: auto 1fr auto auto; gap: var(--space-3);
  align-items: center; padding: var(--space-2) var(--space-3); }
.tom-score { font-size: 2rem; font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; min-width: 2.5ch; }
.tom-score small { display: block; font-size: .7rem; font-weight: 600; color: var(--muted); }
.tom-time { display: grid; gap: var(--space-1); }
.tom-time-text { font-weight: 800; font-variant-numeric: tabular-nums; }
.tom-bar { height: .6rem; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.tom-bar > span { display: block; height: 100%; background: var(--success); transform-origin: left; }
.tom-bar.low > span { background: var(--danger); }
.tom-combo { font-weight: 900; color: var(--warning); min-width: 3ch; text-align: center; }
.tom-sound { width: var(--tap); height: var(--tap); border-radius: 50%; border: 1px solid var(--border);
  background: var(--surface-2); font-size: 1.2rem; }
.tom-rank { display: flex; gap: var(--space-2); overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.tom-rank::-webkit-scrollbar { display: none; }
.tom-rank .chip { white-space: nowrap; flex: none; }
.tom-rank .chip.me { background: var(--accent); color: var(--on-accent); }

/* ---------- Spielfeld (Jahrmarkt-Bude) */
.tom-stage { position: relative; width: min(100%, calc((100dvh - 16rem) * .9)); min-width: min(100%, 300px);
  margin: 0 auto; border-radius: var(--radius-lg); background: var(--ground);
  border: 6px solid var(--fun-2); box-shadow: var(--shadow); overflow: hidden; touch-action: none; }
.tom-awning { height: 26px; background: repeating-linear-gradient(90deg, var(--fun-1) 0 28px, var(--surface) 28px 56px);
  -webkit-mask: radial-gradient(circle at 14px 100%, transparent 9px, #000 10px) 0 0 / 28px 100%;
          mask: radial-gradient(circle at 14px 100%, transparent 9px, #000 10px) 0 0 / 28px 100%; }
.tom-board { display: grid; grid-template-columns: repeat(${COLS}, 1fr); gap: var(--space-2);
  padding: var(--space-2) var(--space-3) var(--space-4); }
.tom-cell { position: relative; aspect-ratio: 1; cursor: pointer; }
.tom-hole { position: absolute; left: 6%; width: 88%; bottom: 6%; height: 28%; border-radius: 50%;
  background: radial-gradient(ellipse at 50% 35%, color-mix(in srgb, var(--text) 70%, var(--ground-edge)), var(--text) 70%);
  box-shadow: 0 3px 0 var(--ground-edge), inset 0 6px 10px var(--text); }
.tom-pit { position: absolute; left: 0; right: 0; top: -14%; bottom: 20%; overflow: hidden; pointer-events: none; }
.tom-mole { position: absolute; left: 10%; right: 10%; bottom: 0; display: grid; justify-items: center;
  transform: translateY(135%); transition: transform .14s ease-in; will-change: transform; }
.tom-mole.up { transform: translateY(0); transition: transform .11s cubic-bezier(.2,1.4,.5,1); }
.tom-face { position: relative; width: 86%; aspect-ratio: 1; border-radius: 50%; overflow: visible; z-index: 1; }
.tom-face > .tom-ring { position: absolute; inset: 0; border-radius: 50%; overflow: hidden;
  background: var(--sky); border: 3px solid var(--surface); box-shadow: 0 3px 8px var(--ground-edge); }
.tom-face img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
.tom-red { position: absolute; inset: 0; border-radius: 50%; opacity: 0; pointer-events: none;
  background: radial-gradient(circle at 50% 45%, var(--fun-1), var(--danger));
  mix-blend-mode: multiply; transition: opacity .08s; }
.tom-body { width: 100%; height: 26%; margin-top: -14%; border-radius: 45% 45% 0 0;
  background: var(--text); box-shadow: inset 0 4px 0 color-mix(in srgb, var(--surface) 15%, var(--text)); }
.tom-acc { position: absolute; left: 50%; top: -22%; transform: translateX(-50%); font-size: 1.6rem;
  line-height: 1; display: none; z-index: 2; }
.tom-sign { position: absolute; right: -8%; bottom: -6%; font-size: 1.3rem; display: none; z-index: 2; }
.tom-fx { position: absolute; inset: 0; pointer-events: none; z-index: 3; }
.tom-mole:not(.up) .tom-fx { visibility: hidden; }
.tom-fx > span { position: absolute; font-size: 1.2rem; opacity: 0; }
.tom-fx .a1 { right: -10%; top: -6%; }
.tom-fx .a2 { left: -8%; top: 10%; }
.tom-fx .say { left: 50%; top: -30%; transform: translateX(-50%); font-size: .8rem; font-weight: 900;
  background: var(--surface); color: var(--danger); border-radius: 999px; padding: 1px 8px; white-space: nowrap; }

/* Gold-Tom: Krone + Leuchten */
.tom-mole[data-kind=gold] .tom-acc { display: block; }
.tom-mole[data-kind=gold] .tom-ring { border-color: var(--fun-3); box-shadow: 0 0 0 4px var(--fun-3), 0 0 22px var(--fun-3); }
.tom-mole[data-kind=gold] .tom-face::after { content: ""; position: absolute; inset: -12%; border-radius: 50%;
  background: radial-gradient(circle, transparent 55%, var(--fun-3) 70%, transparent 75%);
  animation: tom-glow .5s ease-in-out infinite alternate; pointer-events: none; }
/* Bomben-Tom: Helm + Warnschild + roter Warnring */
.tom-mole[data-kind=bomb] .tom-acc, .tom-mole[data-kind=bomb] .tom-sign { display: block; }
.tom-mole[data-kind=bomb] .tom-ring { border: 4px dashed var(--danger); }
.tom-mole[data-kind=bomb] .tom-body { background: repeating-linear-gradient(135deg, var(--warning) 0 10px, var(--text) 10px 20px); }

/* Getroffen: rot vor Wut, gestaucht, 💢 */
.tom-mole.hit .tom-red { opacity: .72; }
.tom-mole.hit .tom-face { animation: tom-squash .42s ease-out; }
.tom-mole.hit .tom-fx > span { animation: tom-pop .42s ease-out forwards; }
.tom-mole.hit .tom-fx .a2 { animation-delay: .06s; }

@keyframes tom-glow { from { opacity: .35; transform: scale(.96); } to { opacity: 1; transform: scale(1.04); } }
@keyframes tom-squash {
  0% { transform: scale(1.18, .7); } 30% { transform: scale(.92, 1.08) rotate(-6deg); }
  60% { transform: scale(1.03, .97) rotate(5deg); } 100% { transform: none; } }
@keyframes tom-pop { 0% { opacity: 0; transform: scale(.4); } 40% { opacity: 1; transform: scale(1.25); }
  100% { opacity: 1; transform: scale(1) translateY(-4px); } }
.tom-fx .say { --x: -50%; }
.tom-mole.hit .tom-fx .say { animation-name: tom-say; }
@keyframes tom-say { 0% { opacity: 0; transform: translate(-50%, 6px) scale(.5); }
  40% { opacity: 1; transform: translate(-50%, 0) scale(1.1); } 100% { opacity: 1; transform: translate(-50%, -4px); } }

.tom-pop { position: absolute; left: 50%; top: 20%; font-size: 1.7rem; font-weight: 900; pointer-events: none;
  color: var(--surface); -webkit-text-stroke: 1.5px var(--text); paint-order: stroke fill; z-index: 5; }
.tom-pop.good { color: var(--fun-4); } .tom-pop.gold { color: var(--fun-3); } .tom-pop.bad { color: var(--fun-1); }
.tom-spark { position: absolute; left: 50%; top: 40%; width: 8px; height: 8px; border-radius: 50%;
  pointer-events: none; z-index: 4; }
.tom-hammer { position: absolute; right: -4%; top: -6%; font-size: 2.2rem; pointer-events: none; opacity: 0;
  z-index: 6; transform-origin: 80% 80%; }

/* Countdown */
.tom-count { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; z-index: 10;
  background: color-mix(in srgb, var(--text) 35%, transparent); opacity: 0; transition: opacity .2s; }
.tom-count.show { opacity: 1; }
.tom-count span { font-size: 5rem; font-weight: 900; color: var(--surface); -webkit-text-stroke: 3px var(--text);
  paint-order: stroke fill; }

/* ---------- Siegerehrung */
.tom-podium { display: grid; grid-template-columns: repeat(3, 1fr); align-items: end; gap: var(--space-2); text-align: center; }
.tom-step { display: grid; gap: var(--space-1); justify-items: center; }
.tom-step .tom-block { width: 100%; border-radius: var(--radius) var(--radius) 0 0; display: grid; place-items: center;
  font-size: 1.6rem; font-weight: 900; color: var(--surface); }
.tom-step.p1 .tom-block { height: 6.5rem; background: var(--fun-3); color: var(--text); }
.tom-step.p2 .tom-block { height: 4.5rem; background: var(--fun-5); }
.tom-step.p3 .tom-block { height: 3.2rem; background: var(--fun-2); }
.tom-step .name { font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.tom-table { width: 100%; border-collapse: collapse; font-size: .9rem; font-variant-numeric: tabular-nums; }
.tom-table th, .tom-table td { padding: var(--space-1) 2px; text-align: right; }
.tom-table th:nth-child(2), .tom-table td:nth-child(2) { text-align: left; max-width: 6.5rem; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.tom-table tr.me td { font-weight: 800; color: var(--accent); }
.tom-table thead th { color: var(--muted); font-weight: 600; }

@media (prefers-reduced-motion: reduce) {
  .tom-mole, .tom-mole.up { transition: none; }
  .tom-mole.hit .tom-face, .tom-mole[data-kind=gold] .tom-face::after { animation: none; }
}
`;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Hole {
  cell: HTMLElement;
  mole: HTMLElement;
  img: HTMLImageElement;
  acc: HTMLElement;
  say: HTMLElement;
  hammer: HTMLElement;
  spawn: number;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("tom", CSS);
  document.documentElement.classList.add("tom-active");
  document.body.classList.add("tom-active");

  const sfx = new Sfx();
  let state: GameUIState<View> | null = null;
  let shownPhase = "";
  let clockOffset = -Infinity; // Serverzeit − lokale Zeit (bester = größter Messwert)
  const serverNow = () => Date.now() + (Number.isFinite(clockOffset) ? clockOffset : 0);
  const known = new Map<number, Spawn>();
  const localHits = new Map<number, number>(); // Spawn-ID → lokaler Treffer-Zeitpunkt (Serverzeit)
  const myTaps: number[] = [];
  let stopLoop = () => {};
  let lastCount = "";
  let fanfareFor = 0;

  const container = h("div", { class: "tom" });
  root.append(container);
  const nameOf = (id: string, players: PublicPlayer[]) => players.find((p) => p.id === id)?.name ?? "?";
  const photoSrc = (v: View) => (v.photo ? api.assetUrl(v.photo) : DEFAULT_PHOTO);

  /** Gesicht (Kreis mit Foto, Rot-Overlay, Krone/Helm) – fürs Spielfeld und die Legende */
  function faceEl(src: string, kind: Kind = "normal") {
    const img = h("img", { src, alt: "", draggable: "false" });
    img.onerror = () => {
      if (!img.src.endsWith(DEFAULT_PHOTO)) img.src = DEFAULT_PHOTO;
    };
    const acc = h("span", { class: "tom-acc" }, kind === "bomb" ? "🪖" : "👑");
    const say = h("span", { class: "say" }, "Autsch!");
    const face = h(
      "div",
      { class: "tom-face" },
      h("div", { class: "tom-ring" }, img, h("div", { class: "tom-red" })),
      acc,
      h("span", { class: "tom-sign" }, "⚠️"),
      h("div", { class: "tom-fx" }, h("span", { class: "a1" }, "💢"), h("span", { class: "a2" }, "💢"), say),
    );
    return { face, img, acc, say };
  }

  // ================================================================ Vorbereitung

  const legendImgs: HTMLImageElement[] = [];
  const prep = (() => {
    const avatarImg = h("img", { src: DEFAULT_PHOTO, alt: "Foto von Tom" });
    avatarImg.onerror = () => {
      if (!avatarImg.src.endsWith(DEFAULT_PHOTO)) avatarImg.src = DEFAULT_PHOTO;
    };
    const photoInfo = h("p", { class: "muted small center" });
    const fileCam = h("input", { type: "file", accept: "image/*", capture: "user", class: "tom-file" });
    const fileGal = h("input", { type: "file", accept: "image/*", class: "tom-file" });
    const onFile = (input: HTMLInputElement) => () => {
      const f = input.files?.[0];
      input.value = "";
      if (f) openCropper(f);
    };
    fileCam.addEventListener("change", onFile(fileCam));
    fileGal.addEventListener("change", onFile(fileGal));
    const resetBtn = h(
      "button",
      { class: "btn btn-ghost", type: "button", onclick: () => api.sendMove({ type: "photo", data: null }) },
      "↺ Standard-Tom",
    );
    const durBtns = DURATIONS.map((s) =>
      h(
        "button",
        { class: "btn", type: "button", "aria-pressed": "false", onclick: () => api.sendMove({ type: "duration", seconds: s }) },
        `${s} s`,
      ),
    );
    const goBtn = h(
      "button",
      {
        class: "btn btn-primary btn-lg",
        type: "button",
        onclick: () => {
          sfx.unlock();
          api.sendMove({ type: "go" });
        },
      },
      "🔨 Los geht's!",
    );
    const waitText = h("p", { class: "muted center" });
    const legend = h(
      "div",
      { class: "tom-legend" },
      ([
        ["normal", "+1", "Tom"],
        ["gold", "+3", "Gold-Tom (schnell!)"],
        ["bomb", "−2", "Helm-Tom: Finger weg!"],
      ] as [Kind, string, string][]).map(([kind, pts, label]) => {
        const f = faceEl(DEFAULT_PHOTO, kind);
        const wrap = h("div", { class: "tom-mole up", "data-kind": kind, style: "position:static;transform:none" }, f.face);
        legendImgs.push(f.img);
        return h("div", null, wrap, h("strong", null, pts), h("span", { class: "small muted" }, label));
      }),
    );
    const el = h(
      "div",
      { class: "stack" },
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2 center" }, "Wer ist Tom?"),
        h("div", { class: "tom-prep-photo" }, h("div", { class: "tom-avatar" }, avatarImg), photoInfo),
        h(
          "div",
          { class: "btn-row" },
          h("button", { class: "btn btn-primary", type: "button", onclick: () => fileCam.click() }, "📷 Kamera"),
          h("button", { class: "btn", type: "button", onclick: () => fileGal.click() }, "🖼️ Galerie"),
        ),
        resetBtn,
        fileCam,
        fileGal,
      ),
      h("section", { class: "card stack" }, h("p", { class: "label" }, "Rundenzeit"), h("div", { class: "tom-durations" }, durBtns)),
      h("section", { class: "card stack" }, h("p", { class: "label" }, "So geht's: Tipp auf Tom!"), legend),
      goBtn,
      waitText,
    );

    function update(s: GameUIState<View>) {
      const v = s.view;
      const src = photoSrc(v);
      if (avatarImg.getAttribute("src") !== src) avatarImg.src = src;
      for (const img of legendImgs) if (img.getAttribute("src") !== src) img.src = src;
      photoInfo.textContent = v.photo ? `Foto von ${nameOf(v.photoBy ?? "", s.players)}` : "Standard-Tom – lade ein eigenes Foto hoch!";
      resetBtn.hidden = !v.photo;
      const host = v.hostId === s.you;
      durBtns.forEach((b, i) => {
        b.setAttribute("aria-pressed", String(DURATIONS[i] === v.duration));
        b.disabled = !host;
      });
      goBtn.hidden = !host;
      waitText.textContent = host
        ? "Jeder darf ein Foto hochladen – du startest."
        : `Warte, bis ${nameOf(v.hostId ?? "", s.players)} startet …`;
    }
    return { el, update };
  })();

  /** Bild laden → Zuschneide-Dialog (Kreis, Ziehen + Zoomen) → komprimiert an den Server */
  async function openCropper(file: File) {
    if (!file.type.startsWith("image/")) return api.toast("Das ist kein Bild");
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      img.src = url;
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      return api.toast("Bild konnte nicht geladen werden");
    }
    URL.revokeObjectURL(url);

    const S = 600; // interne Canvas-Größe
    const canvas = h("canvas", { width: S, height: S });
    const g = canvas.getContext("2d")!;
    const cover = Math.max(S / img.naturalWidth, S / img.naturalHeight);
    let zoom = 1;
    let ox = 0;
    let oy = 0;
    const clamp = () => {
      const w = img.naturalWidth * cover * zoom;
      const hh = img.naturalHeight * cover * zoom;
      ox = Math.max(-(w - S) / 2, Math.min((w - S) / 2, ox));
      oy = Math.max(-(hh - S) / 2, Math.min((hh - S) / 2, oy));
    };
    const drawTo = (ctx: CanvasRenderingContext2D, size: number) => {
      const k = size / S;
      const sc = cover * zoom * k;
      const w = img.naturalWidth * sc;
      const hh = img.naturalHeight * sc;
      ctx.drawImage(img, size / 2 - w / 2 + ox * k, size / 2 - hh / 2 + oy * k, w, hh);
    };
    const css = getComputedStyle(document.documentElement);
    const draw = () => {
      clamp();
      g.clearRect(0, 0, S, S);
      drawTo(g, S);
      // Alles außerhalb des Kreises abdunkeln
      g.save();
      g.fillStyle = css.getPropertyValue("--text").trim() || "black";
      g.globalAlpha = 0.55;
      g.beginPath();
      g.rect(0, 0, S, S);
      g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2, true);
      g.fill("evenodd");
      g.restore();
      g.strokeStyle = css.getPropertyValue("--surface").trim() || "white";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
      g.stroke();
    };

    const range = h("input", { type: "range", min: "1", max: "4", step: "0.01", value: "1", "aria-label": "Zoom" });
    range.addEventListener("input", () => {
      zoom = Number(range.value);
      draw();
    });

    // Ziehen (1 Finger) und Pinch-Zoom (2 Finger)
    const pts = new Map<number, { x: number; y: number }>();
    let pinch0 = 0;
    let zoom0 = 1;
    const toCanvas = () => S / canvas.getBoundingClientRect().width;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        zoom0 = zoom;
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pts.set(e.pointerId, cur);
      if (pts.size === 1) {
        ox += (cur.x - prev.x) * toCanvas();
        oy += (cur.y - prev.y) * toCanvas();
      } else if (pts.size === 2 && pinch0 > 0) {
        const [a, b] = [...pts.values()];
        zoom = Math.max(1, Math.min(4, (zoom0 * Math.hypot(a.x - b.x, a.y - b.y)) / pinch0));
        range.value = String(zoom);
      }
      draw();
    });
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      pinch0 = 0;
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        zoom = Math.max(1, Math.min(4, zoom * (e.deltaY < 0 ? 1.08 : 0.92)));
        range.value = String(zoom);
        draw();
      },
      { passive: false },
    );

    const accept = () => {
      const out = h("canvas", { width: PHOTO_SIZE, height: PHOTO_SIZE });
      const og = out.getContext("2d")!;
      og.fillStyle = css.getPropertyValue("--sky").trim() || "white"; // JPEG kennt keine Transparenz
      og.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
      drawTo(og, PHOTO_SIZE);
      const data = compress(out);
      if (!data) return api.toast("Bild ist zu groß – versuch ein anderes");
      api.sendMove({ type: "photo", data });
      close();
      api.toast("Foto ist für alle da 📸");
    };
    const close = modal(
      h(
        "div",
        { class: "tom-crop" },
        h("h2", { class: "h2" }, "Gesicht in den Kreis"),
        canvas,
        h("p", { class: "muted small center" }, "Ziehen zum Verschieben, zwei Finger oder Regler zum Zoomen."),
        range,
        h(
          "div",
          { class: "btn-row" },
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
          h("button", { class: "btn btn-primary", type: "button", onclick: accept }, "Übernehmen"),
        ),
      ),
    );
    draw();
  }

  /** WebP (Fallback JPEG), Qualität so weit senken, bis es in eine Nachricht passt */
  function compress(c: HTMLCanvasElement): string | null {
    const webp = c.toDataURL("image/webp", 0.8).startsWith("data:image/webp");
    const type = webp ? "image/webp" : "image/jpeg";
    for (const q of [0.85, 0.75, 0.65, 0.5, 0.4, 0.3]) {
      const d = c.toDataURL(type, q);
      if (d.length <= MAX_PHOTO_CHARS - 200) return d;
    }
    return null;
  }

  // ================================================================ Spiel

  const scoreEl = h("div", { class: "tom-score" }, "0");
  const timeText = h("span", { class: "tom-time-text" }, "");
  const barFill = h("span");
  const bar = h("div", { class: "tom-bar" }, barFill);
  const comboEl = h("div", { class: "tom-combo", "aria-label": "Kombo" });
  const soundBtn = h(
    "button",
    {
      class: "tom-sound",
      type: "button",
      "aria-label": "Ton an/aus",
      onclick: () => (soundBtn.textContent = sfx.toggle() ? "🔊" : "🔇"),
    },
    sfx.enabled ? "🔊" : "🔇",
  );
  const rankEl = h("div", { class: "tom-rank", "aria-label": "Live-Ranking" });
  const countNum = h("span");
  const countEl = h("div", { class: "tom-count", "aria-hidden": "true" }, countNum);
  const board = h("div", { class: "tom-board" });
  const stage = h("div", { class: "tom-stage" }, h("div", { class: "tom-awning" }), board, countEl);
  const holes: Hole[] = [];
  for (let i = 0; i < HOLES; i++) {
    const f = faceEl(DEFAULT_PHOTO);
    const mole = h("div", { class: "tom-mole", "data-kind": "normal" }, f.face, h("div", { class: "tom-body" }));
    const hammer = h("span", { class: "tom-hammer" }, "🔨");
    const cell = h(
      "div",
      { class: "tom-cell", role: "button", "aria-label": `Loch ${i + 1}` },
      h("div", { class: "tom-hole" }),
      h("div", { class: "tom-pit" }, mole),
      hammer,
    );
    cell.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      tap(i);
    });
    holes.push({ cell, mole, img: f.img, acc: f.acc, say: f.say, hammer, spawn: -1 });
    board.append(cell);
  }
  const playEl = h(
    "div",
    { class: "stack" },
    h(
      "section",
      { class: "card stack", style: "padding: var(--space-2) var(--space-3)" },
      h(
        "div",
        { class: "tom-hud", style: "padding:0" },
        h("div", { class: "tom-score-wrap" }, scoreEl),
        h("div", { class: "tom-time" }, timeText, bar),
        comboEl,
        soundBtn,
      ),
      rankEl,
    ),
    stage,
  );

  /** Aktiver Tom in einem Loch zur Serverzeit t */
  function activeIn(hole: number, t: number): Spawn | null {
    for (const s of known.values()) {
      if (s.hole !== hole) continue;
      const hitAt = localHits.get(s.id);
      const until = hitAt !== undefined ? Math.min(s.at + s.dur, hitAt) + HIT_HOLD_MS : s.at + s.dur;
      if (t >= s.at && t < until) return s;
    }
    return null;
  }

  function tap(i: number) {
    sfx.unlock();
    const v = state?.view;
    if (!v || v.phase !== "run" || state?.phase !== "playing") return;
    const t = serverNow();
    if (t < v.startAt - 100 || t > v.endAt) return;
    // Lokales Tempolimit (der Server prüft das auch) – Dauerfeuer hilft nicht
    const now = performance.now();
    while (myTaps.length && now - myTaps[0] > 1000) myTaps.shift();
    if (myTaps.length >= MAX_TAPS_PER_SEC - 1) return;
    myTaps.push(now);

    const hole = holes[i];
    swingHammer(hole);
    const s = activeIn(i, t);
    if (s && !localHits.has(s.id) && !v.myHits.includes(s.id)) {
      localHits.set(s.id, t);
      api.sendMove({ type: "hit", spawn: s.id });
      feedback(hole, s.kind);
    } else if (!s) {
      api.sendMove({ type: "miss" });
      sfx.miss();
    }
  }

  function swingHammer(hole: Hole) {
    if (reducedMotion()) return;
    hole.hammer.animate(
      [
        { opacity: 1, transform: "rotate(-50deg)" },
        { opacity: 1, transform: "rotate(25deg)", offset: 0.4 },
        { opacity: 0, transform: "rotate(10deg)" },
      ],
      { duration: 260, easing: "ease-out" },
    );
  }

  function feedback(hole: Hole, kind: Kind) {
    hole.say.textContent = kind === "bomb" ? "Haha! 😜" : OUCH[Math.floor(Math.random() * OUCH.length)];
    hole.mole.classList.remove("hit");
    void hole.mole.offsetWidth; // Animation neu starten
    hole.mole.classList.add("hit");
    const pts = POINTS[kind];
    const pop = h(
      "span",
      { class: `tom-pop ${kind === "bomb" ? "bad" : kind === "gold" ? "gold" : "good"}` },
      kind === "bomb" ? `💥 ${pts}`.replace("-", "−") : `+${pts}`,
    );
    hole.cell.append(pop);
    if (kind === "bomb") {
      sfx.boom();
      navigator.vibrate?.([70, 40, 110]);
      if (!reducedMotion()) {
        stage.animate(
          [{ transform: "translateX(0)" }, { transform: "translateX(-8px)" }, { transform: "translateX(8px)" }, { transform: "translateX(0)" }],
          { duration: 220, iterations: 2 },
        );
      }
    } else {
      if (kind === "gold") {
        sfx.gold();
        navigator.vibrate?.([20, 30, 20]);
      } else {
        sfx.bonk();
        navigator.vibrate?.(25);
      }
      sparks(hole, kind === "gold" ? 10 : 6);
    }
    if (reducedMotion()) {
      setTimeout(() => pop.remove(), 700);
      return;
    }
    pop
      .animate(
        [
          { transform: "translate(-50%, 0) scale(.6)", opacity: 0 },
          { transform: "translate(-50%, -18px) scale(1.2)", opacity: 1, offset: 0.25 },
          { transform: "translate(-50%, -60px) scale(1)", opacity: 0 },
        ],
        { duration: 750, easing: "ease-out" },
      )
      .finished.finally(() => pop.remove());
  }

  function sparks(hole: Hole, n: number) {
    if (reducedMotion()) return;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const d = 30 + Math.random() * 30;
      const sp = h("i", { class: "tom-spark", style: `background: var(--fun-${(k % 6) + 1})` });
      hole.cell.append(sp);
      sp
        .animate(
          [
            { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
            { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.3)`, opacity: 0 },
          ],
          { duration: 420, easing: "ease-out" },
        )
        .finished.finally(() => sp.remove());
    }
  }

  /** Animations-Schleife: Toms rauf/runter, Countdown, Zeitbalken */
  function frame() {
    const v = state?.view;
    if (!v || v.phase !== "run") return;
    const t = serverNow();

    // Countdown
    const left = v.startAt - t;
    const label = left > 0 ? String(Math.ceil(left / 1000)) : left > -700 ? "Los!" : "";
    if (label !== lastCount) {
      if (label) sfx.beep(label === "Los!");
      if (label === "Los!") navigator.vibrate?.(60);
      lastCount = label;
      countNum.textContent = label;
      countEl.classList.toggle("show", label !== "");
      if (label && !reducedMotion()) {
        countNum.animate([{ transform: "scale(1.8)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], {
          duration: 250,
          easing: "ease-out",
        });
      }
    }

    // Zeit
    const total = v.endAt - v.startAt;
    const rest = Math.max(0, Math.min(total, v.endAt - t));
    const secs = Math.ceil(rest / 1000);
    const txt = `⏱ ${secs} s`;
    if (timeText.textContent !== txt) timeText.textContent = txt;
    // In Viertelprozent-Schritten: sonst würde der Balken jedes Bild neu gezeichnet
    barFill.style.transform = `scaleX(${total > 0 ? Math.ceil((rest / total) * 400) / 400 : 0})`;
    bar.classList.toggle("low", rest > 0 && rest <= 5000);

    // Toms
    for (let i = 0; i < HOLES; i++) {
      const hole = holes[i];
      const s = activeIn(i, t);
      const id = s?.id ?? -1;
      if (id !== hole.spawn) {
        hole.spawn = id;
        if (s) {
          hole.mole.dataset.kind = s.kind;
          hole.acc.textContent = s.kind === "bomb" ? "🪖" : "👑";
          hole.mole.classList.remove("hit");
          hole.mole.classList.add("up");
        } else {
          hole.mole.classList.remove("up", "hit");
        }
      }
    }
    // Alte Spawns vergessen
    if (known.size > 40) {
      for (const [id, s] of known) if (s.at + s.dur + 3000 < t) known.delete(id);
    }
  }

  function updatePlay(s: GameUIState<View>) {
    const v = s.view;
    for (const sp of v.spawns) known.set(sp.id, sp);
    const src = photoSrc(v);
    for (const hole of holes) if (hole.img.getAttribute("src") !== src) hole.img.src = src;
    const me = v.ranking.find((r) => r.id === s.you);
    scoreEl.textContent = String(me?.score ?? 0);
    comboEl.textContent = me && me.combo >= 3 ? `🔥${me.combo}` : "";
    // Live-Ranking: Top 4 + du
    const top = v.ranking.slice(0, 4);
    const myIdx = v.ranking.findIndex((r) => r.id === s.you);
    const rows = myIdx >= 4 ? [...top, v.ranking[myIdx]] : top;
    if (v.ranking.length > 1) {
      replace(
        rankEl,
        rows.map((r) =>
          h(
            "span",
            { class: `chip${r.id === s.you ? " me" : ""}` },
            `${v.ranking.indexOf(r) + 1}. ${nameOf(r.id, s.players)} · ${r.score}`,
          ),
        ),
      );
    } else replace(rankEl);
  }

  // ================================================================ Siegerehrung

  function renderPodium(s: GameUIState<View>): HTMLElement {
    const v = s.view;
    const r = v.ranking;
    const medal = ["🥇", "🥈", "🥉"];
    const step = (idx: number) => {
      const p: PlayerStats | undefined = r[idx];
      if (!p) return h("div");
      return h(
        "div",
        { class: `tom-step p${idx + 1}` },
        h("span", { style: "font-size:1.8rem" }, medal[idx]),
        h("span", { class: "name" }, nameOf(p.id, s.players)),
        h("span", { class: "small muted" }, `${p.score} Pkt.`),
        h("div", { class: "tom-block" }, String(idx + 1)),
      );
    };
    return h(
      "div",
      { class: "stack" },
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2 center" }, "Wer hat die meisten Toms erwischt?"),
        h("div", { class: "tom-podium" }, step(1), step(0), step(2)),
      ),
      h(
        "section",
        { class: "card stack" },
        h(
          "table",
          { class: "tom-table" },
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              h("th", null, "#"),
              h("th", null, "Name"),
              h("th", { title: "Punkte" }, "Pkt"),
              h("th", { title: "Treffer (davon Gold)" }, "🎯"),
              h("th", { title: "Trefferquote" }, "%"),
              h("th", { title: "Höchste Kombo" }, "🔥"),
              h("th", { title: "Fehlschläge (daneben + Helm-Tom)" }, "✗"),
            ),
          ),
          h(
            "tbody",
            null,
            r.map((p, i) =>
              h(
                "tr",
                { class: p.id === s.you ? "me" : "" },
                h("td", null, String(i + 1)),
                h("td", null, nameOf(p.id, s.players)),
                h("td", null, String(p.score)),
                h("td", null, p.golds ? `${p.hits} (${p.golds}👑)` : String(p.hits)),
                h("td", null, `${accuracy(p)}`),
                h("td", null, String(p.maxCombo)),
                h("td", null, p.bombs ? `${p.misses}+${p.bombs}🪖` : String(p.misses)),
              ),
            ),
          ),
        ),
        h("p", { class: "muted small" }, "🎯 Treffer · % Trefferquote · 🔥 höchste Kombo · ✗ Fehlschläge"),
      ),
      h(
        "p",
        { class: "muted small center" },
        "Nochmal spielen: Das Foto bleibt – vor dem Start kann jeder ein neues wählen.",
      ),
      h("a", { class: "btn", href: "/", "data-link": true }, "🎮 Zurück zur Spielauswahl"),
    );
  }

  // ================================================================ Rahmen

  return {
    update(s) {
      state = s;
      const v = s.view;
      clockOffset = Math.max(clockOffset, v.serverNow - Date.now());
      const phase = s.phase === "finished" ? "done" : v.phase;
      if (phase !== shownPhase) {
        shownPhase = phase;
        stopLoop();
        if (phase === "prep") replace(container, prep.el);
        else if (phase === "run") {
          known.clear();
          localHits.clear();
          lastCount = "";
          for (const hole of holes) {
            hole.spawn = -1;
            hole.mole.classList.remove("up", "hit");
          }
          replace(container, playEl);
          window.scrollTo({ top: 0 }); // HUD + Spielfeld komplett sichtbar
          stopLoop = frameLoop(frame);
        } else {
          if (fanfareFor !== v.endAt) {
            fanfareFor = v.endAt;
            sfx.fanfare();
            navigator.vibrate?.([40, 60, 40]);
          }
        }
      }
      if (phase === "prep") prep.update(s);
      else if (phase === "run") updatePlay(s);
      else replace(container, renderPodium(s)); // Namen können sich ändern
    },
    destroy() {
      stopLoop();
      sfx.close();
      document.documentElement.classList.remove("tom-active");
      document.body.classList.remove("tom-active");
    },
  };
});
