/**
 * „Waswolf“ – Client-UI.
 *
 * Phasen (aus der View): prep → reveal → night ⇄ (hunter) → day → (vote) → verdict → night …
 *                        bzw. Spielleiter-Modus: prep → reveal → leiter → done
 *
 * Gestaltung: dunkle Mondschein-Szene (Sterne, Mond, Nebel, Tannen), beim Tag sanfter
 * Übergang ins Morgenrot. Rollenkarten im Tarot-Stil (client-cards.ts).
 * Spick-Schutz: Karte, Seher-Ergebnis, Spielleiter-Tabelle und Geisterblick sind nur
 * sichtbar, solange man sie gedrückt hält (bzw. kurz per „Blick“), danach klappen sie zu.
 * Am Tag zeigt das Handy nur eine ruhige Statuskarte – geredet wird in der Runde.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { CARD_CSS, TINT, coverFace, flipCard, roleArt, roleFace, type FlipCard } from "./client-cards";
import { Sfx } from "./client-sound";
import {
  ROLES,
  SPECIALS,
  STEP_TEXT,
  WIN_TEXT,
  autoWolves,
  buildDeck,
  maxWolves,
  nightSteps,
  rolePlayers,
  type NightStep,
  type RoleId,
  type Settings,
  type Winner,
} from "./rules";
import type { Action, Move, View } from "./server";

type S = GameUIState<View>;

const MOON = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="var(--ww-moon)" opacity=".12"/><circle cx="32" cy="32" r="20" fill="var(--ww-moon)"/><circle cx="26" cy="27" r="3.2" fill="var(--ww-ink)" opacity=".08"/><circle cx="38" cy="38" r="4.5" fill="var(--ww-ink)" opacity=".07"/><circle cx="37" cy="24" r="2" fill="var(--ww-ink)" opacity=".08"/></svg>`;
const SUN = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="var(--ww-candle)" opacity=".18"/><g stroke="var(--ww-candle)" stroke-width="3" stroke-linecap="round">${Array.from(
  { length: 8 },
  (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const c = (r: number) => `${(32 + Math.cos(a) * r).toFixed(1)} ${(32 + Math.sin(a) * r).toFixed(1)}`;
    return `<path d="M${c(21)}L${c(27)}"/>`;
  },
).join("")}</g><circle cx="32" cy="32" r="15" fill="var(--ww-candle)"/></svg>`;
const PINES = `<svg viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60V44L10 30L16 40L26 14L36 40L44 28L52 42L62 20L74 44L84 32L92 46L104 10L116 44L126 34L134 46L146 24L158 48L170 36L180 48L192 18L204 46L214 32L224 48L236 22L248 46L258 38L268 50L280 16L292 46L302 34L312 48L324 26L336 48L348 36L356 46L368 20L380 44L390 34L400 42V60Z" fill="var(--ww-ink)"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;

const CSS = `
.ww { position: relative; isolation: isolate; overflow: hidden; border-radius: var(--radius-lg);
  min-height: min(84dvh, 900px); padding: var(--space-4) var(--space-3) calc(var(--space-6) + 40px);
  display: grid; align-content: start; gap: var(--space-4);
  --ww-ink: color-mix(in srgb, var(--fun-5) 9%, black);
  --ww-deep: color-mix(in srgb, var(--fun-5) 20%, black);
  --ww-night: color-mix(in srgb, var(--fun-6) 22%, var(--ww-deep));
  --ww-forest: color-mix(in srgb, var(--fun-4) 22%, black);
  --ww-gold: color-mix(in srgb, var(--fun-3) 68%, var(--fun-2));
  --ww-gold-dim: color-mix(in srgb, var(--ww-gold) 42%, black);
  --ww-silver: color-mix(in srgb, var(--fun-5) 10%, white);
  --ww-moon: color-mix(in srgb, var(--fun-3) 20%, white);
  --ww-candle: color-mix(in srgb, var(--fun-2) 70%, var(--fun-3));
  --ww-wolf: var(--fun-1); --ww-village: var(--fun-4);
  --ww-card-shadow: 0 14px 34px color-mix(in srgb, black 55%, transparent);
  color: var(--ww-silver); box-shadow: var(--shadow), inset 0 0 0 1px color-mix(in srgb, var(--ww-gold) 25%, transparent); }
.ww button { touch-action: manipulation; font: inherit; }
.ww .muted { color: color-mix(in srgb, var(--ww-silver) 65%, transparent); }

/* ---------- Himmel: Nacht ⇄ Tag */
.ww-sky { position: absolute; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
.ww-sky > * { position: absolute; }
.ww-bg-night { inset: 0; background:
  radial-gradient(70% 40% at 80% 6%, color-mix(in srgb, var(--ww-moon) 14%, transparent), transparent 70%),
  linear-gradient(180deg, var(--ww-ink) 0%, var(--ww-night) 45%, var(--ww-deep) 75%, var(--ww-forest) 100%); }
.ww-bg-day { inset: 0; opacity: 0; transition: opacity 1.8s ease;
  background:
  radial-gradient(80% 45% at 50% 100%, color-mix(in srgb, var(--ww-candle) 55%, transparent), transparent 70%),
  linear-gradient(180deg, color-mix(in srgb, var(--fun-5) 40%, var(--ww-deep)) 0%, color-mix(in srgb, var(--fun-6) 30%, var(--ww-deep)) 45%,
    color-mix(in srgb, var(--fun-2) 40%, var(--ww-night)) 85%); }
.ww-stars { inset: 0 0 35% 0; transition: opacity 1.8s ease;
  background-image:
    radial-gradient(1.2px 1.2px at 12% 18%, var(--ww-silver), transparent 60%),
    radial-gradient(1px 1px at 28% 8%, var(--ww-silver), transparent 60%),
    radial-gradient(1.4px 1.4px at 44% 26%, var(--ww-moon), transparent 60%),
    radial-gradient(1px 1px at 58% 12%, var(--ww-silver), transparent 60%),
    radial-gradient(1.2px 1.2px at 70% 34%, var(--ww-silver), transparent 60%),
    radial-gradient(1px 1px at 88% 22%, var(--ww-silver), transparent 60%),
    radial-gradient(1.3px 1.3px at 8% 44%, var(--ww-moon), transparent 60%),
    radial-gradient(1px 1px at 36% 52%, var(--ww-silver), transparent 60%),
    radial-gradient(1.1px 1.1px at 94% 50%, var(--ww-silver), transparent 60%),
    radial-gradient(1px 1px at 64% 60%, var(--ww-silver), transparent 60%);
  animation: ww-twinkle 5s ease-in-out infinite alternate; }
.ww-stars.b { transform: translate(7%, 9%) scale(1.1); animation-delay: -2.5s; opacity: .7; }
@keyframes ww-twinkle { from { opacity: .45; } to { opacity: 1; } }
.ww-moon { top: 14px; right: 16px; width: 74px; height: 74px; transition: transform 1.8s ease, opacity 1.8s ease;
  filter: drop-shadow(0 0 18px color-mix(in srgb, var(--ww-moon) 55%, transparent)); }
.ww-moon svg, .ww-sun svg { width: 100%; height: 100%; display: block; }
.ww-sun { left: 50%; bottom: 0; width: 160px; height: 160px; margin-left: -80px; opacity: 0;
  transform: translateY(60%); transition: transform 2.2s ease, opacity 2s ease;
  filter: drop-shadow(0 0 30px color-mix(in srgb, var(--ww-candle) 60%, transparent)); }
.ww-fog { left: -30%; right: -30%; bottom: 26px; height: 90px; opacity: .5;
  background: radial-gradient(50% 50% at 30% 60%, color-mix(in srgb, var(--ww-silver) 22%, transparent), transparent 70%),
    radial-gradient(40% 50% at 72% 50%, color-mix(in srgb, var(--ww-silver) 16%, transparent), transparent 70%);
  animation: ww-drift 26s ease-in-out infinite alternate; }
@keyframes ww-drift { to { transform: translateX(18%); } }
.ww-pines { left: 0; right: 0; bottom: 0; height: 64px; opacity: .95; }
.ww-pines svg { width: 100%; height: 100%; display: block; }
.ww.is-day .ww-bg-day { opacity: 1; }
.ww.is-day .ww-stars { opacity: 0; }
.ww.is-day .ww-moon { transform: translate(40px, -60px); opacity: 0; }
.ww.is-day .ww-sun { transform: translateY(42%); opacity: .95; }
.ww.is-day .ww-fog { opacity: .25; }

/* ---------- Kopf */
.ww-top { display: flex; align-items: center; gap: var(--space-2); min-height: 40px; padding-right: 70px; }
.ww-top .ww-badge { font-size: .72rem; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--ww-gold);
  border: 1px solid color-mix(in srgb, var(--ww-gold) 45%, transparent); border-radius: 999px; padding: 4px 12px;
  background: color-mix(in srgb, var(--ww-ink) 55%, transparent); }
.ww-sound { margin-left: auto; width: 40px; height: 40px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--ww-gold) 35%, transparent);
  background: color-mix(in srgb, var(--ww-ink) 55%, transparent); color: var(--ww-silver); font-size: 1.1rem; cursor: pointer; flex: none; }

/* ---------- Bausteine */
.ww-main { display: grid; gap: var(--space-4); }
.ww-panel { position: relative; display: grid; gap: var(--space-3); padding: var(--space-4); border-radius: var(--radius-lg);
  background: linear-gradient(180deg, color-mix(in srgb, var(--ww-night) 78%, transparent), color-mix(in srgb, var(--ww-ink) 82%, transparent));
  border: 1px solid color-mix(in srgb, var(--ww-gold) 28%, transparent);
  box-shadow: 0 10px 30px color-mix(in srgb, black 40%, transparent), inset 0 1px 0 color-mix(in srgb, white 6%, transparent);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.ww-panel.glow { border-color: color-mix(in srgb, var(--ww-gold) 60%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ww-gold) 20%, transparent), 0 0 34px color-mix(in srgb, var(--ww-gold) 18%, transparent), 0 10px 30px color-mix(in srgb, black 40%, transparent); }
.ww-label { margin: 0; font-size: .72rem; font-weight: 800; letter-spacing: .2em; text-transform: uppercase; color: var(--ww-gold); }
.ww-h1 { margin: 0; text-align: center; font-size: clamp(1.7rem, 8vw, 2.4rem); font-weight: 900; letter-spacing: .06em; line-height: 1.1;
  color: var(--ww-moon); text-shadow: 0 0 22px color-mix(in srgb, var(--ww-moon) 35%, transparent); overflow-wrap: anywhere; }
.ww-h2 { margin: 0; font-size: 1.2rem; font-weight: 900; color: var(--ww-silver); }
.ww-lead { margin: 0; text-align: center; font-size: 1.02rem; line-height: 1.45; color: color-mix(in srgb, var(--ww-silver) 88%, transparent); }
.ww-center { text-align: center; }
.ww-orn { display: flex; align-items: center; justify-content: center; gap: 10px; color: var(--ww-gold); }
.ww-orn::before, .ww-orn::after { content: ""; height: 1px; width: 70px; background: linear-gradient(90deg, transparent, var(--ww-gold)); }
.ww-orn::after { transform: scaleX(-1); }
.ww-orn i { width: 7px; height: 7px; transform: rotate(45deg); border: 1.5px solid var(--ww-gold); }

.ww .btn { color: var(--ww-silver); background: color-mix(in srgb, var(--ww-silver) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--ww-gold) 40%, transparent); box-shadow: none; }
.ww .btn-primary { color: var(--ww-ink); border-color: var(--ww-gold); font-weight: 800;
  background: linear-gradient(180deg, color-mix(in srgb, var(--ww-gold) 70%, white), var(--ww-gold));
  box-shadow: 0 0 22px color-mix(in srgb, var(--ww-gold) 35%, transparent), 0 6px 16px color-mix(in srgb, black 35%, transparent); }
.ww .btn-danger { color: var(--ww-silver); border-color: var(--ww-wolf);
  background: linear-gradient(180deg, color-mix(in srgb, var(--ww-wolf) 70%, var(--ww-ink)), color-mix(in srgb, var(--ww-wolf) 45%, var(--ww-ink))); }
.ww .btn-wide { width: 100%; }
.ww-sticky { position: sticky; bottom: calc(var(--space-2) + env(safe-area-inset-bottom)); z-index: 3; }

/* Spieler-Auswahl */
.ww-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 150px), 1fr)); gap: var(--space-2); }
.ww-pick { position: relative; display: flex; align-items: center; gap: var(--space-2); min-height: 56px; min-width: 0; padding: var(--space-2);
  border-radius: 14px; text-align: left; cursor: pointer; color: var(--ww-silver);
  background: color-mix(in srgb, var(--ww-ink) 60%, transparent); border: 1.5px solid color-mix(in srgb, var(--ww-silver) 16%, transparent);
  transition: border-color .2s, background .2s, transform .15s; }
.ww-pick:active { transform: scale(.97); }
.ww-pick[aria-pressed="true"] { border-color: var(--ww-gold); background: color-mix(in srgb, var(--ww-gold) 16%, var(--ww-ink));
  box-shadow: 0 0 16px color-mix(in srgb, var(--ww-gold) 25%, transparent); }
.ww-pick.danger[aria-pressed="true"] { border-color: var(--ww-wolf); background: color-mix(in srgb, var(--ww-wolf) 20%, var(--ww-ink));
  box-shadow: 0 0 16px color-mix(in srgb, var(--ww-wolf) 30%, transparent); }
.ww-pick:disabled { opacity: .45; cursor: default; }
.ww-pick.none { grid-column: 1 / -1; justify-content: center; border-style: dashed; }
.ww-pick .nm { font-weight: 800; overflow-wrap: anywhere; min-width: 0; line-height: 1.15; }
.ww-pick .sub { display: block; font-weight: 600; font-size: .72rem; color: color-mix(in srgb, var(--ww-silver) 65%, transparent); }
.ww-ava { flex: none; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 900; font-size: .95rem;
  color: var(--ww-ink); background: linear-gradient(160deg, var(--ww-moon), color-mix(in srgb, var(--ww-gold) 70%, var(--ww-moon)));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ww-ink) 80%, transparent); }
.ww-tags { position: absolute; top: -8px; right: 6px; display: flex; gap: 3px; }
.ww-tags span { font-size: .64rem; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: var(--ww-wolf); color: var(--ww-silver);
  max-width: 80px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Lebende/Ausgeschiedene */
.ww-people { display: flex; flex-wrap: wrap; gap: 6px; }
.ww-person { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 999px; font-weight: 700; font-size: .9rem;
  background: color-mix(in srgb, var(--ww-ink) 55%, transparent); border: 1px solid color-mix(in srgb, var(--ww-silver) 14%, transparent); max-width: 100%; }
.ww-person .ww-ava { width: 26px; height: 26px; font-size: .75rem; }
.ww-person.dead { opacity: .55; text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ww-wolf) 70%, transparent); }
.ww-person.dead .ww-ava { background: color-mix(in srgb, var(--ww-silver) 30%, var(--ww-ink)); }
.ww-person small { font-weight: 600; opacity: .85; text-decoration: none; }
.ww-person.me { border-color: color-mix(in srgb, var(--ww-gold) 55%, transparent); }

/* Eigene Karte (klein) */
.ww-mine { display: flex; align-items: center; gap: var(--space-3); }
.ww-mine .txt { display: grid; gap: var(--space-2); min-width: 0; }
.ww-peek { justify-self: start; }

/* Nacht */
.ww-hero { display: grid; justify-items: center; gap: var(--space-2); text-align: center; padding-top: var(--space-2); }
.ww-hero .icon { width: 84px; height: 84px; }
.ww-hero .icon svg { width: 100%; height: 100%; display: block; }
.ww-hero .icon.pulse { animation: ww-glow 4s ease-in-out infinite; }
@keyframes ww-glow { 50% { transform: scale(1.06); opacity: .85; } }
.ww-steps { display: flex; justify-content: center; gap: var(--space-2); flex-wrap: wrap; }
.ww-steps span { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; font-size: 1.1rem; opacity: .4;
  background: color-mix(in srgb, var(--ww-ink) 60%, transparent); border: 1px solid color-mix(in srgb, var(--ww-gold) 25%, transparent);
  transition: opacity .4s, transform .4s; }
.ww-steps span.done { opacity: .7; }
.ww-steps span.now { opacity: 1; transform: scale(1.18); border-color: var(--ww-gold);
  box-shadow: 0 0 18px color-mix(in srgb, var(--ww-gold) 45%, transparent); }
.ww-sleep { display: grid; gap: var(--space-2); text-align: center; }
.ww-sleep b { font-size: 1.15rem; color: var(--ww-moon); }
.ww-zzz { font-size: 1.6rem; letter-spacing: .3em; color: var(--ww-moon); opacity: .8; animation: ww-zzz 3.2s ease-in-out infinite; }
@keyframes ww-zzz { 50% { opacity: .3; transform: translateY(-4px); } }
.ww-act { --c: var(--ww-gold); border-color: color-mix(in srgb, var(--c) 70%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 25%, transparent), 0 0 40px color-mix(in srgb, var(--c) 22%, transparent), 0 10px 30px color-mix(in srgb, black 40%, transparent); }
.ww-act-head { display: flex; align-items: center; gap: var(--space-3); }
.ww-act-head .art { flex: none; width: 58px; height: 58px; border-radius: 50%; overflow: hidden; border: 1.5px solid var(--ww-gold);
  background: var(--ww-ink); box-shadow: 0 0 18px color-mix(in srgb, var(--c) 40%, transparent); }
.ww-act-head .art svg { width: 100%; height: 100%; display: block; }
.ww-act-head p { margin: 2px 0 0; }

/* Seherin: Ergebnis */
.ww-vision { --c: var(--ww-village); }
.ww-vision.wolf { --c: var(--ww-wolf); }
.ww-face.ww-vision-face { justify-content: center; gap: 6%; text-align: center; --ww-tint: var(--c); }
.ww-vision-face .big { font-size: 3.2em; line-height: 1; filter: drop-shadow(0 0 14px var(--c)); z-index: 1; }
.ww-vision-face .who { font-size: 1.25em; font-weight: 900; color: var(--ww-silver); z-index: 1; overflow-wrap: anywhere; }
.ww-vision-face .what { font-size: 1.05em; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: var(--c); z-index: 1; }

/* Hexe */
.ww-potions { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.ww-potion { display: grid; justify-items: center; gap: 4px; padding: var(--space-3) var(--space-2); border-radius: 14px; cursor: pointer;
  color: var(--ww-silver); background: color-mix(in srgb, var(--ww-ink) 60%, transparent); --c: var(--fun-4);
  border: 1.5px solid color-mix(in srgb, var(--c) 40%, transparent); min-height: 92px; }
.ww-potion.poison { --c: var(--fun-6); }
.ww-potion b { font-size: .95rem; }
.ww-potion span { font-size: .75rem; opacity: .75; }
.ww-potion .em { font-size: 1.8rem; }
.ww-potion[aria-pressed="true"] { background: color-mix(in srgb, var(--c) 24%, var(--ww-ink)); border-color: var(--c);
  box-shadow: 0 0 20px color-mix(in srgb, var(--c) 35%, transparent); }
.ww-potion:disabled { opacity: .35; cursor: default; }
.ww-victim { text-align: center; padding: var(--space-3); border-radius: 14px; background: color-mix(in srgb, var(--ww-wolf) 14%, var(--ww-ink));
  border: 1px solid color-mix(in srgb, var(--ww-wolf) 45%, transparent); }
.ww-victim b { display: block; font-size: 1.3rem; overflow-wrap: anywhere; }

/* Gedrückt halten (Tabellen, Geisterblick) */
.ww-hold { position: relative; border-radius: 14px; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; cursor: pointer; }
.ww-hold .content { filter: blur(9px); opacity: .35; transition: filter .2s, opacity .2s; pointer-events: none; }
.ww-hold.open .content { filter: none; opacity: 1; }
.ww-hold .veil { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; gap: 4px; font-weight: 800; color: var(--ww-gold);
  transition: opacity .2s; padding: var(--space-2); }
.ww-hold.open .veil { opacity: 0; }

/* Tag */
.ww-news { display: grid; gap: var(--space-2); }
.ww-dead { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3); border-radius: 14px;
  background: color-mix(in srgb, var(--ww-ink) 60%, transparent); border: 1px solid color-mix(in srgb, var(--ww-wolf) 35%, transparent); }
.ww-dead .art { flex: none; width: 50px; height: 50px; border-radius: 50%; overflow: hidden; border: 1.5px solid var(--ww-gold); background: var(--ww-ink); }
.ww-dead .art svg { width: 100%; height: 100%; display: block; }
.ww-dead .art.unknown { display: grid; place-items: center; font-size: 1.5rem; }
.ww-dead b { font-size: 1.1rem; overflow-wrap: anywhere; }
.ww-dead span { display: block; font-size: .85rem; opacity: .8; }
.ww-calm { text-align: center; padding: var(--space-5) var(--space-4); }
.ww-calm .big { font-size: clamp(1.25rem, 6vw, 1.6rem); font-weight: 900; line-height: 1.25; color: var(--ww-moon); }
.ww-tally { display: grid; gap: 6px; }
.ww-tally div { display: grid; grid-template-columns: 1fr auto; gap: 2px var(--space-2); font-size: .9rem; }
.ww-tally small { grid-column: 1 / -1; opacity: .7; }
.ww-tally .bar { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: color-mix(in srgb, var(--ww-silver) 12%, transparent); overflow: hidden; }
.ww-tally .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--ww-gold), var(--ww-wolf)); border-radius: 3px; }
.ww-dots { display: flex; justify-content: center; gap: 6px; flex-wrap: wrap; }
.ww-dots i { width: 10px; height: 10px; border-radius: 50%; background: color-mix(in srgb, var(--ww-silver) 18%, transparent); transition: background .3s; }
.ww-dots i.on { background: var(--ww-gold); box-shadow: 0 0 8px var(--ww-gold); }

/* Vorbereitung */
.ww-title { display: grid; justify-items: center; gap: var(--space-1); text-align: center; padding-top: var(--space-2); }
.ww-title h2 { margin: 0; font-size: clamp(2.2rem, 11vw, 3rem); font-weight: 900; letter-spacing: .24em; padding-left: .24em; text-transform: uppercase;
  color: var(--ww-gold); text-shadow: 0 0 28px color-mix(in srgb, var(--ww-gold) 40%, transparent); }
.ww-fan { display: flex; justify-content: center; height: 150px; margin: var(--space-2) 0 var(--space-1); }
.ww-fan > * { width: 92px; font-size: 7px; flex: none; margin: 0 -22px; transform-origin: 50% 120%;
  transform: rotate(var(--r)) translateY(var(--y)); transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.ww-opts { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.ww-opt { display: grid; gap: 3px; text-align: left; align-content: start; padding: var(--space-3); border-radius: 14px; cursor: pointer;
  color: var(--ww-silver); background: color-mix(in srgb, var(--ww-ink) 55%, transparent); border: 1.5px solid color-mix(in srgb, var(--ww-silver) 15%, transparent); min-height: var(--tap); }
.ww-opt b { font-weight: 800; }
.ww-opt span { font-size: .76rem; opacity: .72; line-height: 1.3; }
.ww-opt[aria-pressed="true"] { border-color: var(--ww-gold); background: color-mix(in srgb, var(--ww-gold) 14%, var(--ww-ink)); }
.ww-opt:disabled { cursor: default; }
.ww-roles { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.ww-role { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2); border-radius: 14px; cursor: pointer; text-align: left; min-width: 0;
  color: var(--ww-silver); background: color-mix(in srgb, var(--ww-ink) 55%, transparent); border: 1.5px solid color-mix(in srgb, var(--ww-silver) 14%, transparent);
  transition: opacity .2s, border-color .2s; min-height: 64px; }
.ww-role .art { flex: none; width: 46px; height: 46px; border-radius: 50%; overflow: hidden; border: 1.5px solid color-mix(in srgb, var(--ww-gold) 50%, transparent);
  background: var(--ww-ink); filter: grayscale(.9); opacity: .6; transition: filter .3s, opacity .3s; }
.ww-role .art svg { width: 100%; height: 100%; display: block; }
.ww-role b { display: block; font-size: .92rem; }
.ww-role small { display: block; font-size: .7rem; opacity: .7; }
.ww-role[aria-pressed="true"] { border-color: var(--c); background: color-mix(in srgb, var(--c) 14%, var(--ww-ink)); }
.ww-role[aria-pressed="true"] .art { filter: none; opacity: 1; border-color: var(--ww-gold); box-shadow: 0 0 14px color-mix(in srgb, var(--c) 45%, transparent); }
.ww-role:disabled { cursor: default; }
.ww-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: var(--tap); }
.ww-row + .ww-row { border-top: 1px solid color-mix(in srgb, var(--ww-silver) 10%, transparent); padding-top: var(--space-2); }
.ww-row .lbl { display: grid; min-width: 0; }
.ww-row .lbl small { opacity: .7; font-size: .8rem; }
.ww-stepper { display: flex; align-items: center; gap: var(--space-1); flex: none; }
.ww-stepper output { min-width: 4.4rem; text-align: center; font-weight: 900; font-size: 1.05rem; color: var(--ww-gold); }
.ww-stepper .btn { width: var(--tap); padding: 0; font-size: 1.3rem; }
.ww-toggle { position: relative; width: 54px; height: 32px; flex: none; border-radius: 999px; padding: 0; cursor: pointer;
  border: 1px solid color-mix(in srgb, var(--ww-silver) 25%, transparent); background: color-mix(in srgb, var(--ww-ink) 70%, transparent); }
.ww-toggle::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%;
  background: color-mix(in srgb, var(--ww-silver) 45%, transparent); transition: transform .2s; }
.ww-toggle[aria-checked="true"] { border-color: var(--ww-gold); background: color-mix(in srgb, var(--ww-gold) 25%, var(--ww-ink)); }
.ww-toggle[aria-checked="true"]::after { transform: translateX(22px); background: var(--ww-gold); }
.ww-toggle:disabled { cursor: default; }
.ww-warn { margin: 0; padding: var(--space-2) var(--space-3); border-radius: 12px; font-size: .88rem; font-weight: 700; text-align: center;
  background: color-mix(in srgb, var(--ww-wolf) 18%, var(--ww-ink)); border: 1px solid color-mix(in srgb, var(--ww-wolf) 50%, transparent); }
.ww-deck { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.ww-deck span { font-size: .8rem; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: color-mix(in srgb, var(--c) 18%, var(--ww-ink));
  border: 1px solid color-mix(in srgb, var(--c) 50%, transparent); }

/* Spielleiter */
.ww-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 16px; background: color-mix(in srgb, var(--ww-ink) 70%, transparent); }
.ww-seg button { min-height: var(--tap); border-radius: 12px; border: 0; cursor: pointer; font-weight: 800; color: var(--ww-silver); background: transparent; }
.ww-seg button[aria-pressed="true"] { color: var(--ww-ink); background: linear-gradient(180deg, color-mix(in srgb, var(--ww-gold) 70%, white), var(--ww-gold)); }
.ww-ltable { display: grid; gap: 6px; }
.ww-lrow { display: flex; align-items: center; gap: var(--space-2); padding: 6px 6px 6px 8px; border-radius: 12px;
  background: color-mix(in srgb, var(--ww-ink) 55%, transparent); }
.ww-lrow .nm { flex: 1; min-width: 0; font-weight: 800; overflow-wrap: anywhere; }
.ww-lrow .rl { font-size: .8rem; font-weight: 700; color: var(--c); }
.ww-lrow.dead .nm { opacity: .5; text-decoration: line-through; }
.ww-lrow .btn { min-height: 40px; padding: 0 var(--space-3); font-size: .85rem; }
.ww-ltable .rl { visibility: hidden; }
.ww-ltable.peek .rl { visibility: visible; }
.ww-order { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; counter-reset: s; }
.ww-order li { display: flex; gap: var(--space-2); align-items: baseline; padding: 6px 0; border-top: 1px solid color-mix(in srgb, var(--ww-silver) 8%, transparent); }
.ww-order li:first-child { border-top: 0; }
.ww-order li::before { counter-increment: s; content: counter(s); flex: none; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
  font-size: .75rem; font-weight: 900; color: var(--ww-ink); background: var(--ww-gold); }
.ww-order small { opacity: .75; }

/* Ende */
.ww-win { text-align: center; display: grid; gap: var(--space-2); justify-items: center; padding: var(--space-5) var(--space-3);
  --c: var(--ww-gold); border-color: var(--c);
  background: radial-gradient(80% 60% at 50% 0%, color-mix(in srgb, var(--c) 28%, transparent), transparent 70%),
    linear-gradient(180deg, color-mix(in srgb, var(--ww-night) 80%, transparent), color-mix(in srgb, var(--ww-ink) 85%, transparent)); }
.ww-win.dorf { --c: var(--ww-village); } .ww-win.wolf { --c: var(--ww-wolf); }
.ww-win.paar { --c: color-mix(in srgb, var(--fun-1) 55%, var(--fun-6)); }
.ww-win .em { font-size: 3.4rem; line-height: 1; filter: drop-shadow(0 0 20px var(--c)); animation: ww-pop .8s cubic-bezier(.2,1.4,.3,1) both; }
@keyframes ww-pop { from { transform: scale(.3); opacity: 0; } }
.ww-win h2 { margin: 0; font-size: clamp(1.45rem, 7vw, 2rem); font-weight: 900; line-height: 1.15; color: var(--ww-moon); }
.ww-reveal { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: var(--space-3) var(--space-2); justify-items: center; }
.ww-rv { display: grid; gap: 4px; justify-items: center; width: 100%; max-width: 104px; position: relative; }
.ww-rv .ww-flip { width: 100%; font-size: 6.5px; cursor: default; }
.ww-rv.win .ww-flip { filter: drop-shadow(0 0 12px color-mix(in srgb, var(--ww-gold) 55%, transparent)); }
.ww-rv.dead .ww-flip { filter: grayscale(.55) brightness(.8); }
.ww-rv .who { font-size: .82rem; font-weight: 800; text-align: center; overflow-wrap: anywhere; line-height: 1.15; }
.ww-rv .who small { display: block; font-weight: 600; opacity: .7; }
.ww-rv .heart { position: absolute; top: -8px; right: -4px; font-size: 1.2rem; z-index: 2; filter: drop-shadow(0 0 6px var(--fun-1)); }

/* Übergänge */
.ww-main.enter > * { animation: ww-in .7s cubic-bezier(.2,.8,.2,1) both; }
.ww-main.enter > *:nth-child(2) { animation-delay: .08s; }
.ww-main.enter > *:nth-child(3) { animation-delay: .16s; }
.ww-main.enter > *:nth-child(4) { animation-delay: .24s; }
.ww-main.enter > *:nth-child(n+5) { animation-delay: .3s; }
@keyframes ww-in { from { opacity: 0; transform: translateY(14px); } }

@media (prefers-reduced-motion: reduce) {
  .ww-stars, .ww-fog, .ww-zzz, .ww-hero .icon.pulse, .ww-win .em, .ww-main.enter > * { animation: none; }
  .ww-bg-day, .ww-stars, .ww-moon, .ww-sun, .ww-fan > *, .ww-hold .content { transition: none; }
}
${CARD_CSS}
`;

const STEP_ICON: Record<NightStep, string> = { amor: "💘", wolves: "🐺", seherin: "🔮", hexe: "🧪" };
const WIN_ICON: Record<Winner, string> = { dorf: "🏡", wolf: "🐺", paar: "💘", none: "🕯️" };

function svgSpan(markup: string, cls: string): HTMLElement {
  const s = h("span", { class: cls });
  s.innerHTML = markup;
  return s;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("waswolf", CSS);
  const sfx = new Sfx();

  const sky = h(
    "div",
    { class: "ww-sky", "aria-hidden": "true" },
    h("div", { class: "ww-bg-night" }),
    h("div", { class: "ww-bg-day" }),
    h("div", { class: "ww-stars" }),
    h("div", { class: "ww-stars b" }),
    svgSpan(MOON, "ww-moon"),
    svgSpan(SUN, "ww-sun"),
    h("div", { class: "ww-fog" }),
    svgSpan(PINES, "ww-pines"),
  );
  const badge = h("span", { class: "ww-badge" });
  const soundBtn = h("button", { class: "ww-sound", type: "button" });
  const top = h("div", { class: "ww-top" }, badge, soundBtn);
  const main = h("div", { class: "ww-main" });
  const wrap = h("div", { class: "ww" }, sky, top, main);
  root.append(wrap);

  const unlock = () => sfx.unlock();
  wrap.addEventListener("pointerdown", unlock);

  const paintSound = () => {
    soundBtn.textContent = sfx.enabled ? "🔔" : "🔕";
    soundBtn.setAttribute("aria-label", sfx.enabled ? "Ton aus" : "Ton an");
    soundBtn.title = sfx.enabled ? "Ton aus" : "Ton an (dezent; standardmäßig nur beim Host)";
  };
  soundBtn.addEventListener("click", () => {
    const on = sfx.toggle();
    paintSound();
    api.toast(on ? "Ton an – dezente Nachtklänge" : "Ton aus");
    if (on) sfx.tick();
  });

  let st: S | null = null;
  let key = "";
  let lastTime: "night" | "day" | null = null;
  /** lokale Auswahl (wird bei Bildschirmwechsel zurückgesetzt) */
  let sel: string[] = [];
  let heal = false;
  let poison: string | null = null;
  let hunch: string | null = null;
  let banishOpen = false;
  let visionShown = "";
  const timers: number[] = [];
  const cleanups: (() => void)[] = [];

  // Eigene Karte (bleibt über Bildschirme hinweg dieselbe, damit Gedrückthalten nicht abbricht)
  let myCard: FlipCard | null = null;
  let myCardSig = "";
  let myCardSmall: FlipCard | null = null;

  const send = (m: Move) => {
    sfx.unlock();
    api.sendMove(m);
  };
  const v = () => st!.view;
  const isHost = () => !!st && st.view.hostId === st.you;
  const nameOf = (id: string | null | undefined) => st?.players.find((p) => p.id === id)?.name ?? "?";
  const initial = (id: string) => (nameOf(id).trim()[0] ?? "?").toUpperCase();
  const ava = (id: string) => h("span", { class: "ww-ava", "aria-hidden": "true" }, initial(id));

  // Alle offenen Karten zu, sobald irgendwo losgelassen wird (Sicherheit bei Neuzeichnen)
  const closeAll = () => {
    myCard?.close();
    myCardSmall?.close();
    for (const el of wrap.querySelectorAll(".ww-hold.open")) el.classList.remove("open");
  };
  window.addEventListener("pointerup", closeAll);
  window.addEventListener("blur", closeAll);

  // ================================================================ Bausteine

  function cardLines(): { lines: (string | Node)[]; team?: "solo" } {
    const me = v().me;
    const lines: (string | Node)[] = [];
    let team: "solo" | undefined;
    if (me.role === "wolf") {
      lines.push(me.pack.length ? `🐺 Dein Rudel: ${me.pack.map(nameOf).join(", ")}` : "🐺 Du jagst allein.");
    }
    if (me.lover) {
      lines.push(`💘 Verliebt in ${nameOf(me.lover)}`);
      if (me.role === "wolf" && !me.pack.includes(me.lover)) {
        team = "solo";
        lines.push("Ihr gewinnt nur, wenn ihr zwei allein übrig bleibt.");
      }
    }
    if (me.role === "seherin" && me.seen.length) {
      for (const x of me.seen.slice(-3)) lines.push(`Nacht ${x.round}: ${nameOf(x.target)} – ${x.wolf ? "🐺 Werwolf" : "🏡 Dorf"}`);
    }
    if (me.potions) {
      lines.push(`Heiltrank ${me.potions.heal ? "✓" : "✗"} · Gifttrank ${me.potions.poison ? "✓" : "✗"}`);
    }
    return { lines, team };
  }

  function ensureCards(): void {
    const me = v().me;
    if (!me.role) return;
    const { lines, team } = cardLines();
    const sig = `${me.role}|${team ?? ""}|${lines.map((l) => (typeof l === "string" ? l : "")).join("|")}`;
    if (sig === myCardSig && myCard) return;
    myCardSig = sig;
    const wasOpen = myCard?.el.classList.contains("open");
    myCard?.destroy();
    myCardSmall?.destroy();
    myCard = flipCard(roleFace(me.role, { lines, team }), { size: "lg", label: "Gedrückt halten" });
    myCardSmall = flipCard(roleFace(me.role, { lines, team, compact: true }), { size: "sm", label: "Halten" });
    if (wasOpen) myCard.peek(1500);
  }

  /** kleine eigene Karte + „Blick“-Knopf (Tag, Nacht, Abstimmung …) */
  function mineRow(text?: string): HTMLElement | null {
    const me = v().me;
    if (!me.role || !myCardSmall) return null;
    const card = myCardSmall;
    return h(
      "section",
      { class: "ww-panel ww-mine" },
      card.el,
      h(
        "div",
        { class: "txt" },
        h("p", { class: "ww-label" }, "Deine Karte"),
        h("span", { class: "muted small" }, text ?? "Gedrückt halten zum Ansehen – loslassen verdeckt sie wieder."),
        h(
          "button",
          { class: "btn btn-small ww-peek", type: "button", onclick: () => card.peek(3000) },
          svgSpan(EYE, ""),
          "Kurzer Blick",
        ),
      ),
    );
  }

  /** Inhalt, der nur beim Gedrückthalten scharf zu sehen ist */
  function holdBox(content: HTMLElement, label: string, onToggle?: (open: boolean) => void): HTMLElement {
    const el = h(
      "div",
      { class: "ww-hold", role: "button", tabindex: "0", "aria-label": label },
      h("div", { class: "content" }, content),
      h("div", { class: "veil" }, h("span", null, svgSpan(EYE, ""), " ", label)),
    );
    let t = 0;
    const open = (e: Event) => {
      e.preventDefault();
      el.classList.add("open");
      onToggle?.(true);
      clearTimeout(t);
      t = window.setTimeout(close, 8000);
    };
    const close = () => {
      clearTimeout(t);
      if (!el.classList.contains("open")) return;
      el.classList.remove("open");
      onToggle?.(false);
    };
    el.addEventListener("pointerdown", open);
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(ev, close);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => (e.key === " " || e.key === "Enter") && !e.repeat && open(e));
    el.addEventListener("keyup", (e) => (e.key === " " || e.key === "Enter") && close());
    cleanups.push(() => clearTimeout(t));
    return el;
  }

  function pickGrid(
    ids: string[],
    opts: {
      selected: (id: string) => boolean;
      onPick: (id: string) => void;
      danger?: boolean;
      tags?: (id: string) => string[];
      sub?: (id: string) => string | null;
      disabled?: boolean;
    },
  ): HTMLElement {
    return h(
      "div",
      { class: "ww-grid" },
      ids.map((id) => {
        const tags = opts.tags?.(id) ?? [];
        const sub = opts.sub?.(id);
        return h(
          "button",
          {
            type: "button",
            class: `ww-pick${opts.danger ? " danger" : ""}`,
            "aria-pressed": String(opts.selected(id)),
            disabled: opts.disabled,
            onclick: () => {
              sfx.tick();
              opts.onPick(id);
            },
          },
          ava(id),
          h("span", { class: "nm" }, nameOf(id), id === st!.you ? h("span", { class: "sub" }, "du") : null, sub ? h("span", { class: "sub" }, sub) : null),
          tags.length ? h("span", { class: "ww-tags" }, tags.map((t) => h("span", null, t))) : null,
        );
      }),
    );
  }

  function people(ids: string[], dead = false): HTMLElement {
    const deaths = new Map(v().deaths.map((d) => [d.id, d]));
    return h(
      "div",
      { class: "ww-people" },
      ids.map((id) => {
        const role = deaths.get(id)?.role ?? (v().ghost ? v().ghost![id] : null);
        return h(
          "span",
          { class: `ww-person${dead ? " dead" : ""}${id === st!.you ? " me" : ""}` },
          ava(id),
          nameOf(id),
          dead && role ? h("small", null, ` ${ROLES[role].icon}`) : null,
        );
      }),
    );
  }

  function statusPanel(): HTMLElement {
    const vv = v();
    const dead = vv.deaths.map((d) => d.id);
    return h(
      "section",
      { class: "ww-panel" },
      h("p", { class: "ww-label" }, `Im Dorf · ${vv.alive.length} leben`),
      people(vv.alive),
      dead.length ? h("p", { class: "ww-label" }, "Ausgeschieden") : null,
      dead.length ? people(dead, true) : null,
    );
  }

  function ghostPanel(): HTMLElement | null {
    const vv = v();
    if (!vv.ghost) return null;
    const list = h(
      "div",
      { class: "ww-ltable peek" },
      Object.entries(vv.ghost).map(([id, r]) =>
        h(
          "div",
          { class: `ww-lrow${vv.alive.includes(id) ? "" : " dead"}`, style: `--c:${TINT[r]}` },
          h("span", { class: "nm" }, nameOf(id)),
          h("span", { class: "rl" }, `${ROLES[r].icon} ${ROLES[r].name}`),
        ),
      ),
    );
    return h(
      "section",
      { class: "ww-panel" },
      h("p", { class: "ww-label" }, "👻 Geisterblick"),
      h("p", { class: "muted small", style: "margin:0" }, "Du bist ausgeschieden und darfst alle Rollen sehen. Psst – kein Wort zur Runde!"),
      holdBox(list, "Gedrückt halten"),
    );
  }

  function deadNote(): HTMLElement | null {
    if (!v().me.role || v().me.alive) return null;
    return h(
      "section",
      { class: "ww-panel ww-center" },
      h("b", null, "👻 Du bist ausgeschieden"),
      h("span", { class: "muted small" }, "Fiebere still mit – ohne der Runde etwas zu verraten."),
    );
  }

  // ================================================================ Vorbereitung

  function prepScreen(): HTMLElement[] {
    const vv = v();
    const set = vv.settings;
    const host = isHost();
    const n = st!.players.length;
    const m = rolePlayers(n, set.mode);
    const patch = (p: Partial<Settings>) => send({ type: "settings", patch: p });
    const deck = buildDeck(set, n);
    const wolves = Math.min(set.wolves > 0 ? set.wolves : autoWolves(m), maxWolves(m));

    const opt = (on: boolean, title: string, desc: string, onClick: () => void) =>
      h("button", { type: "button", class: "ww-opt", "aria-pressed": String(on), disabled: !host, onclick: onClick }, h("b", null, title), h("span", null, desc));
    const toggle = (on: boolean, label: string, onClick: () => void) =>
      h("button", { type: "button", class: "ww-toggle", role: "switch", "aria-checked": String(on), "aria-label": label, disabled: !host, onclick: onClick });
    const row = (title: string, sub: string, control: Node) =>
      h("div", { class: "ww-row" }, h("div", { class: "lbl" }, h("b", null, title), h("small", null, sub)), control);

    // Karten-Fächer als Vorschau
    const fanRoles: RoleId[] = ["seherin", "wolf", "amor", "hexe", "jaeger"];
    const fan = h(
      "div",
      { class: "ww-fan", "aria-hidden": "true" },
      fanRoles.map((r, i) => {
        const f = roleFace(r, { compact: true });
        f.style.setProperty("--r", `${(i - 2) * 12}deg`);
        f.style.setProperty("--y", `${Math.abs(i - 2) * 8}px`);
        f.style.zIndex = String(10 - Math.abs(i - 2));
        return f;
      }),
    );

    const stepper = h(
      "div",
      { class: "ww-stepper" },
      h(
        "button",
        {
          class: "btn",
          type: "button",
          "aria-label": "Weniger Werwölfe",
          disabled: !host || set.wolves === 0,
          onclick: () => patch({ wolves: set.wolves <= 1 ? 0 : Math.min(set.wolves, maxWolves(m)) - 1 }),
        },
        "−",
      ),
      h("output", null, set.wolves === 0 ? `Auto · ${wolves}` : String(wolves)),
      h(
        "button",
        {
          class: "btn",
          type: "button",
          "aria-label": "Mehr Werwölfe",
          disabled: !host || (set.wolves > 0 && wolves >= maxWolves(m)),
          onclick: () => patch({ wolves: set.wolves === 0 ? Math.min(wolves + 1, maxWolves(m)) : wolves + 1 }),
        },
        "+",
      ),
    );

    const roles = h(
      "div",
      { class: "ww-roles" },
      SPECIALS.map((r) =>
        h(
          "button",
          {
            type: "button",
            class: "ww-role",
            style: `--c:${TINT[r]}`,
            "aria-pressed": String(set[r]),
            disabled: !host,
            onclick: () => patch({ [r]: !set[r] } as Partial<Settings>),
          },
          h("span", { class: "art" }, roleArt(r)),
          h("span", null, h("b", null, ROLES[r].name), h("small", null, set[r] ? "im Spiel" : "nicht dabei")),
        ),
      ),
    );

    const deckChips =
      typeof deck === "string"
        ? h("p", { class: "ww-warn" }, deck)
        : h(
            "div",
            { class: "ww-deck" },
            (Object.keys(ROLES) as RoleId[])
              .map((r) => [r, deck.filter((x) => x === r).length] as const)
              .filter(([, c]) => c > 0)
              .map(([r, c]) => h("span", { style: `--c:${TINT[r]}` }, `${c > 1 ? `${c}× ` : ""}${ROLES[r].icon} ${ROLES[r].name}`)),
          );

    return [
      h(
        "div",
        { class: "ww-title" },
        fan,
        h("h2", null, "Waswolf"),
        h("div", { class: "ww-orn" }, h("i")),
        h("p", { class: "ww-lead" }, host ? "Bereite das Dorf vor – dann wird es Nacht." : "Der Host bereitet das Dorf vor …"),
      ),
      h(
        "section",
        { class: "ww-panel" },
        h("p", { class: "ww-label" }, "Moderation"),
        h(
          "div",
          { class: "ww-opts" },
          opt(set.mode === "app", "🌙 App moderiert", "Die App führt Schritt für Schritt durch jede Nacht.", () => patch({ mode: "app" })),
          opt(set.mode === "leiter", "📜 Spielleiter", "Der Host liest selbst vor, sieht alle Karten und verwaltet den Status.", () =>
            patch({ mode: "leiter" }),
          ),
        ),
      ),
      h(
        "section",
        { class: "ww-panel" },
        h("p", { class: "ww-label" }, `Rollen · ${m} Karten`),
        row("Werwölfe", set.wolves === 0 ? "Automatisch passend zur Runde" : "Fest eingestellt", stepper),
        roles,
        deckChips,
      ),
      h(
        "section",
        { class: "ww-panel" },
        h("p", { class: "ww-label" }, "Am Tag"),
        set.mode === "app"
          ? h(
              "div",
              { class: "ww-opts" },
              opt(set.vote === "live", "🙋 Live im Raum", "Ihr stimmt per Handzeichen ab, der Host trägt das Ergebnis ein.", () => patch({ vote: "live" })),
              opt(set.vote === "digital", "📱 Auf dem Handy", "Jeder stimmt geheim auf seinem Handy ab.", () => patch({ vote: "digital" })),
            )
          : null,
        row("Rolle beim Ausscheiden zeigen", "Alle sehen, wer da gegangen ist", toggle(set.revealDead, "Rolle zeigen", () => patch({ revealDead: !set.revealDead }))),
        row("Geisterblick", "Ausgeschiedene dürfen alle Rollen sehen", toggle(set.ghosts, "Geisterblick", () => patch({ ghosts: !set.ghosts }))),
      ),
      host
        ? h(
            "div",
            { class: "ww-sticky" },
            h(
              "button",
              { class: "btn btn-primary btn-lg btn-wide", type: "button", disabled: typeof deck === "string", onclick: () => send({ type: "start" }) },
              "🃏 Karten austeilen",
            ),
          )
        : h("p", { class: "muted ww-center small" }, "Sobald der Host austeilt, bekommst du deine geheime Karte."),
    ];
  }

  // ================================================================ Karte ansehen

  function revealScreen(): HTMLElement[] {
    const vv = v();
    const me = vv.me;
    const ready = vv.ready.includes(st!.you);
    const holders = Object.keys(vv.deck).length ? st!.players.filter((p) => p.id !== vv.leader).map((p) => p.id) : [];
    const dots = h(
      "div",
      { class: "ww-dots", "aria-label": `${vv.ready.length} von ${holders.length} bereit` },
      holders.map((id) => h("i", { class: vv.ready.includes(id) ? "on" : "" })),
    );
    const force =
      isHost() && vv.ready.length < holders.length
        ? h(
            "button",
            { class: "btn btn-small", type: "button", onclick: () => send({ type: "forceStart" }) },
            vv.settings.mode === "leiter" ? "Trotzdem anfangen" : "Trotzdem – es wird Nacht",
          )
        : null;

    if (vv.leader === st!.you) {
      return [
        h("div", { class: "ww-hero" }, h("p", { class: "ww-label" }, "Spielleiter"), h("h2", { class: "ww-h1" }, "📜 Du leitest das Spiel")),
        h("p", { class: "ww-lead" }, "Alle schauen gerade auf ihre Karte. Danach bekommst du die Übersicht aller Rollen."),
        h("section", { class: "ww-panel ww-center" }, h("p", { class: "ww-label" }, `${vv.ready.length} / ${holders.length} bereit`), dots, force),
      ];
    }
    if (!me.role || !myCard) return [h("p", { class: "ww-lead" }, "Karten werden ausgeteilt …")];
    const card = myCard;
    return [
      h(
        "div",
        { class: "ww-hero" },
        h("p", { class: "ww-label" }, "Deine geheime Rolle"),
        h("p", { class: "ww-lead" }, "Halte die Karte gedrückt – so sieht nur du sie. Loslassen klappt sie wieder zu."),
      ),
      card.el,
      h(
        "div",
        { class: "btn-row" },
        h("button", { class: "btn btn-small", type: "button", onclick: () => card.peek(3000) }, svgSpan(EYE, ""), "Kurzer Blick (3 s)"),
      ),
      h(
        "section",
        { class: "ww-panel ww-center" },
        ready
          ? h("b", null, "✓ Bereit – warte auf die anderen …")
          : h(
              "button",
              { class: "btn btn-primary btn-lg btn-wide", type: "button", onclick: () => send({ type: "ready" }) },
              "Ich kenne meine Rolle",
            ),
        dots,
        h("span", { class: "muted small" }, `${vv.ready.length} von ${holders.length} bereit`),
        force,
      ),
    ];
  }

  // ================================================================ Nacht

  function stepsRow(): HTMLElement {
    const vv = v();
    const roles = Object.keys(vv.deck) as RoleId[];
    const steps = nightSteps(roles, vv.round === 1);
    const idx = vv.step ? steps.indexOf(vv.step) : steps.length;
    return h(
      "div",
      { class: "ww-steps", "aria-hidden": "true" },
      steps.map((s, i) => h("span", { class: i < idx ? "done" : i === idx ? "now" : "" }, STEP_ICON[s])),
      h("span", { class: idx >= steps.length ? "now" : "" }, "🌅"),
    );
  }

  function actHead(role: RoleId, title: string, text: string): HTMLElement {
    return h(
      "div",
      { class: "ww-act-head" },
      h("span", { class: "art" }, roleArt(role)),
      h("div", null, h("b", { class: "ww-h2" }, title), h("p", { class: "muted small" }, text)),
    );
  }

  function actionPanel(a: Action): HTMLElement {
    const panel = (role: RoleId, ...children: (Node | null)[]) =>
      h("section", { class: "ww-panel ww-act", style: `--c:${TINT[role]}` }, children);
    switch (a.kind) {
      case "amor": {
        const toggle = (id: string) => {
          sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id].slice(-2);
          render();
        };
        return panel(
          "amor",
          actHead("amor", "Du bist dran, Amor!", "Wähle zwei Spieler, die sich unsterblich verlieben – du darfst dich auch selbst wählen."),
          pickGrid(a.targets, { selected: (id) => sel.includes(id), onPick: toggle }),
          h(
            "button",
            {
              class: "btn btn-primary btn-wide",
              type: "button",
              disabled: sel.length !== 2,
              onclick: () => send({ type: "amor", a: sel[0], b: sel[1] }),
            },
            sel.length === 2 ? `💘 ${nameOf(sel[0])} & ${nameOf(sel[1])} verlieben` : `Noch ${2 - sel.length} wählen`,
          ),
        );
      }
      case "wolves": {
        const mine = a.votes[st!.you];
        const pack = v().me.pack.filter((id) => v().alive.includes(id));
        const tags = (id: string) =>
          Object.entries(a.votes)
            .filter(([w, t]) => t === id && w !== st!.you)
            .map(([w]) => nameOf(w));
        const agreed = pack.length > 0 && mine && pack.every((w) => a.votes[w] === mine);
        return panel(
          "wolf",
          actHead(
            "wolf",
            "Das Rudel jagt",
            pack.length
              ? `Einigt euch auf ein Opfer – erst wenn alle Wölfe dasselbe wählen, geht es weiter. Rudel: ${pack.map(nameOf).join(", ")}.`
              : "Du jagst allein. Wähle dein Opfer.",
          ),
          pickGrid(a.targets, {
            selected: (id) => mine === id,
            onPick: (id) => send({ type: "wolf", target: id }),
            danger: true,
            tags,
          }),
          mine && !agreed && pack.length ? h("p", { class: "muted small ww-center", style: "margin:0" }, "Warte, bis das Rudel sich einig ist …") : null,
        );
      }
      case "seherin": {
        if (!a.pick) {
          return panel(
            "seherin",
            actHead("seherin", "Blick in die Kugel", "Wessen wahre Natur willst du heute Nacht sehen?"),
            pickGrid(a.targets, { selected: () => false, onPick: (id) => send({ type: "seer", target: id }) }),
          );
        }
        const pick = a.pick;
        const face = h(
          "div",
          { class: `ww-face ww-vision-face ww-vision${pick.wolf ? " wolf" : ""}` },
          h("div", { class: "big" }, pick.wolf ? "🐺" : "🏡"),
          h("div", { class: "who" }, nameOf(pick.target)),
          h("div", { class: "what" }, pick.wolf ? "ist ein Werwolf!" : "gehört zum Dorf"),
          h("div", { class: "ww-shine", "aria-hidden": "true" }),
        );
        const card = flipCard(face, { size: "md", label: "Halten: Vision", maxOpenMs: 5000 });
        cleanups.push(() => card.destroy());
        const sig = `${v().round}:${pick.target}`;
        if (visionShown !== sig) {
          visionShown = sig;
          // Ergebnis einmal kurz zeigen, dann klappt es von selbst zu
          timers.push(window.setTimeout(() => card.peek(4000), 350));
        }
        return panel(
          "seherin",
          actHead("seherin", "Die Kugel antwortet …", "Das Ergebnis blendet sich nach wenigen Sekunden aus. Halte die Karte gedrückt, um es nochmal zu sehen."),
          card.el,
          h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => send({ type: "seerDone" }) }, "Gesehen – Augen zu"),
        );
      }
      case "hexe": {
        const victimBox = h(
          "div",
          { class: "ww-victim" },
          h("span", { class: "muted small" }, "Opfer der Werwölfe heute Nacht"),
          h("b", null, a.victim ? nameOf(a.victim) : "– niemand –"),
        );
        return panel(
          "hexe",
          actHead("hexe", "Die Hexe braut", "Je ein Trank für das ganze Spiel. Du kannst beide, einen oder keinen benutzen."),
          holdBox(victimBox, "Gedrückt halten: Opfer zeigen"),
          h(
            "div",
            { class: "ww-potions" },
            h(
              "button",
              {
                type: "button",
                class: "ww-potion",
                "aria-pressed": String(heal),
                disabled: !a.heal || !a.victim,
                onclick: () => {
                  heal = !heal;
                  render();
                },
              },
              h("span", { class: "em" }, "💚"),
              h("b", null, "Heiltrank"),
              h("span", null, !a.heal ? "verbraucht" : a.victim ? "Opfer retten" : "kein Opfer"),
            ),
            h(
              "button",
              {
                type: "button",
                class: "ww-potion poison",
                "aria-pressed": String(poison !== null),
                disabled: !a.poison,
                onclick: () => {
                  poison = poison === null ? "" : null;
                  render();
                },
              },
              h("span", { class: "em" }, "☠️"),
              h("b", null, "Gifttrank"),
              h("span", null, !a.poison ? "verbraucht" : poison ? nameOf(poison) : "jemanden vergiften"),
            ),
          ),
          poison !== null
            ? pickGrid(a.targets, {
                selected: (id) => poison === id,
                onPick: (id) => {
                  poison = id;
                  render();
                },
                danger: true,
              })
            : null,
          h(
            "button",
            {
              class: "btn btn-primary btn-wide",
              type: "button",
              disabled: poison === "",
              onclick: () => send({ type: "witch", heal, poison: poison || null }),
            },
            heal || poison ? "Tränke einsetzen – Augen zu" : "Nichts tun – Augen zu",
          ),
        );
      }
      case "hunter": {
        return panel(
          "jaeger",
          actHead("jaeger", "Dein letzter Schuss!", "Zeig in der Runde auf jemanden – und tippe ihn hier an. Er scheidet mit dir aus."),
          pickGrid(a.targets, {
            selected: (id) => sel[0] === id,
            onPick: (id) => {
              sel = [id];
              render();
            },
            danger: true,
          }),
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn", type: "button", onclick: () => send({ type: "hunter", target: null }) }, "Niemanden"),
            h(
              "button",
              { class: "btn btn-danger", type: "button", disabled: !sel[0], onclick: () => send({ type: "hunter", target: sel[0] }) },
              sel[0] ? `🏹 ${nameOf(sel[0])} mitreißen` : "Ziel wählen",
            ),
          ),
        );
      }
    }
  }

  function nightScreen(): HTMLElement[] {
    const vv = v();
    const step = vv.step;
    const text = step ? STEP_TEXT[step] : { title: "Die Nacht weicht", line: "Der Morgen graut …" };
    const out: (HTMLElement | null)[] = [
      h(
        "div",
        { class: "ww-hero" },
        stepsRow(),
        h("p", { class: "ww-label" }, `Nacht ${vv.round}`),
        h("h2", { class: "ww-h1" }, text.title),
        h("p", { class: "ww-lead" }, text.line),
      ),
    ];
    if (vv.act) {
      out.push(actionPanel(vv.act));
    } else if (vv.me.role && vv.me.alive) {
      out.push(
        h(
          "section",
          { class: "ww-panel ww-sleep" },
          h("div", { class: "ww-zzz", "aria-hidden": "true" }, "z z z"),
          h("b", null, "Der Mond steht hoch – die Nacht ist still …"),
          h("span", { class: "muted small" }, "Schau nur auf dein eigenes Handy. Wer gerade nicht dran ist, wartet einfach."),
        ),
        h(
          "section",
          { class: "ww-panel" },
          h("p", { class: "ww-label" }, "Bauchgefühl"),
          h(
            "p",
            { class: "muted small", style: "margin:0" },
            "Tipp ruhig auf, wen du verdächtigst – nur für dich. So erkennt niemand am Tippen, wer nachts wach ist.",
          ),
          pickGrid(
            vv.alive.filter((id) => id !== st!.you),
            {
              selected: (id) => hunch === id,
              onPick: (id) => {
                hunch = hunch === id ? null : id;
                render();
              },
            },
          ),
        ),
      );
    } else if (vv.leader !== st!.you) {
      out.push(deadNote(), ghostPanel());
    }
    out.push(mineRow());
    return out.filter((x): x is HTMLElement => !!x);
  }

  function hunterScreen(): HTMLElement[] {
    const vv = v();
    const hid = vv.hunter?.id;
    if (vv.act?.kind === "hunter") {
      return [h("div", { class: "ww-hero" }, h("p", { class: "ww-label" }, "Ein Schuss hallt"), h("h2", { class: "ww-h1" }, "🏹 Jäger")), actionPanel(vv.act)];
    }
    return [
      h(
        "div",
        { class: "ww-hero" },
        h("p", { class: "ww-label" }, "Ein letzter Schuss"),
        h("h2", { class: "ww-h1" }, `${nameOf(hid)} ist der Jäger!`),
        h("p", { class: "ww-lead" }, "Mit letzter Kraft legt der Jäger an. Wen reißt er mit sich?"),
      ),
      h("section", { class: "ww-panel ww-calm" }, h("div", { class: "big" }, "Alle Augen auf den Jäger …")),
      mineRow(),
    ].filter((x): x is HTMLElement => !!x);
  }

  // ================================================================ Tag

  function deathRow(id: string, sub: string): HTMLElement {
    const d = v().deaths.find((x) => x.id === id);
    const role = d?.role ?? null;
    return h(
      "div",
      { class: "ww-dead" },
      role ? h("span", { class: "art" }, roleArt(role)) : h("span", { class: "art unknown" }, "✝"),
      h("div", null, h("b", null, nameOf(id)), h("span", null, role ? `${sub} – war ${ROLES[role].the}` : sub)),
    );
  }

  function dayScreen(): HTMLElement[] {
    const vv = v();
    const host = isHost();
    const news = vv.news;
    const hostBox: HTMLElement | null = !host
      ? null
      : vv.settings.vote === "digital"
        ? h(
            "div",
            { class: "ww-sticky" },
            h("button", { class: "btn btn-primary btn-lg btn-wide", type: "button", onclick: () => send({ type: "toVote" }) }, "📱 Abstimmung starten"),
          )
        : h(
            "section",
            { class: "ww-panel glow" },
            h("p", { class: "ww-label" }, "Host · Urteil der Runde"),
            banishOpen
              ? h(
                  "div",
                  { class: "stack" },
                  h("span", { class: "muted small" }, "Wen hat die Runde verbannt?"),
                  pickGrid(vv.alive, {
                    selected: (id) => sel[0] === id,
                    onPick: (id) => {
                      sel = [id];
                      render();
                    },
                    danger: true,
                  }),
                  h(
                    "div",
                    { class: "btn-row" },
                    h("button", { class: "btn", type: "button", onclick: () => send({ type: "banish", target: null }) }, "Niemand verbannt"),
                    h(
                      "button",
                      { class: "btn btn-danger", type: "button", disabled: !sel[0], onclick: () => send({ type: "banish", target: sel[0] }) },
                      sel[0] ? `⚖️ ${nameOf(sel[0])} verbannen` : "Spieler wählen",
                    ),
                  ),
                )
              : h(
                  "button",
                  {
                    class: "btn btn-primary btn-wide",
                    type: "button",
                    onclick: () => {
                      banishOpen = true;
                      sel = [];
                      render();
                    },
                  },
                  "⚖️ Abstimmung eintragen",
                ),
          );

    return [
      h(
        "div",
        { class: "ww-hero" },
        h("p", { class: "ww-label" }, `Tag ${vv.round}`),
        h("h2", { class: "ww-h1" }, "Der Tag bricht an"),
      ),
      h(
        "section",
        { class: "ww-panel" },
        h("p", { class: "ww-label" }, "Heute Nacht"),
        news.length
          ? h("div", { class: "ww-news" }, news.map((id) => deathRow(id, vv.deaths.find((d) => d.id === id)?.how === "jaeger" ? "vom Jäger mitgerissen" : "ist nicht mehr aufgewacht")))
          : h("p", { class: "ww-lead" }, "🕊️ Niemand ist gestorben – was für ein Glück!"),
      ),
      h(
        "section",
        { class: "ww-panel ww-calm glow" },
        h("div", { class: "big" }, "Handys weg – diskutiert & stimmt in der Runde ab!"),
        h("p", { class: "muted small" }, "Schaut euch in die Augen. Wer wirkt verdächtig? Wer lügt?"),
        vv.round === 1 && vv.deck.amor ? h("p", { class: "small", style: "margin:0" }, "💘 Amor war unterwegs – schaut kurz auf eure Karte.") : null,
      ),
      deadNote(),
      statusPanel(),
      hostBox,
      ghostPanel(),
      mineRow(),
    ].filter((x): x is HTMLElement => !!x);
  }

  function voteScreen(): HTMLElement[] {
    const vv = v();
    const vote = vv.vote!;
    const canVote = vv.alive.includes(st!.you);
    return [
      h("div", { class: "ww-hero" }, h("p", { class: "ww-label" }, `Tag ${vv.round} · Abstimmung`), h("h2", { class: "ww-h1" }, "Wer wird verbannt?")),
      canVote
        ? h(
            "section",
            { class: "ww-panel glow" },
            h("span", { class: "muted small" }, "Geheim – erst nach dem Auszählen sieht jeder, wer wen gewählt hat. Gleichstand = niemand."),
            pickGrid(
              vv.alive.filter((id) => id !== st!.you),
              { selected: (id) => vote.mine === id, onPick: (id) => send({ type: "vote", target: id }), danger: true },
            ),
            h(
              "button",
              { type: "button", class: "ww-pick none", "aria-pressed": String(vote.mine === ""), onclick: () => send({ type: "vote", target: "" }) },
              "Niemanden verbannen",
            ),
          )
        : deadNote(),
      h(
        "section",
        { class: "ww-panel ww-center" },
        h("p", { class: "ww-label" }, `${vote.voted.length} / ${vote.voters.length} haben gewählt`),
        h("div", { class: "ww-dots" }, vote.voters.map((id) => h("i", { class: vote.voted.includes(id) ? "on" : "" }))),
        isHost() ? h("button", { class: "btn btn-small", type: "button", onclick: () => send({ type: "endVote" }) }, "Jetzt auszählen") : null,
      ),
      mineRow(),
    ].filter((x): x is HTMLElement => !!x);
  }

  function verdictScreen(): HTMLElement[] {
    const vv = v();
    const vd = vv.verdict;
    const id = vd?.id ?? null;
    const d = id ? vv.deaths.find((x) => x.id === id) : null;
    let card: HTMLElement | null = null;
    if (id) {
      const face = d?.role ? roleFace(d.role, { owner: nameOf(id) }) : coverFace(nameOf(id));
      const fc = flipCard(face, { size: "md", maxOpenMs: 60 * 60_000 });
      fc.el.style.pointerEvents = "none";
      cleanups.push(() => fc.destroy());
      // Feierliches Aufdecken der Karte (bleibt offen – ist ja öffentlich)
      if (d?.role) timers.push(window.setTimeout(() => fc.peek(60 * 60_000), 700));
      card = fc.el;
    }
    const total = vd?.tally?.reduce((a, r) => a + r.voters.length, 0) ?? 0;
    const tally = vd?.tally?.length
      ? h(
          "section",
          { class: "ww-panel" },
          h("p", { class: "ww-label" }, "Stimmen"),
          h(
            "div",
            { class: "ww-tally" },
            vd.tally.map((r) =>
              h(
                "div",
                null,
                h("b", null, r.target ? nameOf(r.target) : "Niemand"),
                h("span", null, String(r.voters.length)),
                h("span", { class: "bar" }, h("i", { style: `width:${total ? (r.voters.length / total) * 100 : 0}%` })),
                h("small", null, r.voters.map(nameOf).join(", ")),
              ),
            ),
          ),
        )
      : null;
    return [
      h(
        "div",
        { class: "ww-hero" },
        h("p", { class: "ww-label" }, `Tag ${vv.round} · Urteil`),
        h("h2", { class: "ww-h1" }, id ? `${nameOf(id)} wird verbannt` : "Niemand wird verbannt"),
        h("p", { class: "ww-lead" }, id ? (d?.role ? `… und war ${ROLES[d.role].the}.` : "Die Rolle bleibt ein Geheimnis.") : "Das Dorf konnte sich nicht einigen."),
      ),
      card,
      vv.news.length ? h("section", { class: "ww-panel" }, h("p", { class: "ww-label" }, "Außerdem"), h("div", { class: "ww-news" }, vv.news.map((x) => deathRow(x, vv.deaths.find((dd) => dd.id === x)?.how === "jaeger" ? "vom Jäger mitgerissen" : "aus Liebeskummer gestorben")))) : null,
      tally,
      isHost()
        ? h(
            "div",
            { class: "ww-sticky" },
            h("button", { class: "btn btn-primary btn-lg btn-wide", type: "button", onclick: () => send({ type: "night" }) }, "🌙 Es wird Nacht"),
          )
        : h("p", { class: "muted ww-center small" }, "Gleich senkt sich die Nacht über das Dorf …"),
      mineRow(),
    ].filter((x): x is HTMLElement => !!x);
  }

  // ================================================================ Spielleiter

  function leiterScreen(): HTMLElement[] {
    const vv = v();
    const night = vv.time === "night";
    if (vv.lead) {
      const roles = vv.lead.roles;
      const ids = Object.keys(roles);
      const byRole = (r: RoleId) => ids.filter((id) => roles[id] === r);
      const steps = nightSteps(Object.values(roles), vv.round <= 1);
      const order = h(
        "ol",
        { class: "ww-order" },
        steps.map((s) => {
          const who = byRole(s === "wolves" ? "wolf" : s);
          return h("li", null, h("span", null, h("b", null, `${STEP_ICON[s]} ${STEP_TEXT[s].title}`), h("br"), h("small", null, who.map(nameOf).join(", ") || "–")));
        }),
      );
      const table = h(
        "div",
        { class: "ww-ltable" },
        ids.map((id) => {
          const alive = vv.alive.includes(id);
          const r = roles[id];
          return h(
            "div",
            { class: `ww-lrow${alive ? "" : " dead"}`, style: `--c:${TINT[r]}` },
            h("span", { class: "nm" }, nameOf(id), " ", h("span", { class: "rl" }, `${ROLES[r].icon} ${ROLES[r].name}`)),
            h(
              "button",
              { class: `btn ${alive ? "btn-danger" : ""}`, type: "button", onclick: () => send({ type: "lkill", id, alive: !alive }) },
              alive ? "✝ Raus" : "↺ Zurück",
            ),
          );
        }),
      );
      const peekBtn = h("button", { class: "btn btn-small", type: "button" }, svgSpan(EYE, ""), "Halten: Rollen zeigen");
      const show = (on: boolean) => table.classList.toggle("peek", on);
      peekBtn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        show(true);
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel"]) peekBtn.addEventListener(ev, () => show(false));
      peekBtn.addEventListener("contextmenu", (e) => e.preventDefault());
      const sug = vv.lead.suggest;
      const end = (w: Winner, label: string) =>
        h(
          "button",
          {
            class: "btn btn-small",
            type: "button",
            onclick: () => {
              if (confirm(`Spiel beenden: ${WIN_TEXT[w]}`)) send({ type: "lend", winner: w });
            },
          },
          label,
        );
      return [
        h("div", { class: "ww-hero" }, h("p", { class: "ww-label" }, "Spielleiter"), h("h2", { class: "ww-h1" }, night ? "🌙 Nacht" : "☀️ Tag")),
        h(
          "section",
          { class: "ww-panel" },
          h("p", { class: "ww-label" }, "Stimmung auf allen Handys"),
          h(
            "div",
            { class: "ww-seg" },
            h("button", { type: "button", "aria-pressed": String(night), onclick: () => !night && send({ type: "ltime", night: true }) }, "🌙 Nacht"),
            h("button", { type: "button", "aria-pressed": String(!night), onclick: () => night && send({ type: "ltime", night: false }) }, "☀️ Tag"),
          ),
        ),
        h(
          "section",
          { class: "ww-panel" },
          h("p", { class: "ww-label" }, vv.round <= 1 ? "Ablauf der ersten Nacht" : "Ablauf der Nacht"),
          holdBox(order, "Gedrückt halten: Ablauf mit Namen"),
        ),
        h("section", { class: "ww-panel" }, h("div", { class: "ww-row" }, h("p", { class: "ww-label" }, "Spieler"), peekBtn), table),
        sug ? h("p", { class: "ww-warn" }, `Laut Zählung: ${WIN_TEXT[sug]}`) : null,
        h(
          "section",
          { class: "ww-panel" },
          h("p", { class: "ww-label" }, "Spiel beenden"),
          h("div", { class: "btn-row" }, end("dorf", "🏡 Dorf gewinnt"), end("wolf", "🐺 Wölfe gewinnen"), vv.deck.amor ? end("paar", "💘 Liebespaar") : null),
        ),
      ].filter((x): x is HTMLElement => !!x);
    }
    return [
      h(
        "div",
        { class: "ww-hero" },
        h("p", { class: "ww-label" }, "Der Spielleiter erzählt"),
        h("h2", { class: "ww-h1" }, night ? "Die Nacht ist still …" : "Der Tag bricht an"),
        h(
          "p",
          { class: "ww-lead" },
          night ? "Augen zu – und nur öffnen, wenn der Spielleiter deine Rolle ruft." : "Handys weg – diskutiert & stimmt in der Runde ab!",
        ),
      ),
      deadNote(),
      statusPanel(),
      ghostPanel(),
      mineRow(),
    ].filter((x): x is HTMLElement => !!x);
  }

  // ================================================================ Ende

  function doneScreen(): HTMLElement[] {
    const vv = v();
    const f = vv.final;
    if (!f) return [];
    const winners = new Set(st!.result?.winners ?? []);
    const grid = h(
      "div",
      { class: "ww-reveal" },
      f.roles.map((r, i) => {
        const fc = flipCard(roleFace(r.role, { compact: true }), { size: "sm", maxOpenMs: 24 * 3600_000 });
        fc.el.style.pointerEvents = "none";
        cleanups.push(() => fc.destroy());
        timers.push(window.setTimeout(() => fc.peek(24 * 3600_000), 600 + i * 220));
        return h(
          "div",
          { class: `ww-rv${winners.has(r.id) ? " win" : ""}${r.alive ? "" : " dead"}` },
          r.lover ? h("span", { class: "heart", title: "Liebespaar" }, "💘") : null,
          fc.el,
          h("div", { class: "who" }, nameOf(r.id), h("small", null, `${r.alive ? "überlebt" : "✝ ausgeschieden"}${winners.has(r.id) ? " · 🏆" : ""}`)),
        );
      }),
    );
    return [
      h(
        "section",
        { class: `ww-panel ww-win ${f.winner}` },
        h("div", { class: "em" }, WIN_ICON[f.winner]),
        h("h2", null, f.title),
        h("p", { class: "ww-lead" }, f.text),
      ),
      h("section", { class: "ww-panel" }, h("p", { class: "ww-label" }, "Alle Rollen aufgedeckt"), grid),
    ];
  }

  // ================================================================ Rahmen

  function badgeText(): string {
    const vv = v();
    switch (vv.phase) {
      case "prep":
        return "Vorbereitung";
      case "reveal":
        return "Karten";
      case "night":
        return `🌙 Nacht ${vv.round}`;
      case "leiter":
        return vv.time === "night" ? "🌙 Nacht" : "☀️ Tag";
      case "done":
        return "Spielende";
      default:
        return `☀️ Tag ${vv.round}`;
    }
  }

  function clear(): void {
    for (const t of timers.splice(0)) clearTimeout(t);
    for (const c of cleanups.splice(0)) c();
  }

  function render(enter = false): void {
    if (!st) return;
    clear();
    ensureCards();
    const vv = v();
    const content =
      vv.phase === "prep"
        ? prepScreen()
        : vv.phase === "reveal"
          ? revealScreen()
          : vv.phase === "night"
            ? nightScreen()
            : vv.phase === "hunter"
              ? hunterScreen()
              : vv.phase === "day"
                ? dayScreen()
                : vv.phase === "vote"
                  ? voteScreen()
                  : vv.phase === "verdict"
                    ? verdictScreen()
                    : vv.phase === "leiter"
                      ? leiterScreen()
                      : doneScreen();
    main.classList.toggle("enter", enter);
    replace(main, content);
  }

  function sounds(prev: View | undefined, now: View): void {
    const t = now.phase === "prep" || now.phase === "reveal" ? null : now.time;
    if (t && t !== lastTime) {
      if (t === "night") sfx.night();
      else if (lastTime) sfx.dawn();
    }
    lastTime = t;
    if (now.step === "wolves" && prev?.step !== "wolves") timers.push(window.setTimeout(() => sfx.howl(), prev?.phase === "night" ? 300 : 3500));
    if (now.phase === "verdict" && prev?.phase !== "verdict" && now.verdict?.id) sfx.toll();
  }

  paintSound();

  return {
    update(s) {
      const prev = st?.view;
      st = s;
      const vv = s.view;
      sfx.isHost = vv.hostId === s.you;
      paintSound();
      wrap.classList.toggle("is-day", vv.time === "day" && vv.phase !== "prep" && vv.phase !== "reveal");
      badge.textContent = badgeText();
      const k = `${vv.phase}:${vv.round}:${vv.step ?? ""}:${vv.hunter?.id ?? ""}:${vv.time}`;
      const changed = k !== key;
      if (changed) {
        key = k;
        sel = [];
        heal = false;
        poison = null;
        hunch = null;
        banishOpen = false;
        closeAll();
        // Phasenwechsel = kein offenes Geheimnis stehen lassen
      }
      render(changed);
      if (changed) {
        sounds(prev, vv);
        if (prev && prev.phase !== vv.phase) window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    destroy() {
      clear();
      myCard?.destroy();
      myCardSmall?.destroy();
      window.removeEventListener("pointerup", closeAll);
      window.removeEventListener("blur", closeAll);
      sfx.close();
    },
  };
});
