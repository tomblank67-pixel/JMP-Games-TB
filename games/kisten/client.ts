/**
 * „Kistenrausch“ – Browser-UI.
 *
 * Große, dunkle Bühne: Kopf (Guthaben + 🎒/🔊/📳) · „Bildschirm“ · Statuszeile · Bedienung.
 * Der Bildschirm hat eine FESTE Höhe und drei übereinanderliegende Ebenen
 *   idle (Kiste) → reel (Walze) → reveal (Gewinn)
 * die nur per opacity/transform überblendet werden → beim Öffnen springt nichts.
 * Darunter je nach Phase:
 *   prep     – Einstellungen (Host), Inventar-Vorschau, Kisten-Galerie mit Inhalt & Chancen
 *   taeglich – Tageskisten übers Konto (GET/POST /api/me/kisten…), jedes Item ins Inventar,
 *              💰 Schnellverkauf direkt nach dem Ziehen; Live-Tisch per Relay (nur Anzeige)
 *   duell    – jeder tippt selbst „Öffnen“, Mini-Walzen der Mitspieler, Zwischenstand
 *   frei     – Spielgeld, eigene Beute, Rangliste, Live-Feed (nichts wird gespeichert)
 * Inventar + Glücksrad: client-inventory.ts.
 */
import { defineClient } from "../client-types";
import { confetti, h, injectStyle, modal, replace } from "../../client/dom";
import { closeTrumpMoment, trumpMoment } from "./client-trump";
import { albumBadge, albumCard, albumStyle, closeAlbum, freshNote, showAlbum } from "./client-album";
import { claimable, type AlbumSummary } from "./album";
import { post, request } from "../../client/api";
import { getSession } from "../../client/session";
import type { PublicPlayer } from "../../shared/protocol";
import type { Mode, Move, Settings, View } from "./server";
import type { DailyInfo } from "./daily";
import { caseUrl, itemUrl } from "./client-art";
import { Reel, cardEl } from "./client-reel";
import { Sfx } from "./client-sound";
import { Inventory, sellButton, showInventory } from "./client-inventory";
import { CONDITION_NAMES, bigArt, coin, dropInfo, lootTile, rc, showDrop } from "./client-ui";
import {
  CASES,
  MODELS,
  RARITIES,
  SAVE_MIN_RARITY,
  TRUMPS,
  TRUMP_CHANCE,
  TRUMP_LIMIT,
  TRUMP_RARITY,
  TRUMP_STORY,
  caseById,
  caseContents,
  fullName,
  isSavedDrop,
  money,
  skinById,
  type CaseId,
  type Drop,
  type SavedDrop,
} from "./items";

const ROUND_OPTIONS = [3, 5, 7, 10];
const BUDGET_OPTIONS = [2500, 5000, 10000, 25000];
const PRIZE_MIN_PLAYERS = 2;
/** so lange bleibt die Gewinnerkarte in der Walze stehen, bevor das Item groß erscheint */
const WIN_HOLD_MS = 650;

const CSS = `
.kisten { display: flex; flex-direction: column; gap: var(--space-3); }

/* ---------- Bühne ---------- */
.kisten-stage { position: relative; border-radius: var(--radius-lg); overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--fun-6) 24%, black), color-mix(in srgb, var(--fun-5) 8%, black) 70%);
  color: color-mix(in srgb, white 92%, var(--fun-5)); padding: var(--space-3); box-shadow: var(--shadow);
  display: flex; flex-direction: column; gap: var(--space-2);
  margin-inline: calc(-1 * min(var(--space-2), 2vw)); }
.kisten-stage-head { display: flex; align-items: center; gap: var(--space-2); min-height: 44px; }
.kisten-stage-head .kisten-headl { flex: 1; min-width: 0; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kisten-iconbtn { min-width: 44px; min-height: 44px; border-radius: 999px; border: 0; color: inherit;
  background: color-mix(in srgb, white 12%, transparent); font-size: 1.05rem; touch-action: manipulation; cursor: pointer;
  padding: 0 10px; font-weight: 800; white-space: nowrap; }
.kisten-iconbtn[aria-pressed="false"] { opacity: .45; }
.kisten-pill { display: inline-block; padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, white 12%, transparent);
  font-weight: 900; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kisten-status { text-align: center; font-weight: 700; opacity: .85; font-size: .9rem; min-height: 1.4em; line-height: 1.4em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ---------- Bildschirm mit Ebenen ---------- */
.kisten-screen { position: relative; height: clamp(300px, 46dvh, 470px); overflow: hidden; border-radius: var(--radius); }
.kisten-layer { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  opacity: 0; transform: scale(.9); pointer-events: none; visibility: hidden;
  transition: opacity .35s ease, transform .5s cubic-bezier(.2, 1.1, .3, 1), visibility 0s linear .5s; }
.kisten-l-reel { align-items: stretch; }
.kisten-screen[data-state="idle"] .kisten-l-idle,
.kisten-screen[data-state="spin"] .kisten-l-reel,
.kisten-screen[data-state="reveal"] .kisten-l-reveal { opacity: 1; transform: none; pointer-events: auto; visibility: visible; transition-delay: 0s; }
.kisten-screen[data-state="reveal"] .kisten-l-reel { transform: translateY(-18%) scale(.92); }
.kisten-screen[data-state="spin"] .kisten-l-idle { transform: scale(1.25); }
.kisten-idle { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-1); text-align: center; height: 100%; }
.kisten-idle img { height: min(58%, 230px); max-width: 80%; filter: drop-shadow(0 10px 26px color-mix(in srgb, var(--fun-6) 55%, transparent)); }
.kisten-idle .kisten-idle-name { font-size: 1.15rem; font-weight: 900; }
.kisten-idle .kisten-idle-sub { opacity: .75; font-weight: 600; font-size: .9rem; }
.kisten-bob img { animation: kisten-bob 2.4s ease-in-out infinite; }
@keyframes kisten-bob { 50% { transform: translateY(-8px) rotate(-1.5deg); } }
.kisten-shake img { animation: kisten-shake .5s ease-in-out infinite; }
@keyframes kisten-shake { 25% { transform: rotate(-4deg) scale(1.04); } 75% { transform: rotate(4deg) scale(1.04); } }
.kisten-msg { text-align: center; display: flex; flex-direction: column; gap: var(--space-2); align-items: center; padding: var(--space-3); }

/* ---------- Bedienung ---------- */
.kisten-controls { display: flex; flex-direction: column; gap: var(--space-2); }
.kisten-strip-cases { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 4px; scroll-snap-type: x mandatory;
  -webkit-overflow-scrolling: touch; scrollbar-width: none; }
.kisten-strip-cases::-webkit-scrollbar { display: none; }
.kisten-pick { position: relative; flex: 0 0 auto; width: 84px; display: flex; flex-direction: column; align-items: center; gap: 0;
  padding: 4px 4px 6px; border-radius: var(--radius); border: 2px solid transparent; scroll-snap-align: center;
  background: color-mix(in srgb, white 8%, transparent); color: inherit; font: inherit; cursor: pointer; touch-action: manipulation; }
.kisten-pick img { width: 64px; }
.kisten-pick b { font-size: .72rem; line-height: 1.1; }
.kisten-pick small { font-weight: 900; font-variant-numeric: tabular-nums; }
.kisten-pick[aria-pressed="true"] { border-color: var(--fun-3); background: color-mix(in srgb, var(--fun-3) 18%, transparent); }
.kisten-pick:disabled { opacity: .4; }
.kisten-pick .kisten-info { position: absolute; right: 2px; top: 2px; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
  background: color-mix(in srgb, black 45%, transparent); font-size: .8rem; }
.kisten-go { min-height: 58px; font-size: 1.15rem; font-weight: 900; border-radius: var(--radius); border: 0; cursor: pointer;
  touch-action: manipulation; color: black; background: linear-gradient(180deg, color-mix(in srgb, var(--fun-3) 80%, white), var(--fun-2));
  box-shadow: 0 6px 0 color-mix(in srgb, var(--fun-2) 60%, black), 0 10px 24px color-mix(in srgb, var(--fun-2) 40%, transparent);
  transition: transform .08s, filter .3s, opacity .3s; margin-bottom: 6px; }
.kisten-go:active:not(:disabled) { transform: translateY(4px); box-shadow: 0 2px 0 color-mix(in srgb, var(--fun-2) 60%, black); }
.kisten-go:disabled { filter: grayscale(.8); opacity: .55; cursor: default; }
.kisten-go-skip { color: black; background: linear-gradient(180deg, color-mix(in srgb, var(--fun-5) 65%, white), var(--fun-5));
  box-shadow: 0 6px 0 color-mix(in srgb, var(--fun-5) 55%, black), 0 10px 24px color-mix(in srgb, var(--fun-5) 40%, transparent); }
.kisten-go-skip:active:not(:disabled) { box-shadow: 0 2px 0 color-mix(in srgb, var(--fun-5) 55%, black); }
.kisten-ghost { min-height: 44px; border-radius: var(--radius); border: 1px solid color-mix(in srgb, white 25%, transparent);
  background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; padding: 0 var(--space-3); }

/* ---------- Walze ---------- */
.kisten-reel { position: relative; overflow: hidden; height: 140px; border-radius: var(--radius); flex: none;
  background: color-mix(in srgb, black 55%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent, black 12%, black 88%, transparent);
  mask-image: linear-gradient(90deg, transparent, black 12%, black 88%, transparent); }
.kisten-reel-sm { height: 52px; border-radius: 10px; }
.kisten-strip { position: absolute; left: 0; top: 0; bottom: 0; display: flex; gap: 8px; padding: 10px 0; will-change: transform; }
.kisten-reel-sm .kisten-strip { gap: 3px; padding: 4px 0; }
.kisten-card { position: relative; flex: 0 0 132px; border-radius: 12px; overflow: hidden; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--rc) 50%, black), color-mix(in srgb, var(--rc) 14%, black) 75%);
  box-shadow: inset 0 -5px 0 var(--rc), inset 0 0 0 1px color-mix(in srgb, var(--rc) 40%, transparent); }
.kisten-card img { width: 96%; height: auto; pointer-events: none; user-select: none; -webkit-user-drag: none; }
.kisten-card-sm { flex-basis: 64px; border-radius: 6px; box-shadow: inset 0 -3px 0 var(--rc); }
.kisten-card-trump { box-shadow: inset 0 -5px 0 var(--fun-3), inset 0 0 0 2px var(--fun-3), 0 0 18px color-mix(in srgb, var(--fun-3) 55%, transparent);
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--fun-3) 35%, black), black 78%); }
.kisten-card-trump.kisten-mystery { background: conic-gradient(from 20deg, var(--fun-1), var(--fun-2), var(--fun-3), var(--fun-4), var(--fun-5), var(--fun-6), var(--fun-1)); }
.kisten-trump-ring { position: absolute; left: 50%; top: 50%; width: 300%; aspect-ratio: 1; transform: translate(-50%, -50%); pointer-events: none;
  background: conic-gradient(var(--fun-1), var(--fun-2), var(--fun-3), var(--fun-4), var(--fun-5), var(--fun-6), var(--fun-1));
  animation: kisten-ring 3s linear infinite; }
@keyframes kisten-ring { to { transform: translate(-50%, -50%) rotate(360deg); } }
.kisten-trump-core { position: absolute; inset: 3px; border-radius: 10px; pointer-events: none;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--fun-3) 35%, black), black 78%); box-shadow: inset 0 -4px 0 var(--fun-3); }
.kisten-loot .kisten-trump-core { inset: 3px; border-radius: 0; }
.kisten-card-sm .kisten-trump-core { inset: 2px; border-radius: 5px; }
.kisten-card-trump > img, .kisten-card-trump > .kisten-star { position: relative; z-index: 1; }
.kisten-card-trump.kisten-mystery .kisten-star { color: white; text-shadow: 0 0 14px black, 0 2px 0 black; }
.kisten-mystery { background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--fun-3) 80%, white), color-mix(in srgb, var(--fun-3) 45%, black) 80%); }
.kisten-star { font-size: 3.2rem; font-weight: 900; color: color-mix(in srgb, var(--fun-3) 40%, black);
  text-shadow: 0 1px 0 color-mix(in srgb, white 60%, transparent); }
.kisten-card-sm .kisten-star { font-size: 1.4rem; }
.kisten-marker { position: absolute; left: 50%; top: 0; bottom: 0; width: 3px; transform: translateX(-50%);
  background: var(--fun-3); box-shadow: 0 0 12px var(--fun-3); }
.kisten-marker::before, .kisten-marker::after { content: ""; position: absolute; left: 50%; transform: translateX(-50%);
  border: 10px solid transparent; }
.kisten-marker::before { top: 0; border-top-color: var(--fun-3); }
.kisten-marker::after { bottom: 0; border-bottom-color: var(--fun-3); }
.kisten-reel-sm .kisten-marker { width: 2px; }
.kisten-reel-sm .kisten-marker::before, .kisten-reel-sm .kisten-marker::after { border-width: 5px; }
.kisten-win { animation: kisten-win .7s cubic-bezier(.2, 1.6, .4, 1) both; z-index: 1; }
.kisten-win::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: 0 0 0 2px var(--rc), 0 0 22px var(--rc);
  animation: kisten-glow 1.4s ease-in-out infinite alternate; }
@keyframes kisten-win { 0% { transform: scale(1); } 45% { transform: scale(1.12); } 100% { transform: scale(1.05); } }
@keyframes kisten-glow { from { opacity: .45; } to { opacity: 1; } }
.kisten-reel-done .kisten-card:not(.kisten-win) { opacity: .45; transition: opacity .5s; }
.kisten-reelbox { position: relative; }

/* ---------- Enthüllung ---------- */
.kisten-reveal { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 3px; width: 100%; }
.kisten-l-reveal .kisten-reveal { height: 100%; justify-content: center; }
.kisten-art { position: relative; width: min(100%, 440px); display: grid; place-items: center; }
.kisten-l-reveal .kisten-art { flex: 1 1 0; min-height: 80px; }
.kisten-detail .kisten-art, .kisten-modal .kisten-art { aspect-ratio: 2 / 1; }
.kisten-art-trump > img { filter: drop-shadow(0 0 18px var(--fun-3)) drop-shadow(0 6px 10px black); }
.kisten-art-trump .kisten-rays { background: repeating-conic-gradient(from 0deg, color-mix(in srgb, var(--fun-3) 70%, transparent) 0deg 6deg, transparent 6deg 16deg); opacity: 1; }
.kisten-reveal-trump { border-radius: var(--radius); background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--fun-3) 22%, black), black 72%); }
.kisten-trump-title { font-size: 1.7rem; font-weight: 900; letter-spacing: .08em; line-height: 1.1; color: var(--fun-3);
  text-shadow: 0 0 16px var(--fun-3); animation: kisten-trump-pulse 1.6s ease-in-out infinite alternate; }
.kisten-trump-title small { display: block; font-size: .7rem; letter-spacing: .25em; text-transform: uppercase; color: white; text-shadow: none; opacity: .85; }
@keyframes kisten-trump-pulse { from { transform: scale(1); opacity: .85; } to { transform: scale(1.06); opacity: 1; } }
.kisten-art > img { position: relative; width: 100%; height: 100%; object-fit: contain; z-index: 1;
  filter: drop-shadow(0 6px 16px color-mix(in srgb, var(--rc) 55%, transparent)); }
.kisten-screen[data-state="reveal"] .kisten-art > img { animation: kisten-pop .55s cubic-bezier(.2, 1.5, .4, 1) both; }
@keyframes kisten-pop { from { transform: scale(.6) rotate(-6deg); opacity: 0; } to { transform: none; opacity: 1; } }
.kisten-rays { position: absolute; left: 50%; top: 50%; width: max(150%, 360px); aspect-ratio: 1; transform: translate(-50%, -50%);
  background: repeating-conic-gradient(from 0deg, color-mix(in srgb, var(--rc) 55%, transparent) 0deg 8deg, transparent 8deg 22deg);
  -webkit-mask-image: radial-gradient(circle, black 0%, transparent 62%); mask-image: radial-gradient(circle, black 0%, transparent 62%);
  animation: kisten-spin 14s linear infinite; opacity: .8; }
.kisten-halo { position: absolute; inset: 10%; border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--rc) 55%, transparent), transparent 70%); }
@keyframes kisten-spin { to { transform: translate(-50%, -50%) rotate(360deg); } }
.kisten-holo { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none;
  -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
  -webkit-mask-position: center; mask-position: center; mix-blend-mode: screen; }
.kisten-holo::before { content: ""; position: absolute; top: 0; bottom: 0; left: -60%; width: 60%;
  background: linear-gradient(100deg, transparent, color-mix(in srgb, white 70%, transparent), color-mix(in srgb, var(--fun-6) 50%, transparent), transparent);
  animation: kisten-sheen 2.6s ease-in-out infinite; }
@keyframes kisten-sheen { 0% { transform: translateX(0); } 60%, 100% { transform: translateX(370%); } }
.kisten-flash { position: absolute; inset: 0; z-index: 3; pointer-events: none; background: radial-gradient(circle, var(--rc), transparent 70%);
  animation: kisten-flash .9s ease-out both; }
@keyframes kisten-flash { from { opacity: .95; transform: scale(.6); } to { opacity: 0; transform: scale(1.6); } }
.kisten-rarity { font-size: .75rem; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; color: var(--rc);
  text-shadow: 0 0 10px color-mix(in srgb, var(--rc) 60%, transparent); }
.kisten-name { font-size: 1.1rem; font-weight: 900; line-height: 1.2; }
.kisten-meta { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; font-size: .75rem; }
.kisten-meta span { padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, white 12%, transparent); }
.kisten-meta .kisten-shim { background: linear-gradient(90deg, var(--fun-1), var(--fun-3), var(--fun-4), var(--fun-5), var(--fun-6));
  color: black; font-weight: 800; }
.kisten-value { font-size: 1.45rem; font-weight: 900; font-variant-numeric: tabular-nums; }
.kisten-valrow { display: flex; align-items: center; justify-content: center; gap: var(--space-2); flex-wrap: wrap; }
.kisten-valrow .kisten-sell { min-height: 40px; border-radius: 999px; border: 0; padding: 0 14px; font: inherit; font-weight: 800; cursor: pointer;
  background: color-mix(in srgb, var(--fun-4) 75%, black); color: white; touch-action: manipulation; }
.kisten-valrow .kisten-sell:disabled { opacity: .7; cursor: default; }
.kisten-note { font-size: .82rem; font-weight: 800; color: var(--fun-3); }
.kisten-wear { width: min(100%, 200px); height: 5px; border-radius: 3px; position: relative; margin: 2px 0 2px;
  background: linear-gradient(90deg, var(--fun-4) 0 7%, color-mix(in srgb, var(--fun-4) 60%, var(--fun-3)) 7% 15%, var(--fun-3) 15% 38%, var(--fun-2) 38% 45%, var(--fun-1) 45%); }
.kisten-wear i { position: absolute; top: -4px; width: 3px; height: 13px; border-radius: 2px; background: white;
  box-shadow: 0 0 4px black; transform: translateX(-50%); }

/* ---------- Karten unter der Bühne ---------- */
.kisten-cases { display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: var(--space-2); }
.kisten-case { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px 8px;
  border-radius: var(--radius); background: var(--surface-2); border: 2px solid transparent; cursor: pointer;
  touch-action: manipulation; color: var(--text); font: inherit; min-height: var(--tap); }
.kisten-case img { width: 100%; max-width: 92px; }
.kisten-case b { font-size: .8rem; line-height: 1.15; text-align: center; }
.kisten-case small { font-weight: 800; font-variant-numeric: tabular-nums; }
.kisten-row { display: flex; align-items: center; gap: var(--space-2); }
.kisten-row .kisten-pname { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-row .kisten-num { font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kisten-opp { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; border-top: 1px solid var(--border); }
.kisten-opp:first-child { border-top: 0; }
.kisten-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px; font-size: .78rem;
  font-weight: 800; background: color-mix(in srgb, var(--rc) 22%, var(--surface)); border: 1px solid var(--rc); white-space: nowrap; }
.kisten-loot { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
.kisten-loot > button, .kisten-loot > div { all: unset; cursor: pointer; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: color-mix(in srgb, var(--rc) 10%, var(--surface-2)); box-shadow: inset 0 -3px 0 var(--rc); position: relative; }
.kisten-loot .kisten-card { flex: none; aspect-ratio: 2 / 1.15; border-radius: 0; box-shadow: none; }
.kisten-loot span { font-size: .7rem; padding: 2px 6px 6px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-loot span b { font-variant-numeric: tabular-nums; }
.kisten-sold { opacity: .4; }
.kisten-feed { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow: auto; }
.kisten-feed .kisten-row { font-size: .88rem; }
.kisten-feed img { width: 56px; flex: none; }
.kisten-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.kisten-seg .chip { min-height: 40px; cursor: pointer; border: 2px solid transparent; font: inherit; color: var(--text); }
.kisten-seg .chip[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); font-weight: 800; }
.kisten-seg .chip[disabled] { cursor: default; }
.kisten-modes { display: grid; gap: var(--space-2); }
.kisten-mode { all: unset; cursor: pointer; display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3);
  border-radius: var(--radius); background: var(--surface-2); border: 2px solid transparent; }
.kisten-mode[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
.kisten-mode[aria-disabled="true"] { cursor: default; }
.kisten-mode .kisten-mode-icon { font-size: 1.6rem; line-height: 1.2; }
.kisten-mode b { display: block; }
.kisten-mode small { color: var(--muted); line-height: 1.3; display: block; }
.kisten-prize { border: 2px solid var(--fun-3); background: color-mix(in srgb, var(--fun-3) 12%, var(--surface)); }
.kisten-banner { position: fixed; left: 50%; top: calc(env(safe-area-inset-top) + 64px); z-index: 60; width: min(92vw, 420px);
  transform: translateX(-50%); display: flex; align-items: center; gap: var(--space-2); padding: 8px 12px; border-radius: var(--radius);
  background: color-mix(in srgb, var(--rc) 25%, black); color: white; box-shadow: 0 0 0 2px var(--rc), 0 10px 30px color-mix(in srgb, black 50%, transparent);
  animation: kisten-banner 4.2s ease-in-out both; pointer-events: none; }
.kisten-banner img { width: 72px; flex: none; }
@keyframes kisten-banner { 0% { opacity: 0; transform: translate(-50%, -20px); } 8%, 85% { opacity: 1; transform: translate(-50%, 0); } 100% { opacity: 0; transform: translate(-50%, -10px); } }
.kisten-odds { display: flex; flex-direction: column; gap: var(--space-2); }
.kisten-odds h4 { margin: 0; display: flex; justify-content: space-between; color: var(--rc); }
.kisten-modal { max-height: calc(100dvh - 2 * var(--space-4) - env(safe-area-inset-top)); overflow: auto; overscroll-behavior: contain; }
.kisten-detail { background: color-mix(in srgb, var(--fun-5) 8%, black); color: white; border-radius: var(--radius); padding: var(--space-3); overflow: hidden; }

@media (prefers-reduced-motion: reduce) {
  .kisten-rays, .kisten-holo::before, .kisten-bob img, .kisten-shake img, .kisten-win::after, .kisten-trump-title, .kisten-trump-ring { animation: none !important; }
  .kisten-win, .kisten-flash, .kisten-art > img { animation-duration: .01s !important; }
  .kisten-layer { transition-duration: .01s; }
}
`;

// ------------------------------------------------------------------ Helfer

/** ◆ Trumpf: zuletzt bekannte Vergabe (aus /api/me/kisten) – nur für die Anzeige */
let trumpTaken: DailyInfo["trumps"] | null = null;

const SKIP_LABEL = "⏩ Überspringen";
const isRare = (d: SavedDrop) => (skinById(d.skin)?.rarity ?? 0) >= SAVE_MIN_RARITY;

function duration(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

function seg<T>(options: { value: T; label: string }[], current: T, enabled: boolean, onPick: (v: T) => void): HTMLElement {
  return h(
    "div",
    { class: "kisten-seg" },
    options.map((o) =>
      h(
        "button",
        {
          class: "chip",
          type: "button",
          "aria-pressed": String(o.value === current),
          disabled: !enabled && o.value !== current,
          onclick: () => enabled && o.value !== current && onPick(o.value),
        },
        o.label,
      ),
    ),
  );
}

function showContents(id: CaseId): void {
  const c = caseById(id)!;
  const tiers = caseContents(id);
  const body = h("div", { class: "kisten-odds" });
  for (let r = 4; r >= 0; r--) {
    const pct = (RARITIES[r].chance * 100).toLocaleString("de-DE", { maximumFractionDigits: 2 });
    body.append(
      h("h4", { style: rc(r) }, h("span", null, RARITIES[r].name), h("span", null, `${pct} %`)),
      h(
        "div",
        { class: "kisten-loot" },
        tiers[r].map((s) => h("div", { style: rc(r) }, cardEl(s, false), h("span", null, r === 4 ? s.name : `${MODELS[s.model].name} | ${s.name}`))),
      ),
    );
  }
  body.append(h("p", { class: "muted small" }, `Zustand: ${CONDITION_NAMES}. 10 % Chance auf ✦ Schimmer (Wert ×1,8).`));
  // ◆ Trumpf: gilt für jede Kiste, aber nur bei Tageskisten (Konto) – mit Server-Limit
  body.append(
    h("h4", { style: rc(TRUMP_RARITY) }, h("span", null, "◆ Trumpf"), h("span", null, `1 : ${Math.round(1 / TRUMP_CHANCE).toLocaleString("de-DE")}`)),
    h(
      "div",
      { class: "kisten-loot" },
      TRUMPS.map((s) => {
        const taken = trumpTaken?.find((t) => t.skin === s.id)?.taken ?? null;
        return h(
          "div",
          { style: rc(TRUMP_RARITY) },
          cardEl(s, false),
          h("span", null, `${MODELS[s.model].name} | ${s.name}`, h("br"), h("small", null, taken === null ? `max. ${TRUMP_LIMIT}×` : `${taken} von ${TRUMP_LIMIT} vergeben`)),
        );
      }),
    ),
    h("p", { class: "muted small" }, `Nur bei Tageskisten. Jede Trumpfwaffe gibt es höchstens ${TRUMP_LIMIT}-mal – nummeriert und unverkäuflich. ${TRUMPS.map((t) => TRUMP_STORY[t.id]).join(" ")}`),
  );
  let close = () => {};
  close = modal(
    h(
      "div",
      { class: "card stack kisten-modal" },
      h(
        "div",
        { class: "kisten-row" },
        h("img", { src: caseUrl(id), alt: "", style: "width:72px" }),
        h("div", { class: "kisten-pname" }, c.name, h("div", { class: "muted small" }, coin(c.price))),
      ),
      body,
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    ),
  );
}

// ------------------------------------------------------------------ UI

export default defineClient<View, Move>((root, api) => {
  injectStyle("kisten", CSS);
  albumStyle();
  const sfx = new Sfx();
  const unlock = () => sfx.unlock();
  root.addEventListener("pointerdown", unlock);

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  /** Serverzeit = Date.now() + offset */
  let offset = 0;
  const serverNow = () => Date.now() + offset;
  const toPerf = (serverTs: number) => performance.now() + (serverTs - serverNow());
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  let destroyed = false;

  // Tageskisten-Guthaben (Konto)
  let daily: DailyInfo | null = null;
  let dailyState: "loading" | "ok" | "guest" | "error" = "loading";
  /** Kontostand (fürs Album) schon in der Vorbereitung einmal geholt */
  let prepFetched = false;
  /** neuer Kontostand (Inventar, Glücksrad, Album) */
  function setInfo(info: DailyInfo): void {
    daily = info;
    trumpTaken = info.trumps ?? trumpTaken;
    refreshAlbum();
    if (view?.phase === "taeglich") renderDaily(view);
  }
  const inv = new Inventory(setInfo);
  const openAlbumAt = (c?: CaseId) => {
    sfx.unlock();
    showAlbum(sfx, setInfo, c);
  };

  // --- Kopf der Bühne
  const headLeft = h("div", { class: "kisten-headl" });
  const invBtn = h("button", { class: "kisten-iconbtn", type: "button", title: "Inventar" }, "🎒");
  invBtn.onclick = () => void showInventory(inv, sfx, (d) => relayDrop(d));
  const albumBtn = h("button", { class: "kisten-iconbtn", type: "button", title: "Sammelalbum" }, "📖");
  albumBtn.onclick = () => openAlbumAt();
  const albumBox = h("div");
  function refreshAlbum(): void {
    const n = daily?.album ? claimable(daily.album).length : 0;
    replace(albumBtn, "📖", n > 0 && h("span", { class: "kisten-al-dot" }, String(n)));
    albumBtn.hidden = !getSession().user;
    replace(albumBox, albumCard(daily?.album, () => openAlbumAt()));
  }
  const soundBtn = h("button", { class: "kisten-iconbtn", type: "button", "aria-pressed": String(sfx.enabled), title: "Ton" }, sfx.enabled ? "🔊" : "🔇");
  soundBtn.onclick = () => {
    soundBtn.setAttribute("aria-pressed", String(sfx.toggleSound()));
    soundBtn.textContent = sfx.enabled ? "🔊" : "🔇";
  };
  const buzzBtn = h("button", { class: "kisten-iconbtn", type: "button", "aria-pressed": String(sfx.buzz), title: "Vibration" }, "📳");
  buzzBtn.onclick = () => buzzBtn.setAttribute("aria-pressed", String(sfx.toggleBuzz()));
  const stageHead = h("div", { class: "kisten-stage-head" }, headLeft, albumBtn, invBtn, soundBtn, buzzBtn);

  // --- Bildschirm: drei Ebenen
  const idleLayer = h("div", { class: "kisten-layer kisten-l-idle" });
  const reelLayer = h("div", { class: "kisten-layer kisten-l-reel" });
  const revealLayer = h("div", { class: "kisten-layer kisten-l-reveal" });
  const screen = h("div", { class: "kisten-screen", "data-state": "idle" }, idleLayer, reelLayer, revealLayer);
  const setScreen = (s: "idle" | "spin" | "reveal") => (screen.dataset.state = s);
  const stageStatus = h("div", { class: "kisten-status" });
  const controls = h("div", { class: "kisten-controls" });
  const stage = h("div", { class: "kisten-stage" }, stageHead, screen, stageStatus, controls);
  const below = h("div", { class: "stack-lg" });
  replace(root, h("div", { class: "kisten" }, stage, below));

  // --- Walzen-Zustand
  let myReel: Reel | null = null;
  const oppReels = new Map<string, Reel>();
  let shownKey = "";
  let selectedCase: CaseId = "werkstatt";
  let busy = false;
  let busyTimer = 0;
  let holdTimer = 0;
  let lastAnimatedId = 0;
  const announced = new Set<number>();
  let ticker = 0;
  let lastTickKey = "";

  let dailyDrops: { drop: Drop; itemId: number }[] = [];
  const tableFeed: { pid: string; drop: Drop; seenAt: number }[] = [];

  function clearReels(): void {
    myReel?.destroy();
    myReel = null;
    revealNow = null;
    clearTimeout(holdTimer);
    for (const r of oppReels.values()) r.destroy();
    oppReels.clear();
  }
  const spinning = () => !!myReel && (!myReel.finished || screen.dataset.state === "spin");
  /** Gewinn sofort zeigen (gesetzt, solange die eigene Walze läuft oder kurz steht) */
  let revealNow: (() => void) | null = null;
  /** ⏩ Überspringen: Walze ans Ende + Gewinn sofort – derselbe große Knopf wie „Öffnen“ */
  function skipMine(): boolean {
    if (!spinning() || !revealNow) return false;
    const show = revealNow;
    myReel?.skip();
    show();
    return true;
  }
  function setBusy(on: boolean): void {
    busy = on;
    clearTimeout(busyTimer);
    if (on) busyTimer = window.setTimeout(() => setBusy(false), 3000);
  }

  function refreshInvBtn(): void {
    const n = inv.count ?? daily?.items ?? null;
    invBtn.textContent = n === null ? "🎒" : `🎒 ${n}`;
  }
  inv.subscribe(() => {
    refreshInvBtn();
    refreshInvSummary();
  });

  // ---------------------------------------------------------------- Bildschirm-Inhalte

  function idleCase(id: CaseId, sub: string | null, shake = false): HTMLElement {
    const c = caseById(id)!;
    return h(
      "div",
      { class: `kisten-idle ${shake ? "kisten-shake" : "kisten-bob"}` },
      h("img", { src: caseUrl(c.id), alt: "" }),
      h("div", { class: "kisten-idle-name" }, c.name),
      sub && h("div", { class: "kisten-idle-sub" }, sub),
    );
  }

  /** Kiste (oder Hinweis) zeigen – überblendet von Walze/Gewinn zurück */
  function showIdle(content: HTMLElement): void {
    replace(idleLayer, content);
    setScreen("idle");
  }

  /**
   * Walze starten; danach blendet der Gewinn an derselben Stelle ein.
   * extra(): Zeile unter dem Wert (z. B. Hinweis), actions(): Knopf neben dem Wert.
   */
  function spinOnStage(
    d: Drop,
    startPerf: number,
    dur: number,
    extra: () => HTMLElement | null,
    actions: () => HTMLElement | null,
    onDone?: () => void,
  ): void {
    clearReels();
    const late = performance.now() > startPerf + dur + 500;
    let shown = false;
    const reel = new Reel({
      drop: d,
      startPerf: late ? performance.now() - dur : startPerf,
      duration: dur,
      sfx,
      onDone: (wasLate) => {
        if (shown) return;
        if (wasLate) show(true);
        else holdTimer = window.setTimeout(() => show(false), WIN_HOLD_MS);
      },
    });
    function show(wasLate: boolean): void {
      if (shown || myReel !== reel) return;
      shown = true;
      clearTimeout(holdTimer);
      revealNow = null;
      showReveal(d, wasLate, extra(), actions());
      onDone?.();
    }
    myReel = reel;
    revealNow = () => show(false);
    reel.el.addEventListener("click", () => skipMine());
    replace(reelLayer, h("div", { class: "kisten-reelbox" }, reel.el));
    setScreen("spin");
    if (!late) sfx.open();
  }

  function showReveal(d: SavedDrop, late: boolean, extra: HTMLElement | null, actions: HTMLElement | null): void {
    const skin = skinById(d.skin)!;
    replace(
      revealLayer,
      h(
        "div",
        { class: `kisten-reveal${skin.rarity === TRUMP_RARITY ? " kisten-reveal-trump" : ""}`, style: rc(skin.rarity) },
        skin.rarity === TRUMP_RARITY && h("div", { class: "kisten-trump-title" }, "◆ TRUMPF ◆", h("small", null, `Eine von nur ${TRUMP_LIMIT}`)),
        bigArt(d, { flash: !late }),
        ...dropInfo(d),
        h("div", { class: "kisten-valrow" }, h("span", { class: "kisten-value" }, coin(d.value)), actions),
        extra,
      ),
    );
    setScreen("reveal");
    if (!late) {
      sfx.land();
      if (skin.rarity === TRUMP_RARITY) {
        // ◆ Trumpf: der große Auftritt (Herzschlag → Blitz → Lichtsäule, Ton + Konfetti macht er selbst)
        trumpMoment(d, sfx);
        return;
      }
      setTimeout(() => sfx.reveal(skin.rarity), skin.rarity >= 4 ? 120 : 60);
      if (skin.rarity >= 3) setTimeout(() => confetti(skin.rarity === 4 ? 160 : 90), skin.rarity === 4 ? 600 : 200);
    }
  }

  /** Kisten-Auswahl (waagrecht wischbar) + großer Öffnen-Knopf */
  function caseControls(balance: number | null, canOpen: boolean, label: string, onOpen: () => void, onPick: () => void, album?: AlbumSummary): HTMLElement[] {
    const strip = h(
      "div",
      { class: "kisten-strip-cases" },
      CASES.map((k) =>
        h(
          "button",
          {
            class: "kisten-pick",
            type: "button",
            "aria-pressed": String(k.id === selectedCase),
            disabled: balance !== null && balance < k.price,
            onclick: () => {
              if (k.id === selectedCase) return;
              selectedCase = k.id;
              onPick();
            },
          },
          h("img", { src: caseUrl(k.id), alt: "" }),
          (() => {
            const b = albumBadge(album, k.id);
            return b && h("i", { class: `kisten-pick-al${b.done ? " kisten-pick-al-done" : ""}`, title: "Sammelalbum" }, b.text);
          })(),
          h("b", null, k.name.replace("-Kiste", "")),
          h("small", null, money(k.price)),
          h(
            "span",
            {
              class: "kisten-info",
              role: "button",
              "aria-label": "Inhalt",
              onclick: (e: Event) => {
                e.stopPropagation();
                showContents(k.id);
              },
            },
            "ⓘ",
          ),
        ),
      ),
    );
    const go = h("button", { class: "kisten-go", type: "button", disabled: !canOpen, onclick: onOpen }, label);
    return [strip, go];
  }

  /** Bedienleiste nur neu bauen, wenn sich etwas ändert; Scroll-Position der Kistenleiste bleibt */
  let controlsKey = "";
  let firstStrip = true;
  function setControls(key: string, build: () => (HTMLElement | null | false)[]): void {
    if (key === controlsKey) return;
    controlsKey = key;
    const old = controls.querySelector<HTMLElement>(".kisten-strip-cases");
    const scroll = old?.scrollLeft ?? null;
    replace(controls, ...build());
    for (const b of controls.querySelectorAll<HTMLElement>(".kisten-go")) b.classList.toggle("kisten-go-skip", b.textContent === SKIP_LABEL);
    const next = controls.querySelector<HTMLElement>(".kisten-strip-cases");
    if (!next) return;
    if (scroll !== null) next.scrollLeft = scroll;
    else if (firstStrip) {
      firstStrip = false;
      requestAnimationFrame(() => {
        const sel = next.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (sel) next.scrollLeft = sel.offsetLeft - (next.clientWidth - sel.offsetWidth) / 2;
      });
    }
  }

  // ---------------------------------------------------------------- Inventar-Vorschau

  const invSummary = h("div", { class: "stack" });
  function refreshInvSummary(): void {
    if (!getSession().user) {
      replace(invSummary, h("p", { class: "muted small" }, "Mit Konto sammelst du deine Items dauerhaft im Inventar."));
      return;
    }
    if (!inv.items) {
      replace(invSummary, h("p", { class: "muted small" }, "Lädt …"));
      return;
    }
    const top = [...inv.items].sort((a, b) => b.data.value - a.data.value).slice(0, 3);
    replace(
      invSummary,
      h(
        "div",
        { class: "kisten-row" },
        h("span", { class: "kisten-pname" }, `${inv.items.length} ${inv.items.length === 1 ? "Item" : "Items"}`),
        h("span", { class: "kisten-num" }, coin(inv.items.reduce((s, i) => s + i.data.value, 0))),
      ),
      top.length > 0 && h("div", { class: "kisten-loot" }, top.map((it) => lootTile(it.data, () => showDrop(it.data)))),
      h("button", { class: "btn", onclick: () => void showInventory(inv, sfx, (d) => relayDrop(d)) }, "🎒 Inventar · 💰 Verkaufen · 🎡 Glücksrad"),
    );
  }
  const reloadInventory = () => void inv.load(true).catch(() => undefined);

  // ---------------------------------------------------------------- Vorbereitung

  const MODE_INFO: Record<Mode, { icon: string; name: string; text: string }> = {
    taeglich: { icon: "📅", name: "Tageskisten", text: "200 🪙 pro Tag fürs Konto. Alles kommt ins Inventar – behalten, verkaufen oder ins Glücksrad." },
    duell: { icon: "⚔️", name: "Duell", text: "Runde für Runde dieselbe Kiste – jeder öffnet selbst. Der Sieger bekommt ALLE Waffen der Partie." },
    frei: { icon: "🛒", name: "Frei öffnen", text: "Spielgeld zum Ausprobieren. Hier wird nichts gespeichert." },
  };

  function renderPrep(v: View): void {
    const s = v.settings;
    const set = (patch: Partial<Settings>) => api.sendMove({ type: "settings", settings: patch });
    const info = MODE_INFO[s.mode];
    replace(headLeft, `${info.icon} ${info.name}`);
    const showCase: CaseId = s.mode === "duell" && s.duelCase !== "mix" ? s.duelCase : "drache";
    showIdle(
      idleCase(
        showCase,
        s.mode === "duell" ? `${s.rounds} Runden · ${s.duelCase === "mix" ? "gemischte Kisten" : "immer diese Kiste"}` : s.mode === "frei" ? `${coin(s.budget)} Spielgeld pro Kopf` : "Jeden Tag 200 🪙 – für alle mit Konto",
      ),
    );
    stageStatus.textContent = v.isHost ? "Du stellst unten ein" : "Der Host stellt ein";
    setControls(`prep:${v.isHost}`, () => [
      v.isHost
        ? h(
            "button",
            {
              class: "kisten-go",
              type: "button",
              onclick: () => {
                sfx.unlock();
                api.sendMove({ type: "start" });
              },
            },
            "Los geht's! 🎁",
          )
        : h("button", { class: "kisten-go", type: "button", disabled: true }, "Warte auf den Host …"),
    ]);
    const caseOptions = [{ value: "mix" as const, label: "🎲 Gemischt" }, ...CASES.map((c) => ({ value: c.id, label: `${c.emblem} ${c.name.replace("-Kiste", "")}` }))];
    replace(
      below,
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Modus"),
        h(
          "div",
          { class: "kisten-modes" },
          (Object.keys(MODE_INFO) as Mode[]).map((m) =>
            h(
              "button",
              {
                class: "kisten-mode",
                type: "button",
                "aria-pressed": String(m === s.mode),
                "aria-disabled": String(!v.isHost),
                onclick: () => v.isHost && m !== s.mode && set({ mode: m }),
              },
              h("span", { class: "kisten-mode-icon" }, MODE_INFO[m].icon),
              h("span", null, h("b", null, MODE_INFO[m].name), h("small", null, MODE_INFO[m].text)),
            ),
          ),
        ),
        s.mode === "duell" && [
          h("div", { class: "label" }, "Runden"),
          seg(ROUND_OPTIONS.map((n) => ({ value: n, label: String(n) })), s.rounds, v.isHost, (rounds) => set({ rounds })),
          h("div", { class: "label" }, "Kiste"),
          seg(caseOptions, s.duelCase, v.isHost, (duelCase) => set({ duelCase })),
          v.playerCount < PRIZE_MIN_PLAYERS && h("p", { class: "muted small" }, "Allein gibt's keinen Gewinn fürs Inventar – hol dir Mitspieler dazu!"),
        ],
        s.mode === "frei" && [
          h("div", { class: "label" }, "Spielgeld"),
          seg(BUDGET_OPTIONS.map((b) => ({ value: b, label: coin(b) })), s.budget, v.isHost, (budget) => set({ budget })),
        ],
        h("div", { class: "label" }, "Walze"),
        seg([{ value: false, label: "🎰 Normal" }, { value: true, label: "⚡ Schnell" }], s.fast, v.isHost, (fast) => set({ fast })),
      ),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "🎒 Dein Inventar"), invSummary),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "📖 Sammelalbum"), albumBox),
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Kisten – antippen für Inhalt & Chancen"),
        h(
          "div",
          { class: "kisten-cases" },
          CASES.map((c) =>
            h("button", { class: "kisten-case", type: "button", onclick: () => showContents(c.id) }, h("img", { src: caseUrl(c.id), alt: "" }), h("b", null, c.name), h("small", null, coin(c.price))),
          ),
        ),
      ),
    );
    refreshInvSummary();
    if (!daily && getSession().user && !prepFetched) {
      prepFetched = true;
      fetchDaily();
    }
    refreshAlbum();
  }

  // ---------------------------------------------------------------- Tageskisten

  function fetchDaily(): void {
    dailyState = "loading";
    request<DailyInfo>("/api/me/kisten")
      .then((d) => {
        daily = d;
        trumpTaken = d.trumps ?? trumpTaken;
        dailyState = "ok";
      })
      .catch((e: Error) => {
        dailyState = /anmelden/i.test(e.message) ? "guest" : "error";
      })
      .finally(() => {
        if (destroyed) return;
        refreshAlbum();
        if (view?.phase === "taeglich") renderDaily(view);
      });
  }

  function relayDrop(d: Drop): void {
    if (view?.phase === "taeglich") api.relay({ t: "d", d });
  }

  function openDaily(): void {
    if (busy || spinning() || !daily) return;
    const c = caseById(selectedCase)!;
    if (daily.balance < c.price) return;
    sfx.unlock();
    setBusy(true);
    if (screen.dataset.state !== "idle") showIdle(idleCase(c.id, null, true));
    else idleLayer.querySelector(".kisten-idle")?.classList.replace("kisten-bob", "kisten-shake");
    renderDailyControls();
    post<{ drop: Drop; itemId: number; fresh?: boolean } & DailyInfo>("/api/me/kisten/open", { case: c.id })
      .then((res) => {
        setBusy(false);
        if (destroyed) return;
        daily = res;
        trumpTaken = res.trumps ?? trumpTaken;
        const d = res.drop;
        const albumNow = res.album;
        dailyDrops.push({ drop: d, itemId: res.itemId });
        const { id: _id, ...data } = d;
        inv.add(res.itemId, data);
        relayDrop(d);
        spinOnStage(
          d,
          performance.now(),
          view!.spinMs,
          () => {
            refreshAlbum();
            const skin = skinById(d.skin);
            if (!res.fresh || !skin || !albumNow) return h("div", { class: "kisten-note" }, "🎒 Liegt in deinem Inventar");
            if (skin.rarity !== TRUMP_RARITY) setTimeout(() => !destroyed && sfx.fresh(), 380);
            return freshNote(albumNow, skin, (cid) => openAlbumAt(cid));
          },
          () => sellButton(inv, res.itemId, data, sfx, "", () => view && renderDailyBelow(view)),
          () => view && renderDaily(view),
        );
        renderDaily(view!);
      })
      .catch((e: Error) => {
        setBusy(false);
        api.toast(e.message);
        showIdle(idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
        fetchDaily();
      });
  }

  function renderDailyControls(): void {
    const v = view;
    if (!v || v.phase !== "taeglich") return;
    if (dailyState !== "ok" || !daily) {
      setControls(`d-${dailyState}`, () => []);
      return;
    }
    const c = caseById(selectedCase)!;
    const full = daily.items >= daily.itemsMax;
    const can = !busy && (spinning() || (daily.balance >= c.price && !full));
    const label = busy
      ? "Öffnet …"
      : spinning()
        ? SKIP_LABEL
        : full
          ? "🎒 Inventar voll – verkauf was"
          : daily.balance < c.price
            ? daily.balance < CASES[0].price
              ? "Für heute leer 😴"
              : "Zu teuer"
            : `🔓 Öffnen · ${money(c.price)}`;
    const al = daily.album;
    const alKey = al ? `${JSON.stringify(al.have)}|${al.claimed.length}` : "";
    setControls(`d:${selectedCase}:${label}:${can}:${daily.balance}:${alKey}`, () =>
      caseControls(
        daily!.balance,
        can,
        label,
        () => skipMine() || openDaily(),
        () => {
          if (!spinning() && !busy) showIdle(idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
          renderDailyControls();
        },
        al,
      ),
    );
  }

  function renderDailyScreen(): void {
    if (myReel || busy) return; // Walze/Gewinn bleibt stehen
    if (dailyState === "loading") {
      showIdle(h("div", { class: "kisten-msg" }, "Lädt dein Guthaben …"));
    } else if (dailyState === "guest") {
      showIdle(
        h(
          "div",
          { class: "kisten-msg" },
          h("div", { style: "font-size:2.4rem" }, "📅"),
          h("b", null, "Tageskisten gibt's mit Konto"),
          h("div", { class: "small", style: "opacity:.8" }, "Jeden Tag 200 🪙 – und alles, was du ziehst, landet in deinem Inventar."),
          h("a", { class: "btn btn-primary", href: "/konto", target: "_blank", rel: "noopener" }, "Konto anlegen / anmelden"),
          h("div", { class: "small", style: "opacity:.7" }, "Danach diesen Raum neu laden."),
        ),
      );
    } else if (dailyState === "error") {
      showIdle(h("div", { class: "kisten-msg" }, "Guthaben konnte nicht geladen werden.", h("button", { class: "kisten-ghost", onclick: fetchDaily }, "Nochmal versuchen")));
    } else if (!idleLayer.querySelector(".kisten-idle")) {
      showIdle(idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
    }
  }

  function renderDaily(v: View): void {
    replace(headLeft, h("span", { class: "kisten-pill" }, daily ? coin(daily.balance) : "– 🪙"));
    stageStatus.textContent = daily
      ? `📅 +200 🪙 in ${duration(daily.resetAt - Date.now())}${daily.bank > 0 ? ` · 💰 gespart ${money(daily.bank)}` : ""}`
      : "📅 Tageskisten";
    refreshInvBtn();
    renderDailyScreen();
    renderDailyControls();
    renderDailyBelow(v);
  }

  function renderDailyBelow(v: View): void {
    if (v.phase !== "taeglich") return;
    const feed = tableFeed.filter((e) => Date.now() >= e.seenAt + v.spinMs).slice(-20).reverse();
    const mine = dailyDrops.filter((x) => !(spinning() && x.drop.id === myReel?.drop.id)).sort((a, b) => b.drop.value - a.drop.value);
    replace(
      below,
      mine.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, `Heute gezogen (${dailyDrops.length})`),
          h(
            "div",
            { class: "kisten-loot" },
            mine.slice(0, 30).map((x) => {
              const { id: _id, ...data } = x.drop;
              const kept = inv.items === null || inv.has(x.itemId);
              const tile = lootTile(
                data,
                () =>
                  showDrop(data, (close) => [
                    kept
                      ? sellButton(inv, x.itemId, data, sfx, "btn btn-primary", () =>
                          setTimeout(() => {
                            close();
                            renderDailyBelow(v);
                          }, 400),
                        )
                      : h("p", { class: "center muted" }, "Schon verkauft oder verwertet."),
                  ]),
                { sub: kept ? coin(data.value) : "verkauft" },
              );
              if (!kept) tile.classList.add("kisten-sold");
              return tile;
            }),
          ),
        ),
      feed.length > 0 && h("div", { class: "card stack" }, h("div", { class: "label" }, "Live am Tisch"), h("div", { class: "kisten-feed" }, feed.map((e) => feedRow(e.pid, e.drop)))),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "🎒 Dein Inventar"), invSummary),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "📖 Sammelalbum"), albumBox),
      v.isHost && h("button", { class: "btn btn-ghost", onclick: () => confirm("Tageskisten für alle beenden?") && api.sendMove({ type: "end" }) }, "🏁 Beenden"),
    );
    refreshInvSummary();
  }

  function feedRow(pid: string, d: Drop): HTMLElement {
    const skin = skinById(d.skin)!;
    return h(
      "div",
      { class: "kisten-row", style: rc(skin.rarity) },
      h("img", { src: itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer }), alt: "" }),
      h("span", { class: "kisten-pname", style: "font-weight:500" }, h("b", null, nameOf(pid)), " · ", `${d.shimmer && !d.serial ? "✦ " : ""}${fullName(skin)}`),
      h("span", { class: "kisten-chip" }, money(d.value)),
    );
  }

  function banner(pid: string, d: Drop): void {
    const skin = skinById(d.skin)!;
    if (skin.rarity === TRUMP_RARITY) {
      // Ein anderer am Tisch hat eine Trumpfwaffe: alle sehen den großen Auftritt mit
      trumpMoment(d, sfx, nameOf(pid));
      return;
    }
    const el = h(
      "div",
      { class: "kisten-banner", style: rc(skin.rarity) },
      h("img", { src: itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer }), alt: "" }),
      h("div", null, h("b", null, `🔥 ${nameOf(pid)}`), " hat ", h("b", null, fullName(skin)), " gezogen!"),
    );
    document.body.append(el);
    setTimeout(() => el.remove(), 4400);
    sfx.reveal(Math.min(2, skin.rarity));
  }

  // ---------------------------------------------------------------- Duell

  let pendingPull = false;
  let pullTimer = 0;
  const landed = (d: Drop, v: View) => serverNow() >= d.at + v.spinMs;

  /** Plätze der Partie: alle, die schon etwas gezogen haben, plus alle aktuellen Mitspieler */
  function duelIds(v: View): string[] {
    const ids = new Set(players.map((p) => p.id));
    for (const r of v.rounds) for (const pid of Object.keys(r.drops)) ids.add(pid);
    return [...ids];
  }

  function duelTotalsShown(v: View): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of v.rounds) for (const [pid, d] of Object.entries(r.drops)) if (landed(d, v)) out[pid] = (out[pid] ?? 0) + d.value;
    return out;
  }

  function renderDuel(v: View): void {
    const idx = v.rounds.length - 1;
    const round = v.rounds[idx];
    if (!round) return;
    const c = caseById(round.case)!;
    replace(headLeft, h("span", { class: "kisten-pill" }, `⚔️ Runde ${idx + 1}/${v.totalRounds}`));

    const key = `d${idx}`;
    if (key !== shownKey) {
      shownKey = key;
      clearReels();
      pendingPull = false;
      showIdle(idleCase(round.case, `${c.emblem} ${money(c.price)}`));
    }
    const mine = round.drops[you];
    if (mine && !myReel) {
      pendingPull = false;
      spinOnStage(mine, toPerf(mine.at), v.spinMs, () => null, () => null, () => view && renderDuel(view));
    } else if (!mine && pendingPull) {
      idleLayer.querySelector(".kisten-idle")?.classList.replace("kisten-bob", "kisten-shake");
    }
    for (const [pid, d] of Object.entries(round.drops)) {
      if (pid === you || oppReels.has(pid)) continue;
      oppReels.set(pid, new Reel({ drop: d, startPerf: toPerf(d.at), duration: v.spinMs, small: true, onDone: () => view && renderDuelBelow(view) }));
    }
    renderDuelControls(v);
    updateDuelStatus(v);
    renderDuelBelow(v);
  }

  function duelMissing(v: View): string[] {
    const round = v.rounds[v.rounds.length - 1];
    return round ? duelIds(v).filter((id) => !round.drops[id]) : [];
  }

  function renderDuelControls(v: View): void {
    const round = v.rounds[v.rounds.length - 1];
    if (!round) return;
    const mine = round.drops[you];
    let label: string;
    let can = false;
    if (!mine) {
      can = !pendingPull && serverNow() >= round.openAt;
      label = pendingPull ? "Öffnet …" : "🔓 Kiste öffnen";
    } else if (spinning()) {
      label = SKIP_LABEL;
      can = true;
    } else {
      const others = duelMissing(v);
      label = others.length ? `Warte auf ${others.map(nameOf).join(", ")} …` : v.rounds.length < v.totalRounds ? "Nächste Runde gleich …" : "Gleich kommt die Auswertung …";
    }
    setControls(`duel:${label}:${can}`, () => [
      h(
        "button",
        {
          class: "kisten-go",
          type: "button",
          disabled: !can,
          onclick: () => {
            if (skipMine() || pendingPull) return;
            sfx.unlock();
            pendingPull = true;
            api.sendMove({ type: "pull" });
            renderDuel(view!);
            clearTimeout(pullTimer);
            pullTimer = window.setTimeout(() => {
              if (pendingPull && view?.phase === "duell" && !view.rounds[view.rounds.length - 1]?.drops[you]) {
                pendingPull = false;
                renderDuel(view);
              }
            }, 3000);
          },
        },
        label,
      ),
    ]);
  }

  function updateDuelStatus(v: View): void {
    const round = v.rounds[v.rounds.length - 1];
    if (!round) return;
    const c = caseById(round.case)!;
    if (!round.drops[you] && v.autoAt !== null && v.autoAt - serverNow() < 20_000) {
      stageStatus.textContent = `⏱️ Öffnet automatisch in ${Math.max(0, Math.ceil((v.autoAt - serverNow()) / 1000))} s`;
    } else {
      stageStatus.textContent = `${c.emblem} ${c.name} · ${money(c.price)}`;
    }
  }

  function renderDuelBelow(v: View): void {
    if (v.phase !== "duell") return;
    const totals = duelTotalsShown(v);
    const round = v.rounds[v.rounds.length - 1];
    const sorted = duelIds(v).sort((a, b) => (totals[b] ?? 0) - (totals[a] ?? 0));
    const lead = sorted.length > 1 && (totals[sorted[0]] ?? 0) > 0 ? sorted[0] : null;
    const myPast = v.rounds.map((r) => r.drops[you]).filter((d): d is Drop => !!d && landed(d, v));
    replace(
      below,
      v.playerCount >= PRIZE_MIN_PLAYERS &&
        h("div", { class: "card kisten-prize small" }, "🏆 Wer am Ende den höchsten Gesamtwert hat, bekommt ALLE Waffen dieser Partie ins Inventar – auch die der anderen."),
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Zwischenstand"),
        h(
          "div",
          null,
          sorted.map((pid) => {
            const d = round.drops[pid];
            const reel = oppReels.get(pid);
            const done = d && landed(d, v);
            return h(
              "div",
              { class: "kisten-opp" },
              h(
                "div",
                { class: "kisten-row" },
                h("span", { class: "kisten-pname" }, `${pid === lead ? "👑 " : ""}${nameOf(pid)}${pid === you ? " (du)" : ""}`),
                !d
                  ? h("span", { class: "muted small" }, "⏳ öffnet noch")
                  : done
                    ? h("span", { class: "kisten-chip", style: rc(skinById(d.skin)!.rarity) }, `+${money(d.value)}`)
                    : h("span", { class: "muted small" }, "🎰 dreht …"),
                h("span", { class: "kisten-num" }, coin(totals[pid] ?? 0)),
              ),
              reel && reel.el,
            );
          }),
        ),
      ),
      myPast.length > 0 && h("div", { class: "card stack" }, h("div", { class: "label" }, "Deine Runden"), h("div", { class: "kisten-loot" }, myPast.map((d) => lootTile(d, () => showDrop(d))))),
    );
  }

  // ---------------------------------------------------------------- Frei

  function openFree(): void {
    const v = view;
    if (!v || busy || spinning()) return;
    sfx.unlock();
    setBusy(true);
    if (screen.dataset.state !== "idle") showIdle(idleCase(selectedCase, null, true));
    else idleLayer.querySelector(".kisten-idle")?.classList.replace("kisten-bob", "kisten-shake");
    api.sendMove({ type: "open", case: selectedCase });
    renderFreeControls(v);
  }

  function hiddenValues(v: View): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of v.feed) if (e.pid !== you && !landed(e.drop, v)) out[e.pid] = (out[e.pid] ?? 0) + e.drop.value;
    if (spinning() && v.myDrops.some((d) => d.id === myReel!.drop.id)) out[you] = (out[you] ?? 0) + myReel!.drop.value;
    return out;
  }

  function renderFreeControls(v: View): void {
    const me = v.wallets[you];
    if (!me) {
      setControls("f-watch", () => [h("button", { class: "kisten-go", type: "button", disabled: true }, "Du schaust zu 👀")]);
      return;
    }
    const c = caseById(selectedCase)!;
    const ended = v.endAt !== null;
    const can = !busy && (spinning() || (!ended && me.balance >= c.price));
    const label = busy ? "Öffnet …" : spinning() ? SKIP_LABEL : ended ? "Runde beendet" : me.balance >= c.price ? `🔓 Öffnen · ${money(c.price)}` : "Nicht genug Spielgeld";
    setControls(`f:${selectedCase}:${label}:${can}:${me.balance}`, () =>
      caseControls(me.balance, can, label, () => skipMine() || openFree(), () => {
        if (!spinning() && !busy) showIdle(idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
        renderFreeControls(v);
      }),
    );
  }

  function renderFree(v: View): void {
    const me = v.wallets[you];
    const hidden = hiddenValues(v);
    replace(headLeft, h("span", { class: "kisten-pill" }, me ? coin(me.balance) : "👀"));
    stageStatus.textContent = me ? `🛒 Spielgeld · Beute ${coin(me.total - (hidden[you] ?? 0))}` : "🛒 Du schaust zu";

    const last = v.myDrops[v.myDrops.length - 1];
    if (last && last.id > lastAnimatedId) {
      lastAnimatedId = last.id;
      setBusy(false);
      spinOnStage(
        last,
        Math.min(performance.now(), toPerf(last.at)),
        v.spinMs,
        () => h("div", { class: "small", style: "opacity:.7" }, "Spielgeld – wird nicht gespeichert"),
        () => null,
        () => view && renderFree(view),
      );
    } else if (!myReel && !busy && !idleLayer.querySelector(".kisten-idle")) {
      showIdle(idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
    }
    renderFreeControls(v);

    const ranking = Object.entries(v.wallets).sort((a, b) => b[1].total - (hidden[b[0]] ?? 0) - (a[1].total - (hidden[a[0]] ?? 0)));
    const myLoot = v.myDrops.filter((d) => !spinning() || d.id !== myReel?.drop.id).sort((a, b) => b.value - a.value);
    const feed = v.feed.filter((e) => landed(e.drop, v)).slice().reverse();
    replace(
      below,
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Rangliste"),
        ranking.map(([pid, w], i) => {
          const t = w.total - (hidden[pid] ?? 0);
          return h(
            "div",
            { class: "kisten-row" },
            h("span", { class: "kisten-pname" }, `${i === 0 && t > 0 ? "👑" : `${i + 1}.`} ${nameOf(pid)}${pid === you ? " (du)" : ""}`),
            h("span", { class: "muted small" }, `${w.count}×`),
            h("span", { class: "kisten-num" }, coin(t)),
          );
        }),
      ),
      myLoot.length > 0 && h("div", { class: "card stack" }, h("div", { class: "label" }, `Deine Beute (${myLoot.length})`), h("div", { class: "kisten-loot" }, myLoot.slice(0, 30).map((d) => lootTile(d, () => showDrop(d))))),
      feed.length > 0 && h("div", { class: "card stack" }, h("div", { class: "label" }, "Live"), h("div", { class: "kisten-feed" }, feed.map((e) => feedRow(e.pid, e.drop)))),
      v.isHost && v.endAt === null && h("button", { class: "btn btn-ghost", onclick: () => confirm("Runde für alle beenden?") && api.sendMove({ type: "end" }) }, "🏁 Runde beenden"),
    );
  }

  /** Frei: Banner, wenn jemand anderes etwas Seltenes zieht (sobald seine Walze steht) */
  function announceFree(v: View): void {
    for (const e of v.feed) {
      if (announced.has(e.drop.id) || !landed(e.drop, v)) continue;
      announced.add(e.drop.id);
      if (e.pid !== you && isRare(e.drop) && serverNow() - (e.drop.at + v.spinMs) < 5000) banner(e.pid, e.drop);
    }
  }

  // ---------------------------------------------------------------- Ende

  function renderDone(v: View): void {
    clearReels();
    setControls("done", () => []);
    stageStatus.textContent = "";
    const mode = v.settings.mode;
    const totals: Record<string, number> = {};
    let mine: Drop[] = [];
    if (mode === "duell") {
      for (const r of v.rounds) for (const [pid, d] of Object.entries(r.drops)) totals[pid] = (totals[pid] ?? 0) + d.value;
      mine = v.rounds.map((r) => r.drops[you]).filter((d): d is Drop => !!d);
    } else if (mode === "frei") {
      for (const [pid, w] of Object.entries(v.wallets)) totals[pid] = w.total;
      mine = v.myDrops;
    } else {
      mine = dailyDrops.map((x) => x.drop);
    }
    mine = [...mine].sort((a, b) => b.value - a.value);
    const prizes = v.prizes[you] ?? [];
    const best = prizes[0] ?? mine[0];
    replace(headLeft, h("span", { class: "kisten-pill" }, prizes.length ? "🏆 Dein Gewinn" : mode === "taeglich" ? "📅 Bis morgen!" : `🏁 ${coin(totals[you] ?? 0)}`));
    if (best) showReveal(best, true, h("div", { class: "small", style: "opacity:.75" }, prizes.length ? "Dein wertvollstes Item aus dem Duell" : "Dein bester Drop"), null);
    else showIdle(h("div", { class: "kisten-msg" }, "Nichts gezogen."));
    const loggedIn = !!getSession().user;
    replace(
      below,
      prizes.length > 0 &&
        h(
          "div",
          { class: "card stack kisten-prize" },
          h("div", { class: "label" }, `🏆 Gewonnen fürs Inventar (${prizes.length} Waffen · ${coin(prizes.reduce((s, d) => s + d.value, 0))})`),
          h("div", { class: "kisten-loot" }, prizes.map((d) => lootTile(d, () => showDrop(d)))),
          h("p", { class: "small" }, loggedIn ? "Liegt jetzt in deinem 🎒 Inventar – behalten, verkaufen oder ins 🎡 Glücksrad." : "Ohne Konto kann der Gewinn leider nicht gespeichert werden."),
        ),
      mode !== "taeglich" &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, "Endstand"),
          Object.entries(totals)
            .sort((a, b) => b[1] - a[1])
            .map(([pid, t], i) =>
              h(
                "div",
                { class: "kisten-row" },
                h("span", { class: "kisten-pname" }, `${i === 0 ? "🏆" : `${i + 1}.`} ${nameOf(pid)}${pid === you ? " (du)" : ""}`),
                (v.prizes[pid]?.length ?? 0) > 0 && h("span", { class: "muted small" }, `🎒 +${v.prizes[pid].length}`),
                h("span", { class: "kisten-num" }, coin(t)),
              ),
            ),
        ),
      mine.length > 0 && h("div", { class: "card stack" }, h("div", { class: "label" }, `Deine Drops (${mine.length})`), h("div", { class: "kisten-loot" }, mine.slice(0, 40).map((d) => lootTile(d, () => showDrop(d))))),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "🎒 Dein Inventar"), invSummary),
    );
    if (prizes.length) setTimeout(reloadInventory, 1500); // Raum speichert im Hintergrund
    refreshInvSummary();
  }

  // ---------------------------------------------------------------- Takt

  function tick(): void {
    const v = view;
    if (!v) return;
    if (v.phase === "duell") {
      updateDuelStatus(v);
      renderDuelControls(v);
      const round = v.rounds[v.rounds.length - 1];
      const k = `${v.rounds.length}:${Object.values(round?.drops ?? {}).filter((d) => landed(d, v)).length}`;
      if (k !== lastTickKey) {
        lastTickKey = k;
        renderDuelBelow(v);
      }
    } else if (v.phase === "frei") {
      const k = `${v.feed.filter((e) => landed(e.drop, v)).length}`;
      if (k !== lastTickKey) {
        lastTickKey = k;
        announceFree(v);
        if (!busy) renderFree(v);
      }
    } else if (v.phase === "taeglich") {
      const k = `${tableFeed.filter((e) => Date.now() >= e.seenAt + v.spinMs).length}`;
      if (k !== lastTickKey) {
        lastTickKey = k;
        renderDailyBelow(v);
      }
    }
  }
  ticker = window.setInterval(tick, 250);

  reloadInventory();

  return {
    update(state) {
      const v = state.view;
      const prev = view;
      view = v;
      you = state.you;
      players = state.players;
      offset = v.now - Date.now();

      if (prev && prev.phase !== v.phase) {
        clearReels();
        shownKey = "";
        lastTickKey = "";
        controlsKey = "";
        setBusy(false);
        if (v.phase === "prep") dailyDrops = [];
      }
      if (!prev && v.phase === "frei") {
        // Nach Neuladen: alte Drops nicht noch einmal drehen
        const last = v.myDrops[v.myDrops.length - 1];
        if (last && serverNow() > last.at + v.spinMs + 500) lastAnimatedId = last.id;
        for (const e of v.feed) if (serverNow() - (e.drop.at + v.spinMs) > 5000) announced.add(e.drop.id);
      }
      if (v.phase === "taeglich" && prev?.phase !== "taeglich") fetchDaily();

      if (v.phase === "prep") renderPrep(v);
      else if (v.phase === "taeglich") renderDaily(v);
      else if (v.phase === "duell") renderDuel(v);
      else if (v.phase === "frei") renderFree(v);
      else renderDone(v);
    },
    relay(from, data) {
      // Tageskisten: Drops der anderen am Tisch (nur Anzeige – das Konto hat sie geprüft)
      const v = view;
      const msg = data as { t?: unknown; d?: unknown };
      if (!v || v.phase !== "taeglich" || msg?.t !== "d" || !isSavedDrop(msg.d)) return;
      const d = msg.d as Drop;
      if (typeof d.id !== "number" || !caseById(d.case)) return;
      tableFeed.push({ pid: from, drop: d, seenAt: Date.now() });
      if (tableFeed.length > 40) tableFeed.shift();
      if (isRare(d)) setTimeout(() => !destroyed && banner(from, d), v.spinMs);
    },
    destroy() {
      destroyed = true;
      closeTrumpMoment();
      closeAlbum();
      clearInterval(ticker);
      clearTimeout(busyTimer);
      clearTimeout(pullTimer);
      clearReels();
      root.removeEventListener("pointerdown", unlock);
      sfx.close();
      document.querySelectorAll(".kisten-banner").forEach((e) => e.remove());
    },
  };
});
