/**
 * „Unter aller Sau“ – Look „Neon-Kaschemme“: immer dunkel (auch im Tagmodus),
 * schmuddelige Fliesenwand, pinkes Neonschild mit Schweinchen, Karten wie auf dem Kneipentisch.
 *
 * Alle Farben sind aus den Design-Variablen gemischt (color-mix mit black/white), wie bei Waswolf.
 * Innerhalb von `.sau` werden die globalen Variablen (--surface, --text, --accent …) umgestellt,
 * damit .card/.btn/.chip/.input automatisch im Kaschemmen-Look erscheinen.
 */
import { h } from "../../client/dom";

export const THEME_CSS = `
.sau {
  --sau-pink: color-mix(in srgb, var(--fun-1) 50%, color-mix(in srgb, var(--fun-6) 35%, white));
  --sau-hot: color-mix(in srgb, var(--fun-1) 68%, var(--fun-6));
  --sau-acid: color-mix(in srgb, var(--fun-3) 85%, var(--fun-4));
  --sau-ink: color-mix(in srgb, var(--fun-6) 9%, black);
  --sau-wall: color-mix(in srgb, var(--fun-6) 15%, black);
  --sau-tile: color-mix(in srgb, var(--fun-6) 24%, black);
  --sau-paper: color-mix(in srgb, var(--fun-3) 7%, white);
  --sau-glow: 0 0 4px var(--sau-pink), 0 0 14px color-mix(in srgb, var(--sau-hot) 75%, transparent),
    0 0 34px color-mix(in srgb, var(--sau-hot) 45%, transparent);
  /* globale Variablen im Spiel umstellen → .card, .btn, .chip, .input passen sich an */
  --surface: color-mix(in srgb, var(--fun-6) 13%, black);
  --surface-2: color-mix(in srgb, var(--fun-6) 21%, black);
  --border: color-mix(in srgb, var(--sau-pink) 24%, transparent);
  --text: color-mix(in srgb, var(--fun-1) 5%, white);
  --muted: color-mix(in srgb, var(--fun-6) 30%, color-mix(in srgb, white 60%, black));
  --accent: var(--sau-hot);
  --on-accent: white;
  --glass: color-mix(in srgb, var(--sau-ink) 80%, transparent);
  --shadow: 0 10px 28px color-mix(in srgb, black 60%, transparent);
  color: var(--text);
  position: relative; isolation: isolate; overflow: clip; border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-5);
  background:
    radial-gradient(120% 40% at 50% -6%, color-mix(in srgb, var(--sau-hot) 34%, transparent), transparent 72%),
    radial-gradient(70% 30% at 100% 100%, color-mix(in srgb, var(--sau-acid) 9%, transparent), transparent 70%),
    linear-gradient(color-mix(in srgb, white 5%, transparent) 1px, transparent 1px) 0 0 / 36px 36px,
    linear-gradient(90deg, color-mix(in srgb, white 5%, transparent) 1px, transparent 1px) 0 0 / 36px 36px,
    linear-gradient(180deg, var(--sau-tile), var(--sau-wall) 45%, var(--sau-ink));
  box-shadow: var(--shadow), inset 0 0 0 1px color-mix(in srgb, var(--sau-pink) 25%, transparent),
    inset 0 0 80px color-mix(in srgb, black 55%, transparent);
}
.sau .card { background: var(--glass); border: 1px solid var(--border); box-shadow: var(--shadow); color: var(--text);
  backdrop-filter: none; -webkit-backdrop-filter: none; }
.sau .label { color: var(--sau-pink); letter-spacing: .14em; }
.sau .muted { color: var(--muted); }
.sau .btn { background: var(--surface-2); border-color: var(--border); color: var(--text); }
.sau .btn-ghost { background: transparent; border: 1px solid color-mix(in srgb, var(--sau-pink) 45%, transparent); color: var(--sau-pink); }
.sau .btn-primary { background: linear-gradient(180deg, color-mix(in srgb, var(--sau-hot) 80%, white), var(--sau-hot));
  border-color: var(--sau-pink); color: white; font-weight: 900; letter-spacing: .02em;
  text-shadow: 0 1px 0 color-mix(in srgb, black 35%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--sau-pink) 50%, transparent), 0 6px 22px color-mix(in srgb, var(--sau-hot) 55%, transparent); }
.sau .btn-primary:disabled { background: var(--surface-2); color: var(--muted); box-shadow: none; text-shadow: none; border-color: var(--border); opacity: 1; }
.sau .input { background: var(--sau-ink); color: var(--text); border-color: color-mix(in srgb, var(--sau-pink) 40%, transparent); }
.sau .input:focus { outline: none; border-color: var(--sau-pink); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sau-hot) 35%, transparent); }
.sau .input::placeholder { color: var(--muted); }
.sau .chip { background: var(--surface); border-color: var(--border); color: var(--text); }
.sau .sau-packs .chip { white-space: normal; height: auto; overflow-wrap: break-word; hyphens: auto; }
.sau .sau-packs .chip span { font-weight: 700; }
.sau .sau-seg .chip[aria-pressed="true"], .sau .sau-packs .chip[aria-pressed="true"] {
  background: color-mix(in srgb, var(--sau-hot) 26%, var(--sau-ink)); border-color: var(--sau-pink); color: white;
  box-shadow: 0 0 12px color-mix(in srgb, var(--sau-hot) 45%, transparent); }
.sau .sau-opt { background: var(--surface); border-color: var(--border); color: var(--text); }
.sau .sau-opt[aria-pressed="true"] { border-color: var(--sau-pink); background: color-mix(in srgb, var(--sau-hot) 22%, var(--sau-ink));
  box-shadow: 0 0 14px color-mix(in srgb, var(--sau-hot) 45%, transparent); }
.sau .sau-toggle { background: var(--sau-ink); border-color: var(--border); }
.sau .sau-toggle[aria-checked="true"] { background: color-mix(in srgb, var(--sau-hot) 35%, var(--sau-ink)); border-color: var(--sau-pink); }
.sau .sau-toggle[aria-checked="true"]::after { background: var(--sau-pink); box-shadow: 0 0 10px var(--sau-hot); }
.sau .sau-row + .sau-row { border-top-color: var(--border); }
.sau .sau-iconbtn { background: var(--surface); border-color: var(--border); color: var(--text); }
.sau .sau-iconbtn[aria-pressed="true"] { border-color: var(--sau-pink); box-shadow: 0 0 12px color-mix(in srgb, var(--sau-hot) 50%, transparent); opacity: 1; }
.sau .sau-timer { background: var(--surface); border: 1px solid var(--border); color: var(--sau-acid); }
.sau .sau-timer.low { color: var(--sau-pink); border-color: var(--sau-pink); box-shadow: 0 0 12px var(--sau-hot); background: var(--surface); }
.sau .sau-warn { border-left: 0; border: 1px dashed color-mix(in srgb, var(--sau-acid) 55%, transparent); }
.sau .sau-warn b { color: var(--sau-acid); }

/* ---------- Neonschild */
.sau-neon { display: flex; align-items: center; gap: var(--space-3); color: var(--sau-pink); min-width: 0; }
.sau-neon svg { flex: none; width: 54px; height: 46px; filter: drop-shadow(0 0 3px var(--sau-pink)) drop-shadow(0 0 10px var(--sau-hot)); }
.sau-neon .words { display: grid; line-height: .9; font-family: Impact, "Anton", "Arial Black", var(--font); text-transform: uppercase; min-width: 0; }
.sau-neon .small { font-size: .95rem; letter-spacing: .28em; color: color-mix(in srgb, var(--sau-pink) 70%, white);
  text-shadow: 0 0 4px var(--sau-pink), 0 0 12px var(--sau-hot); }
.sau-neon .big { font-size: 2.5rem; letter-spacing: .06em; color: color-mix(in srgb, var(--sau-pink) 55%, white); text-shadow: var(--sau-glow); }
.sau-neon .big i { font-style: normal; animation: sau-flicker 7s infinite; }
.sau-neon.compact svg { width: 34px; height: 30px; }
.sau-neon.compact .small { font-size: .62rem; }
.sau-neon.compact .big { font-size: 1.35rem; }
.sau-round { font-weight: 900; color: var(--sau-acid); text-shadow: 0 0 10px color-mix(in srgb, var(--sau-acid) 50%, transparent);
  font-size: .9rem; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }
@keyframes sau-flicker {
  0%, 18%, 20%, 52%, 54%, 56%, 100% { opacity: 1; }
  19%, 53%, 55% { opacity: .25; text-shadow: none; }
}
.sau-stamp { align-self: flex-start; justify-self: start; width: max-content; transform: rotate(-4deg); border: 2px solid var(--sau-acid); color: var(--sau-acid); border-radius: 8px;
  padding: 2px 10px; font-family: Impact, "Arial Black", var(--font); letter-spacing: .1em; font-size: .85rem;
  text-shadow: 0 0 8px color-mix(in srgb, var(--sau-acid) 60%, transparent); }

/* ---------- Punkte */
.sau .sau-score { background: var(--surface); border-color: var(--border); color: var(--text); }
.sau .sau-score b { color: var(--sau-pink); }
.sau .sau-score.me { border-color: var(--sau-pink); box-shadow: 0 0 10px color-mix(in srgb, var(--sau-hot) 40%, transparent); }
.sau .sau-score.done { background: color-mix(in srgb, var(--sau-acid) 16%, var(--sau-ink)); border-color: var(--sau-acid); }
.sau .sau-score.done b { color: var(--sau-acid); }

/* ---------- Karten auf dem Kneipentisch */
.sau .sau-qcard { background: linear-gradient(160deg, color-mix(in srgb, var(--fun-6) 14%, black), black);
  border: 2px solid var(--sau-pink); color: white;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--sau-hot) 40%, transparent), 0 0 22px color-mix(in srgb, var(--sau-hot) 40%, transparent), var(--shadow); }
.sau .sau-qcard::after { color: var(--sau-pink); opacity: .8; }
.sau .sau-fill { color: var(--sau-acid); text-shadow: 0 0 10px color-mix(in srgb, var(--sau-acid) 45%, transparent); }
.sau .sau-fill.joker { color: var(--sau-pink); }
.sau .sau-meme { border: 2px solid var(--sau-pink); box-shadow: 0 0 22px color-mix(in srgb, var(--sau-hot) 40%, transparent), var(--shadow); }
.sau .sau-acard { background: var(--sau-paper); border-color: color-mix(in srgb, black 15%, var(--sau-paper)); color: black;
  box-shadow: 0 6px 14px color-mix(in srgb, black 55%, transparent); }
.sau .sau-acard small { color: var(--sau-hot); opacity: .8; }
.sau .sau-acard.cap { background: var(--sau-acid); border-color: color-mix(in srgb, black 12%, var(--sau-acid)); }
.sau .sau-acard.cap::before { content: ""; position: absolute; top: -7px; left: 50%; width: 44px; height: 14px; transform: translateX(-50%) rotate(-3deg);
  background: color-mix(in srgb, white 55%, transparent); border-radius: 2px; }
.sau .sau-acard.cap small { color: black; opacity: .55; }
.sau .sau-acard.joker { background: color-mix(in srgb, var(--sau-pink) 18%, var(--sau-paper)); border: 2px dashed var(--sau-hot); }
.sau .sau-hand .sau-pick:nth-child(4n+1) .sau-acard { transform: rotate(-1.4deg); }
.sau .sau-hand .sau-pick:nth-child(4n+2) .sau-acard { transform: rotate(1.1deg); }
.sau .sau-hand .sau-pick:nth-child(4n+3) .sau-acard { transform: rotate(.8deg); }
.sau .sau-hand .sau-pick:nth-child(4n) .sau-acard { transform: rotate(-.9deg); }
.sau .sau-hand .sau-pick .sau-acard { transition: transform .15s; }
.sau .sau-pick[aria-pressed="true"] .sau-acard { transform: rotate(0) scale(1.03); border-color: var(--sau-pink);
  box-shadow: 0 0 0 3px var(--sau-pink), 0 0 26px var(--sau-hot); }
.sau .sau-pick:disabled { opacity: .3; filter: grayscale(.6); }
.sau .sau-num { background: var(--sau-hot); box-shadow: 0 0 10px var(--sau-hot); }
.sau .sau-mine-tag { color: var(--sau-acid); }
.sau .sau-vote[aria-pressed="true"] .sau-qcard, .sau .sau-vote[aria-pressed="true"] .sau-meme {
  border-color: var(--sau-acid); box-shadow: 0 0 0 3px var(--sau-acid), 0 0 28px color-mix(in srgb, var(--sau-acid) 50%, transparent); }
.sau .sau-entry.win .sau-qcard, .sau .sau-entry.win .sau-meme { border-color: var(--sau-acid);
  box-shadow: 0 0 0 3px var(--sau-acid), 0 0 34px color-mix(in srgb, var(--sau-acid) 55%, transparent); }
.sau .sau-entry-head b { color: var(--text); }
.sau .sau-big h3 { font-family: Impact, "Arial Black", var(--font); font-weight: 400; letter-spacing: .03em; font-size: 1.6rem;
  color: var(--sau-acid); text-shadow: 0 0 14px color-mix(in srgb, var(--sau-acid) 55%, transparent); }
.sau .sau-big .icon { filter: drop-shadow(0 0 14px color-mix(in srgb, var(--sau-acid) 55%, transparent)); }
.sau .sau-rank div { border-top-color: var(--border); }
.sau .sau-rank div:first-child { color: var(--sau-acid); font-weight: 900; }
.sau .sau-speak { color: var(--text); }
@media (prefers-reduced-motion: reduce) {
  .sau-neon .big i { animation: none; }
  .sau .sau-hand .sau-pick .sau-acard { transition: none; }
}
`;

const PIG = `<svg viewBox="0 0 60 50" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M14 14 L9 3 L22 9"/><path d="M46 14 L51 3 L38 9"/>
  <ellipse cx="30" cy="27" rx="21" ry="18"/>
  <circle cx="21" cy="21" r="2" fill="currentColor"/><circle cx="39" cy="21" r="2" fill="currentColor"/>
  <ellipse cx="30" cy="32" rx="9" ry="6.5"/>
  <path d="M27 30.5v3M33 30.5v3"/>
</svg>`;

/** Neonschild „Unter aller Sau“ (groß in Vorbereitung/Endstand, klein während der Runden) */
export function neonSign(compact = false): HTMLElement {
  const sign = h(
    "div",
    { class: `sau-neon${compact ? " compact" : ""}`, role: "heading", "aria-level": "2", "aria-label": "Unter aller Sau" },
    h("span", { class: "words", "aria-hidden": "true" }, h("span", { class: "small" }, "Unter aller"), h("span", { class: "big" }, "S", h("i", null, "a"), "u")),
  );
  sign.insertAdjacentHTML("afterbegin", PIG);
  return sign;
}
