/**
 * „Kistenrausch“ – der große ◆ Trumpf-Moment (Vollbild über allem):
 *
 *   0,0 s  Schwarz. Ein ◆ pocht dreimal wie ein Herzschlag (Ton + Vibration).
 *   1,5 s  Lichtblitz, Gong, eine Lichtsäule fällt von oben, Strahlen drehen sich.
 *   1,7 s  Die Waffe steigt auf, „T R U M P F“ erscheint Buchstabe für Buchstabe,
 *          Goldfunken regnen, dreimal Konfetti.
 *   3,8 s  „Weiter“ – erst dann lässt sich der Moment schließen (nicht versehentlich wegtippen).
 *
 * Für andere im Raum (finder = Name) dasselbe mit „X hat … gezogen“.
 * Nur transform/opacity-Animationen; bei „weniger Bewegung“ alles sofort sichtbar.
 */
import { confetti, h, injectStyle } from "../../client/dom";
import { bigArt, coin } from "./client-ui";
import type { Sfx } from "./client-sound";
import { MODELS, TRUMP_LIMIT, TRUMP_STORY, fullName, skinById, type SavedDrop } from "./items";

const CSS = `
.kisten-tc { position: fixed; inset: 0; z-index: 1000; overflow: hidden; display: grid; place-items: center; color: white;
  background: black; touch-action: manipulation; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  animation: kisten-tc-in .25s ease-out both; }
.kisten-tc.kisten-tc-out { animation: kisten-tc-out .4s ease-in both; }
@keyframes kisten-tc-in { from { opacity: 0; } }
@keyframes kisten-tc-out { to { opacity: 0; } }

.kisten-tc-dia { position: absolute; left: 50%; top: 50%; font-size: 5rem; line-height: 1; color: var(--fun-3);
  text-shadow: 0 0 30px var(--fun-3), 0 0 60px var(--fun-2); transform: translate(-50%, -50%);
  animation: kisten-tc-beat 1.5s ease-out both; }
@keyframes kisten-tc-beat {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(.4); }
  8% { opacity: 1; transform: translate(-50%, -50%) scale(1.25); } 18% { transform: translate(-50%, -50%) scale(.9); }
  33% { transform: translate(-50%, -50%) scale(1.4); } 45% { transform: translate(-50%, -50%) scale(.95); }
  66% { transform: translate(-50%, -50%) scale(1.7); } 80% { opacity: 1; transform: translate(-50%, -50%) scale(1.1); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(4); } }

.kisten-tc-flash { position: absolute; inset: 0; pointer-events: none; opacity: 0;
  background: radial-gradient(circle, white, color-mix(in srgb, var(--fun-3) 80%, white) 40%, transparent 80%);
  animation: kisten-tc-flash 1.1s ease-out 1.45s both; }
@keyframes kisten-tc-flash { 0% { opacity: 0; } 12% { opacity: 1; } 100% { opacity: 0; } }

.kisten-tc-bg { position: absolute; inset: 0; opacity: 0; animation: kisten-tc-fade .6s ease-out 1.5s both;
  background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--fun-3) 30%, black), black 70%); }
@keyframes kisten-tc-fade { to { opacity: 1; } }
.kisten-tc-rays { position: absolute; left: 50%; top: 42%; width: 220vmax; height: 220vmax; opacity: 0; pointer-events: none;
  background: repeating-conic-gradient(from 0deg, color-mix(in srgb, var(--fun-3) 40%, transparent) 0deg 5deg, transparent 5deg 15deg);
  -webkit-mask-image: radial-gradient(circle, black, transparent 45%); mask-image: radial-gradient(circle, black, transparent 45%);
  animation: kisten-tc-fade .8s ease-out 1.55s forwards, kisten-tc-rot 24s linear 1.55s infinite; transform: translate(-50%, -50%); }
@keyframes kisten-tc-rot { from { transform: translate(-50%, -50%) rotate(0); } to { transform: translate(-50%, -50%) rotate(360deg); } }
.kisten-tc-beam { position: absolute; left: 50%; top: 0; width: min(70vw, 300px); height: 62%; transform-origin: top; pointer-events: none;
  background: linear-gradient(180deg, color-mix(in srgb, white 85%, transparent), color-mix(in srgb, var(--fun-3) 45%, transparent) 60%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent, black 30%, black 70%, transparent); mask-image: linear-gradient(90deg, transparent, black 30%, black 70%, transparent);
  transform: translateX(-50%) scaleY(0); opacity: 0; animation: kisten-tc-beam 1.6s cubic-bezier(.2, .9, .3, 1) 1.5s both; }
@keyframes kisten-tc-beam { 0% { opacity: 0; transform: translateX(-50%) scaleY(0); } 20% { opacity: 1; } 100% { opacity: .55; transform: translateX(-50%) scaleY(1); } }

.kisten-tc-sparks { position: absolute; inset: 0; pointer-events: none; }
.kisten-tc-sparks i { position: absolute; top: -12px; width: 6px; height: 6px; border-radius: 50%; background: var(--fun-3);
  box-shadow: 0 0 8px var(--fun-3), 0 0 2px white; opacity: 0; animation: kisten-tc-fall linear infinite; }
@keyframes kisten-tc-fall { 0% { opacity: 0; transform: translateY(0); } 10% { opacity: 1; } 100% { opacity: 0; transform: translateY(105vh); } }

.kisten-tc-box { position: relative; width: min(94vw, 460px); display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; }
.kisten-tc-title { display: flex; gap: .05em; font-size: clamp(2.2rem, 11vw, 3.4rem); font-weight: 900; letter-spacing: .08em; line-height: 1;
  color: var(--fun-3); text-shadow: 0 0 18px var(--fun-3), 0 0 42px var(--fun-2), 0 3px 0 color-mix(in srgb, var(--fun-2) 50%, black); }
.kisten-tc-title span { display: inline-block; opacity: 0; animation: kisten-tc-letter .5s cubic-bezier(.2, 1.6, .4, 1) both; }
@keyframes kisten-tc-letter { from { opacity: 0; transform: translateY(-30px) scale(2); } to { opacity: 1; transform: none; } }
.kisten-tc-sub { font-size: .8rem; font-weight: 900; letter-spacing: .3em; text-transform: uppercase; opacity: 0;
  animation: kisten-tc-up .6s ease-out 2.5s both; }
.kisten-tc-art { width: 100%; opacity: 0; animation: kisten-tc-rise 1.3s cubic-bezier(.15, 1.25, .35, 1) 1.65s both; }
.kisten-tc-art .kisten-art { width: 100%; aspect-ratio: 2 / 1; }
@keyframes kisten-tc-rise { from { opacity: 0; transform: translateY(60px) scale(.3) rotate(-12deg); } to { opacity: 1; transform: none; } }
.kisten-tc-name { font-size: 1.35rem; font-weight: 900; opacity: 0; animation: kisten-tc-up .6s ease-out 2.7s both; }
.kisten-tc-story { font-size: .85rem; opacity: 0; animation: kisten-tc-up .6s ease-out 2.9s both; }
.kisten-tc-serial { margin-top: 4px; display: flex; gap: 6px; opacity: 0; animation: kisten-tc-up .6s ease-out 3.1s both; }
.kisten-tc-serial b { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; font-weight: 900;
  border: 2px solid var(--fun-3); color: var(--fun-3); }
.kisten-tc-serial b.kisten-tc-mine { background: var(--fun-3); color: black; box-shadow: 0 0 18px var(--fun-3); }
.kisten-tc-value { font-size: 1.6rem; font-weight: 900; opacity: 0; animation: kisten-tc-up .6s ease-out 3.3s both; }
.kisten-tc-finder { font-size: .95rem; font-weight: 800; opacity: 0; animation: kisten-tc-up .6s ease-out 2.6s both; }
.kisten-tc-go { margin-top: var(--space-3); min-height: var(--tap); min-width: 200px; border: 0; border-radius: 999px; font: inherit; font-weight: 900;
  font-size: 1.05rem; color: black; cursor: pointer; background: linear-gradient(180deg, color-mix(in srgb, var(--fun-3) 70%, white), var(--fun-2));
  box-shadow: 0 0 24px color-mix(in srgb, var(--fun-3) 60%, transparent); opacity: 0; animation: kisten-tc-up .5s ease-out 3.8s both; }
@keyframes kisten-tc-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }

@media (prefers-reduced-motion: reduce) {
  .kisten-tc *, .kisten-tc, .kisten-tc *::before { animation-duration: .01s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }
  .kisten-tc-dia, .kisten-tc-sparks { display: none; }
}
`;

/** Läuft gerade ein Trumpf-Moment? (dann keinen zweiten darüber legen) */
let open: HTMLElement | null = null;

/**
 * Den Trumpf-Moment zeigen. `finder` = Name, wenn ein ANDERER gezogen hat.
 * `sfx` darf null sein (dann ohne Ton).
 */
export function trumpMoment(d: SavedDrop, sfx: Sfx | null, finder?: string): void {
  const skin = skinById(d.skin);
  if (!skin || open) return;
  injectStyle("kisten-trump", CSS);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const sparks = h("div", { class: "kisten-tc-sparks", "aria-hidden": "true" });
  if (!reduce) {
    for (let i = 0; i < 46; i++) {
      const s = h("i");
      const size = 3 + Math.random() * 6;
      s.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;` +
        `animation-duration:${(2.4 + Math.random() * 2.6).toFixed(2)}s;animation-delay:${(1.6 + Math.random() * 2.5).toFixed(2)}s`;
      sparks.append(s);
    }
  }
  const letters = "TRUMPF".split("").map((c, i) => h("span", { style: `animation-delay:${(1.9 + i * 0.09).toFixed(2)}s` }, c));
  const serial = d.serial ?? 0;
  const goBtn = h("button", { class: "kisten-tc-go", type: "button" }, finder ? "Wahnsinn! 🤯" : "✨ Ins Inventar");

  const el = h(
    "div",
    { class: "kisten-tc", role: "dialog", "aria-label": `Trumpfwaffe: ${fullName(skin)}` },
    h("div", { class: "kisten-tc-bg" }),
    h("div", { class: "kisten-tc-rays" }),
    h("div", { class: "kisten-tc-beam" }),
    sparks,
    h("div", { class: "kisten-tc-dia", "aria-hidden": "true" }, "◆"),
    h(
      "div",
      { class: "kisten-tc-box" },
      h("div", { class: "kisten-tc-title" }, h("span", { style: "animation-delay:1.85s" }, "◆"), ...letters, h("span", { style: "animation-delay:2.45s" }, "◆")),
      h("div", { class: "kisten-tc-sub" }, `Eine von nur ${TRUMP_LIMIT}`),
      finder && h("div", { class: "kisten-tc-finder" }, `🔥 ${finder} hat sie gezogen!`),
      h("div", { class: "kisten-tc-art", style: "--rc:var(--fun-3)" }, bigArt(d)),
      h("div", { class: "kisten-tc-name" }, `${MODELS[skin.model].name} | ${skin.name}`),
      h("div", { class: "kisten-tc-story" }, TRUMP_STORY[skin.id] ?? ""),
      h(
        "div",
        { class: "kisten-tc-serial", "aria-label": `Nummer ${serial} von ${TRUMP_LIMIT}` },
        Array.from({ length: TRUMP_LIMIT }, (_, i) => h("b", { class: i + 1 === serial ? "kisten-tc-mine" : "" }, String(i + 1))),
      ),
      h("div", { class: "kisten-tc-value" }, coin(d.value)),
      goBtn,
    ),
    h("div", { class: "kisten-tc-flash" }),
  );
  open = el;
  document.body.append(el);

  const timers: number[] = [];
  const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, reduce ? 0 : ms));
  if (sfx && !reduce) {
    at(0, () => sfx.heartbeat());
    at(500, () => sfx.heartbeat());
    at(1000, () => sfx.heartbeat());
  }
  at(1450, () => sfx?.reveal(5));
  at(1800, () => confetti(200));
  at(2900, () => confetti(160));
  at(4100, () => confetti(240));

  let closable = reduce;
  at(3800, () => (closable = true));
  const close = () => {
    if (!closable || !open) return;
    open = null;
    for (const t of timers) clearTimeout(t);
    el.classList.add("kisten-tc-out");
    setTimeout(() => el.remove(), 420);
  };
  goBtn.onclick = (e) => {
    e.stopPropagation();
    close();
  };
  el.onclick = close;
  goBtn.focus({ preventScroll: true });
}

/** Aufräumen beim Verlassen des Raums */
export function closeTrumpMoment(): void {
  open?.remove();
  open = null;
}
