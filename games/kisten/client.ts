/**
 * „Kistenrausch“ – Browser-UI.
 *
 * Große, dunkle Bühne = Kistenwahl + Öffnen-Knopf + Walze + Enthüllung (das Herz des Spiels).
 * Darunter je nach Phase:
 *   prep     – Einstellungen (Host), Inventar-Vorschau, Kisten-Galerie mit Inhalt & Chancen
 *   taeglich – Tageskisten übers Konto (GET/POST /api/me/kisten…), Live-Tisch per Relay (nur Anzeige)
 *   duell    – jeder tippt selbst „Öffnen“, Mini-Walzen der Mitspieler, Zwischenstand
 *   frei     – Spielgeld, eigene Beute, Rangliste, Live-Feed
 * Das 🎒 Inventar (Legendär/Mythisch im Konto) ist jederzeit oben erreichbar.
 */
import { defineClient } from "../client-types";
import { confetti, h, injectStyle, modal, replace } from "../../client/dom";
import { post, request } from "../../client/api";
import { getSession } from "../../client/session";
import type { PublicPlayer } from "../../shared/protocol";
import type { FeedEntry, Mode, Move, Settings, View } from "./server";
import type { DailyInfo } from "./daily";
import { caseUrl, itemUrl } from "./client-art";
import { Reel, cardEl } from "./client-reel";
import { Sfx } from "./client-sound";
import {
  CASES,
  CONDITIONS,
  MODELS,
  RARITIES,
  SAVE_MIN_RARITY,
  caseById,
  caseContents,
  conditionOf,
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
const GAME_ID = "kisten";

const CSS = `
.kisten { display: flex; flex-direction: column; gap: var(--space-3); }
.kisten-bar { display: flex; align-items: center; gap: var(--space-2); }
.kisten-bar .kisten-title { font-weight: 800; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kisten-iconbtn { min-width: 44px; min-height: 44px; border-radius: 999px; border: 1px solid var(--border); color: var(--text);
  background: var(--surface); font-size: 1.1rem; touch-action: manipulation; cursor: pointer; padding: 0 10px; font-weight: 800; }
.kisten-iconbtn[aria-pressed="false"] { opacity: .5; }
.kisten-inv { font-size: .95rem; white-space: nowrap; }

/* ---------- Bühne ---------- */
.kisten-stage { position: relative; border-radius: var(--radius-lg); overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--fun-6) 24%, black), color-mix(in srgb, var(--fun-5) 8%, black) 70%);
  color: color-mix(in srgb, white 92%, var(--fun-5)); padding: var(--space-3); box-shadow: var(--shadow);
  min-height: min(68dvh, 620px); display: flex; flex-direction: column; gap: var(--space-3);
  margin-inline: calc(-1 * min(var(--space-2), 2vw)); }
.kisten-stage-head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); font-weight: 800; }
.kisten-sub { opacity: .75; font-weight: 600; font-size: .9rem; text-align: right; }
.kisten-pill { padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, white 12%, transparent);
  font-weight: 900; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kisten-stage-body { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: var(--space-2); }
.kisten-idle { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-2);
  text-align: center; }
.kisten-idle img { width: min(62vw, 250px); filter: drop-shadow(0 10px 26px color-mix(in srgb, var(--fun-6) 55%, transparent)); }
.kisten-idle .kisten-idle-name { font-size: 1.2rem; font-weight: 900; }
.kisten-bob img { animation: kisten-bob 2.4s ease-in-out infinite; }
@keyframes kisten-bob { 50% { transform: translateY(-8px) rotate(-1.5deg); } }
.kisten-shake img { animation: kisten-shake .5s ease-in-out infinite; }
@keyframes kisten-shake { 25% { transform: rotate(-4deg) scale(1.04); } 75% { transform: rotate(4deg) scale(1.04); } }
.kisten-status { text-align: center; font-weight: 700; opacity: .85; min-height: 1.4em; }
.kisten-msg { text-align: center; display: flex; flex-direction: column; gap: var(--space-2); align-items: center; padding: var(--space-3); }

/* ---------- Bedienung auf der Bühne ---------- */
.kisten-controls { display: flex; flex-direction: column; gap: var(--space-2); }
.kisten-strip-cases { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 6px; scroll-snap-type: x mandatory;
  -webkit-overflow-scrolling: touch; scrollbar-width: none; }
.kisten-strip-cases::-webkit-scrollbar { display: none; }
.kisten-pick { position: relative; flex: 0 0 auto; width: 92px; display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 6px 4px; border-radius: var(--radius); border: 2px solid transparent; scroll-snap-align: center;
  background: color-mix(in srgb, white 8%, transparent); color: inherit; font: inherit; cursor: pointer; touch-action: manipulation; }
.kisten-pick img { width: 78px; }
.kisten-pick b { font-size: .72rem; line-height: 1.1; }
.kisten-pick small { font-weight: 900; font-variant-numeric: tabular-nums; }
.kisten-pick[aria-pressed="true"] { border-color: var(--fun-3); background: color-mix(in srgb, var(--fun-3) 18%, transparent); }
.kisten-pick:disabled { opacity: .4; }
.kisten-pick .kisten-info { position: absolute; right: 2px; top: 2px; width: 26px; height: 26px; border-radius: 50%; border: 0;
  background: color-mix(in srgb, black 45%, transparent); color: inherit; font-size: .8rem; cursor: pointer; }
.kisten-go { min-height: 60px; font-size: 1.2rem; font-weight: 900; border-radius: var(--radius); border: 0; cursor: pointer;
  touch-action: manipulation; color: black; background: linear-gradient(180deg, color-mix(in srgb, var(--fun-3) 80%, white), var(--fun-2));
  box-shadow: 0 6px 0 color-mix(in srgb, var(--fun-2) 60%, black), 0 10px 24px color-mix(in srgb, var(--fun-2) 40%, transparent);
  transition: transform .08s; }
.kisten-go:active:not(:disabled) { transform: translateY(4px); box-shadow: 0 2px 0 color-mix(in srgb, var(--fun-2) 60%, black); }
.kisten-go:disabled { filter: grayscale(.8); opacity: .55; cursor: default; }
.kisten-go-pulse:not(:disabled) { animation: kisten-pulse 1.4s ease-in-out infinite; }
@keyframes kisten-pulse { 50% { transform: scale(1.03); } }
.kisten-ghost { min-height: 44px; border-radius: var(--radius); border: 1px solid color-mix(in srgb, white 25%, transparent);
  background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }

/* ---------- Walze ---------- */
.kisten-reel { position: relative; overflow: hidden; height: 150px; border-radius: var(--radius);
  background: color-mix(in srgb, black 55%, transparent); flex: none;
  -webkit-mask-image: linear-gradient(90deg, transparent, black 12%, black 88%, transparent);
  mask-image: linear-gradient(90deg, transparent, black 12%, black 88%, transparent); }
.kisten-reel-sm { height: 52px; border-radius: 10px; }
.kisten-strip { position: absolute; left: 0; top: 0; bottom: 0; display: flex; gap: 8px; padding: 10px 0; will-change: transform; }
.kisten-reel-sm .kisten-strip { gap: 3px; padding: 4px 0; }
.kisten-card { position: relative; flex: 0 0 140px; border-radius: 12px; overflow: hidden; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--rc) 50%, black), color-mix(in srgb, var(--rc) 14%, black) 75%);
  box-shadow: inset 0 -5px 0 var(--rc), inset 0 0 0 1px color-mix(in srgb, var(--rc) 40%, transparent); }
.kisten-card img { width: 96%; height: auto; pointer-events: none; user-select: none; -webkit-user-drag: none; }
.kisten-card-sm { flex-basis: 64px; border-radius: 6px; box-shadow: inset 0 -3px 0 var(--rc); }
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
.kisten-skip { position: absolute; right: 8px; bottom: 8px; z-index: 2; font-size: .8rem; padding: 4px 10px; min-height: 32px;
  border-radius: 999px; border: 0; background: color-mix(in srgb, white 16%, transparent); color: inherit; }

/* ---------- Enthüllung ---------- */
.kisten-reveal { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center;
  gap: 4px; padding: var(--space-1) 0; animation: kisten-in .45s cubic-bezier(.2, 1.4, .4, 1) both; }
@keyframes kisten-in { from { opacity: 0; transform: translateY(14px) scale(.9); } to { opacity: 1; transform: none; } }
.kisten-art { position: relative; width: min(100%, 440px); aspect-ratio: 2 / 1; display: grid; place-items: center; }
.kisten-art > img { position: relative; width: 100%; height: 100%; object-fit: contain; z-index: 1;
  filter: drop-shadow(0 6px 16px color-mix(in srgb, var(--rc) 55%, transparent)); }
.kisten-rays { position: absolute; left: 50%; top: 50%; width: 150%; aspect-ratio: 1; transform: translate(-50%, -50%);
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
.kisten-rarity { font-size: .8rem; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; color: var(--rc);
  text-shadow: 0 0 10px color-mix(in srgb, var(--rc) 60%, transparent); }
.kisten-name { font-size: 1.25rem; font-weight: 900; line-height: 1.2; }
.kisten-meta { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; font-size: .82rem; }
.kisten-meta span { padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, white 12%, transparent); }
.kisten-meta .kisten-shim { background: linear-gradient(90deg, var(--fun-1), var(--fun-3), var(--fun-4), var(--fun-5), var(--fun-6));
  color: black; font-weight: 800; }
.kisten-value { font-size: 1.6rem; font-weight: 900; font-variant-numeric: tabular-nums; }
.kisten-saved { font-size: .9rem; font-weight: 800; color: var(--fun-3); }
.kisten-wear { width: min(100%, 220px); height: 6px; border-radius: 3px; position: relative; margin: 2px 0 6px;
  background: linear-gradient(90deg, var(--fun-4) 0 7%, color-mix(in srgb, var(--fun-4) 60%, var(--fun-3)) 7% 15%, var(--fun-3) 15% 38%, var(--fun-2) 38% 45%, var(--fun-1) 45%); }
.kisten-wear i { position: absolute; top: -4px; width: 3px; height: 14px; border-radius: 2px; background: white;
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
.kisten-loot button, .kisten-loot > div { all: unset; cursor: pointer; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: color-mix(in srgb, var(--rc) 10%, var(--surface-2)); box-shadow: inset 0 -3px 0 var(--rc); }
.kisten-loot .kisten-card { flex: none; aspect-ratio: 2 / 1.15; border-radius: 0; box-shadow: none; }
.kisten-loot span { font-size: .7rem; padding: 2px 6px 6px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-loot span b { font-variant-numeric: tabular-nums; }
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
.kisten-detail { background: color-mix(in srgb, var(--fun-5) 8%, black); color: white; border-radius: var(--radius); padding: var(--space-3); }

@media (prefers-reduced-motion: reduce) {
  .kisten-rays, .kisten-holo::before, .kisten-bob img, .kisten-shake img, .kisten-win::after, .kisten-go-pulse { animation: none !important; }
  .kisten-win, .kisten-reveal, .kisten-flash { animation-duration: .01s; }
}
`;

// ------------------------------------------------------------------ Helfer

const rc = (rarity: number) => `--rc:${RARITIES[rarity].css}`;
const coin = (cents: number) => `${money(cents)} 🪙`;
const isRare = (d: SavedDrop) => (skinById(d.skin)?.rarity ?? 0) >= SAVE_MIN_RARITY;

function duration(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

function bigArt(d: SavedDrop, opts: { flash?: boolean } = {}): HTMLElement {
  const skin = skinById(d.skin)!;
  const url = itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer });
  const art = h("div", { class: "kisten-art", style: rc(skin.rarity) });
  if (skin.rarity >= 2) art.append(h("div", { class: "kisten-rays" }));
  art.append(h("div", { class: "kisten-halo" }), h("img", { src: url, alt: fullName(skin) }));
  if (d.shimmer) art.append(h("div", { class: "kisten-holo", style: `-webkit-mask-image:url(${url});mask-image:url(${url})` }));
  if (opts.flash) art.append(h("div", { class: "kisten-flash" }));
  return art;
}

function dropInfo(d: SavedDrop): HTMLElement[] {
  const skin = skinById(d.skin)!;
  const cond = conditionOf(d.wear);
  return [
    h("div", { class: "kisten-rarity" }, RARITIES[skin.rarity].name),
    h("div", { class: "kisten-name" }, `${d.shimmer ? "✦ " : ""}${fullName(skin)}`),
    h(
      "div",
      { class: "kisten-meta" },
      h("span", null, cond.name),
      h("span", null, `Abnutzung ${d.wear.toFixed(3).replace(".", ",")}`),
      h("span", null, `Muster #${d.seed}`),
      d.shimmer && h("span", { class: "kisten-shim" }, "✦ Schimmer"),
    ),
    h("div", { class: "kisten-wear", title: "Abnutzung" }, h("i", { style: `left:${Math.min(100, d.wear * 100)}%` })),
    h("div", { class: "kisten-value" }, coin(d.value)),
  ];
}

function lootCard(d: SavedDrop): HTMLElement {
  const skin = skinById(d.skin)!;
  return h(
    "div",
    { class: "kisten-card", style: rc(skin.rarity) },
    h("img", { src: itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer }), alt: "", decoding: "async" }),
  );
}

function lootTile(d: SavedDrop, onClick: () => void): HTMLElement {
  const skin = skinById(d.skin)!;
  return h(
    "button",
    { style: rc(skin.rarity), onclick: onClick },
    lootCard(d),
    h("span", null, `${d.shimmer ? "✦ " : ""}${MODELS[skin.model].name}`, h("br"), h("b", null, coin(d.value))),
  );
}

function showDrop(d: SavedDrop, extra?: HTMLElement | null): void {
  const skin = skinById(d.skin)!;
  let close = () => {};
  close = modal(
    h(
      "div",
      { class: "card stack kisten-modal" },
      h("div", { class: "kisten-detail" }, h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(d), ...dropInfo(d)), extra ?? null),
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    ),
  );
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
        tiers[r].map((s) =>
          h("div", { style: rc(r) }, cardEl(s, false), h("span", null, r === 4 ? s.name : `${MODELS[s.model].name} | ${s.name}`)),
        ),
      ),
    );
  }
  body.append(
    h("p", { class: "muted small" }, `Zustand: ${CONDITIONS.map((x) => x.name).join(" · ")}. 10 % Chance auf ✦ Schimmer (Wert ×1,8).`),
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

// ------------------------------------------------------------------ Inventar (Konto)

interface InvItem {
  id: number;
  data: SavedDrop;
  createdAt: number;
}

let invCache: InvItem[] | null = null;

async function loadInventory(force = false): Promise<InvItem[] | null> {
  if (!getSession().user) return null;
  if (invCache && !force) return invCache;
  const res = await request<{ items: { id: number; data: unknown; createdAt: number }[] }>(`/api/me/items?game=${GAME_ID}`);
  invCache = res.items.filter((i): i is InvItem => isSavedDrop(i.data));
  return invCache;
}

async function showInventory(sfx: Sfx, onChange: () => void): Promise<void> {
  let close = () => {};
  const box = h("div", { class: "card stack kisten-modal" }, h("h3", { class: "h2" }, "🎒 Dein Inventar"));
  close = modal(box);
  if (!getSession().user) {
    box.append(
      h("p", null, "Mit Konto landen hier deine Legendär- und ★ Mythisch-Items aus den Tageskisten und deine Duell-Gewinne – dauerhaft."),
      h("a", { class: "btn btn-primary", href: "/konto", target: "_blank", rel: "noopener" }, "Konto anlegen / anmelden"),
      h("p", { class: "muted small" }, "Tipp: Nach dem Anmelden diesen Raum neu laden."),
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    );
    return;
  }
  const list = h("div", { class: "muted" }, "Lädt …");
  box.append(list, h("button", { class: "btn", onclick: () => close() }, "Schließen"));
  let items: InvItem[];
  try {
    items = (await loadInventory(true)) ?? [];
  } catch (e) {
    replace(list, (e as Error).message);
    return;
  }
  const render = () => {
    if (!items.length) {
      replace(list, "Noch leer. Legendär (rot) und ★ Mythisch (gold) aus den Tageskisten – oder ein Duell-Sieg – landen hier. Viel Glück! 🍀");
      return;
    }
    items.sort((a, b) => b.data.value - a.data.value);
    const total = items.reduce((s, i) => s + i.data.value, 0);
    list.className = "stack";
    replace(
      list,
      h("div", { class: "kisten-row" }, h("span", { class: "kisten-pname" }, `${items.length} Stück`), h("span", { class: "kisten-num" }, `Wert ${coin(total)}`)),
      h("div", { class: "kisten-loot" }, items.map((it) => lootTile(it.data, () => detail(it)))),
    );
  };
  const detail = (it: InvItem) => {
    let closeD = () => {};
    const skin = skinById(it.data.skin)!;
    closeD = modal(
      h(
        "div",
        { class: "card stack kisten-modal" },
        h(
          "div",
          { class: "kisten-detail" },
          h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(it.data), ...dropInfo(it.data)),
          h("div", { class: "small center", style: "opacity:.7" }, `Bekommen am ${new Date(it.createdAt).toLocaleDateString("de-DE")} · ${caseById(it.data.case)?.name ?? "Kiste"}`),
        ),
        h(
          "button",
          {
            class: "btn btn-ghost",
            onclick: async () => {
              if (!confirm("Wirklich aus dem Inventar entfernen?")) return;
              try {
                await post("/api/me/items/delete", { id: it.id });
                items = items.filter((x) => x.id !== it.id);
                invCache = items;
                render();
                onChange();
                closeD();
              } catch (e) {
                alert((e as Error).message);
              }
            },
          },
          "🗑️ Entfernen",
        ),
        h("button", { class: "btn", onclick: () => closeD() }, "Zurück"),
      ),
    );
    sfx.reveal(Math.min(2, skin.rarity));
  };
  render();
}

// ------------------------------------------------------------------ UI

export default defineClient<View, Move>((root, api) => {
  injectStyle(GAME_ID, CSS);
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

  // --- Kopfzeile
  const soundBtn = h("button", { class: "kisten-iconbtn", "aria-pressed": String(sfx.enabled), title: "Ton" }, sfx.enabled ? "🔊" : "🔇");
  soundBtn.onclick = () => {
    soundBtn.setAttribute("aria-pressed", String(sfx.toggleSound()));
    soundBtn.textContent = sfx.enabled ? "🔊" : "🔇";
  };
  const buzzBtn = h("button", { class: "kisten-iconbtn", "aria-pressed": String(sfx.buzz), title: "Vibration" }, "📳");
  buzzBtn.onclick = () => buzzBtn.setAttribute("aria-pressed", String(sfx.toggleBuzz()));
  const invBtn = h("button", { class: "kisten-iconbtn kisten-inv", title: "Inventar" }, "🎒 Inventar");
  invBtn.onclick = () => void showInventory(sfx, refreshInvSummary);
  const title = h("div", { class: "kisten-title" });
  const bar = h("div", { class: "kisten-bar" }, title, invBtn, soundBtn, buzzBtn);

  // --- Bühne
  const stageHead = h("div", { class: "kisten-stage-head" });
  const stageBody = h("div", { class: "kisten-stage-body" });
  const stageStatus = h("div", { class: "kisten-status" });
  const controls = h("div", { class: "kisten-controls" });
  const stage = h("div", { class: "kisten-stage" }, stageHead, stageBody, stageStatus, controls);
  const below = h("div", { class: "stack-lg" });
  replace(root, h("div", { class: "kisten" }, bar, stage, below));

  // --- Walzen-Zustand
  let myReel: Reel | null = null;
  const oppReels = new Map<string, Reel>();
  let shownKey = "";
  let selectedCase: CaseId = "werkstatt";
  let busy = false;
  let busyTimer = 0;
  let lastAnimatedId = 0;
  const announced = new Set<number>();
  let ticker = 0;
  let lastTickKey = "";

  // Tageskisten
  let daily: DailyInfo | null = null;
  let dailyState: "loading" | "ok" | "guest" | "error" = "loading";
  let dailyDrops: Drop[] = [];
  let tableFeed: { pid: string; drop: Drop; seenAt: number }[] = [];

  function clearReels(): void {
    myReel?.destroy();
    myReel = null;
    for (const r of oppReels.values()) r.destroy();
    oppReels.clear();
  }
  const spinning = () => !!myReel && !myReel.finished;
  function setBusy(on: boolean): void {
    busy = on;
    clearTimeout(busyTimer);
    if (on) busyTimer = window.setTimeout(() => setBusy(false), 3000);
  }

  // ---------------------------------------------------------------- Bausteine

  function revealPanel(d: Drop, late: boolean, note: HTMLElement | null, actions: HTMLElement | null): HTMLElement {
    const skin = skinById(d.skin)!;
    const el = h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(d, { flash: !late }), ...dropInfo(d), note, actions);
    if (!late) {
      sfx.land();
      setTimeout(() => sfx.reveal(skin.rarity), skin.rarity === 4 ? 120 : 60);
      if (skin.rarity >= 3) setTimeout(() => confetti(skin.rarity === 4 ? 160 : 90), skin.rarity === 4 ? 700 : 250);
    }
    return el;
  }

  /** Walze auf der Bühne starten; danach Enthüllung mit Hinweis + Knöpfen */
  function spinOnStage(d: Drop, startPerf: number, duration: number, note: () => HTMLElement | null, actions: () => HTMLElement | null, onDone?: () => void): void {
    clearReels();
    const late = performance.now() > startPerf + duration + 500;
    const wrap = h("div", { class: "stack" });
    const skipBtn = h("button", { class: "kisten-skip", type: "button" }, "⏩ Überspringen");
    const reel = new Reel({
      drop: d,
      startPerf: late ? performance.now() - duration : startPerf,
      duration,
      sfx,
      onDone: (wasLate) => {
        skipBtn.remove();
        wrap.append(revealPanel(d, wasLate, note(), actions()));
        onDone?.();
      },
    });
    myReel = reel;
    skipBtn.onclick = () => reel.skip();
    reel.el.addEventListener("click", () => reel.skip());
    wrap.append(h("div", { class: "kisten-reelbox" }, reel.el, !late && skipBtn));
    replace(stageBody, wrap);
    if (!late) sfx.open();
  }

  function idleCase(id: CaseId, sub: string | null, shake = false): HTMLElement {
    const c = caseById(id)!;
    return h(
      "div",
      { class: `kisten-idle ${shake ? "kisten-shake" : "kisten-bob"}` },
      h("img", { src: caseUrl(c.id), alt: "" }),
      h("div", { class: "kisten-idle-name" }, c.name),
      sub && h("div", { class: "kisten-sub", style: "text-align:center" }, sub),
    );
  }

  /** Kisten-Auswahl (waagrecht wischbar) + großer Öffnen-Knopf */
  function caseControls(balance: number | null, canOpen: boolean, label: string, onOpen: () => void, rerender: () => void): HTMLElement[] {
    const strip = h(
      "div",
      { class: "kisten-strip-cases" },
      CASES.map((k) => {
        const btn = h(
          "button",
          {
            class: "kisten-pick",
            type: "button",
            "aria-pressed": String(k.id === selectedCase),
            disabled: balance !== null && balance < k.price,
            onclick: () => {
              selectedCase = k.id;
              rerender();
            },
          },
          h("img", { src: caseUrl(k.id), alt: "" }),
          h("b", null, k.name.replace("-Kiste", "")),
          h("small", null, money(k.price)),
        );
        btn.append(
          h("span", { class: "kisten-info", role: "button", "aria-label": "Inhalt", onclick: (e: Event) => { e.stopPropagation(); showContents(k.id); } }, "ⓘ"),
        );
        return btn;
      }),
    );
    const go = h("button", { class: "kisten-go kisten-go-pulse", type: "button", disabled: !canOpen, onclick: onOpen }, label);
    requestAnimationFrame(() => strip.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }));
    return [strip, go];
  }

  // ---------------------------------------------------------------- Inventar-Vorschau

  const invSummary = h("div", { class: "stack" });
  function refreshInvSummary(): void {
    const user = getSession().user;
    invBtn.textContent = invCache && user ? `🎒 ${invCache.length}` : "🎒 Inventar";
    if (!user) {
      replace(invSummary, h("p", { class: "muted small" }, "Mit Konto sammelst du Legendär- und ★ Mythisch-Items dauerhaft in deinem Inventar."));
      return;
    }
    if (!invCache) {
      replace(invSummary, h("p", { class: "muted small" }, "Lädt …"));
      return;
    }
    const top = [...invCache].sort((a, b) => b.data.value - a.data.value).slice(0, 3);
    replace(
      invSummary,
      h("div", { class: "kisten-row" }, h("span", { class: "kisten-pname" }, `${invCache.length} Items`), h("span", { class: "kisten-num" }, coin(invCache.reduce((s, i) => s + i.data.value, 0)))),
      top.length > 0 && h("div", { class: "kisten-loot" }, top.map((it) => lootTile(it.data, () => showDrop(it.data)))),
      h("button", { class: "btn", onclick: () => void showInventory(sfx, refreshInvSummary) }, "🎒 Inventar öffnen"),
    );
  }
  function reloadInventory(): void {
    loadInventory(true)
      .then(() => !destroyed && refreshInvSummary())
      .catch(() => undefined);
  }

  // ---------------------------------------------------------------- Vorbereitung

  const MODE_INFO: Record<Mode, { icon: string; name: string; text: string }> = {
    taeglich: { icon: "📅", name: "Tageskisten", text: "100 🪙 pro Tag fürs Konto. Legendär & Mythisch kommen in dein Inventar." },
    duell: { icon: "⚔️", name: "Duell", text: "Runde für Runde dieselbe Kiste – jeder öffnet selbst. Der Sieger bekommt alle Legendär-/Mythisch-Items der Partie." },
    frei: { icon: "🛒", name: "Frei öffnen", text: "Spielgeld zum Ausprobieren. Hier wird nichts gespeichert." },
  };

  function renderPrep(v: View): void {
    title.textContent = "🎁 Kistenrausch";
    const s = v.settings;
    const set = (patch: Partial<Settings>) => api.sendMove({ type: "settings", settings: patch });
    const info = MODE_INFO[s.mode];
    replace(stageHead, h("span", null, `${info.icon} ${info.name}`), h("span", { class: "kisten-sub" }, v.isHost ? "Du bist Host" : "Host stellt ein"));
    const showCase: CaseId = s.mode === "duell" && s.duelCase !== "mix" ? s.duelCase : "drache";
    replace(
      stageBody,
      idleCase(
        showCase,
        s.mode === "duell" ? `${s.rounds} Runden · ${s.duelCase === "mix" ? "gemischte Kisten" : "immer diese Kiste"}` : s.mode === "frei" ? `${coin(s.budget)} Spielgeld pro Kopf` : "Jeden Tag 100 🪙 – für alle mit Konto",
      ),
    );
    stageStatus.textContent = "";
    replace(
      controls,
      v.isHost
        ? h("button", { class: "kisten-go kisten-go-pulse", type: "button", onclick: () => { sfx.unlock(); api.sendMove({ type: "start" }); } }, "Los geht's! 🎁")
        : h("div", { class: "kisten-status" }, "Warte, bis der Host startet …"),
    );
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
  }

  // ---------------------------------------------------------------- Tageskisten

  function fetchDaily(): void {
    dailyState = "loading";
    request<DailyInfo>("/api/me/kisten")
      .then((d) => {
        daily = d;
        dailyState = "ok";
      })
      .catch((e: Error) => {
        dailyState = /anmelden/i.test(e.message) ? "guest" : "error";
      })
      .finally(() => {
        if (!destroyed && view?.phase === "taeglich") renderDaily(view);
      });
  }

  function openDaily(): void {
    if (busy || spinning() || !daily) return;
    const c = caseById(selectedCase)!;
    if (daily.balance < c.price) return;
    sfx.unlock();
    setBusy(true);
    renderDailyControls();
    post<{ drop: Drop; saved: boolean } & DailyInfo>("/api/me/kisten/open", { case: c.id })
      .then((res) => {
        setBusy(false);
        if (destroyed) return;
        daily = { balance: res.balance, budget: res.budget, resetAt: res.resetAt };
        const d = res.drop;
        dailyDrops.push(d);
        api.relay({ t: "d", d });
        const v = view!;
        spinOnStage(
          d,
          performance.now(),
          v.spinMs,
          () => (res.saved ? h("div", { class: "kisten-saved" }, "🎒 Ab in dein Inventar!") : null),
          () => null,
          () => {
            if (res.saved) reloadInventory();
            renderDaily(view!);
          },
        );
        renderDaily(v);
      })
      .catch((e: Error) => {
        setBusy(false);
        api.toast(e.message);
        fetchDaily();
      });
  }

  function renderDailyControls(): void {
    const v = view;
    if (!v || v.phase !== "taeglich") return;
    if (dailyState !== "ok" || !daily) {
      replace(controls);
      return;
    }
    const c = caseById(selectedCase)!;
    const can = !busy && !spinning() && daily.balance >= c.price;
    const label = busy ? "Öffnet …" : spinning() ? "Walze läuft …" : daily.balance < c.price ? (daily.balance < 100 ? "Für heute leer 😴" : "Zu teuer") : `🔓 Öffnen · ${money(c.price)}`;
    replace(controls, ...caseControls(daily.balance, can, label, openDaily, () => { if (!myReel) renderDailyStage(); renderDailyControls(); }));
  }

  function renderDailyStage(): void {
    if (myReel) return; // Walze/Enthüllung bleibt stehen
    if (dailyState === "loading") {
      replace(stageBody, h("div", { class: "kisten-msg" }, "Lädt dein Tagesguthaben …"));
    } else if (dailyState === "guest") {
      replace(
        stageBody,
        h(
          "div",
          { class: "kisten-msg" },
          h("div", { style: "font-size:2.4rem" }, "📅"),
          h("b", null, "Tageskisten gibt's mit Konto"),
          h("div", { class: "small", style: "opacity:.8" }, "Jeden Tag 100 🪙 – und Legendär/Mythisch bleiben in deinem Inventar."),
          h("a", { class: "btn btn-primary", href: "/konto", target: "_blank", rel: "noopener" }, "Konto anlegen / anmelden"),
          h("div", { class: "small", style: "opacity:.7" }, "Danach diesen Raum neu laden."),
        ),
      );
    } else if (dailyState === "error") {
      replace(stageBody, h("div", { class: "kisten-msg" }, "Guthaben konnte nicht geladen werden.", h("button", { class: "kisten-ghost", onclick: fetchDaily }, "Nochmal versuchen")));
    } else {
      replace(stageBody, idleCase(selectedCase, `${coin(caseById(selectedCase)!.price)}`));
    }
  }

  function renderDaily(v: View): void {
    title.textContent = "📅 Tageskisten";
    const sub = daily ? `Neue 🪙 in ${duration(daily.resetAt - Date.now())}` : "";
    replace(stageHead, h("span", { class: "kisten-pill" }, daily ? coin(daily.balance) : "– 🪙"), h("span", { class: "kisten-sub" }, sub));
    stageStatus.textContent = "";
    renderDailyStage();
    renderDailyControls();
    const feed = tableFeed.filter((e) => Date.now() >= e.seenAt + v.spinMs).slice(-20).reverse();
    const mine = [...dailyDrops].filter((d) => !spinning() || d.id !== myReel?.drop.id).sort((a, b) => b.value - a.value);
    replace(
      below,
      mine.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, `Heute gezogen (${dailyDrops.length})`),
          h("div", { class: "kisten-loot" }, mine.slice(0, 30).map((d) => lootTile(d, () => showDrop(d, isRare(d) ? h("div", { class: "kisten-saved center" }, "🎒 Liegt in deinem Inventar") : null)))),
          h("p", { class: "muted small" }, "Nur Legendär & ★ Mythisch bleiben im Inventar – der Rest ist nach dem Spiel weg."),
        ),
      feed.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, "Live am Tisch"),
          h("div", { class: "kisten-feed" }, feed.map((e) => feedRow(e.pid, e.drop))),
        ),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "🎒 Dein Inventar"), invSummary),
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
      h("span", { class: "kisten-pname", style: "font-weight:500" }, h("b", null, nameOf(pid)), " · ", `${d.shimmer ? "✦ " : ""}${fullName(skin)}`),
      h("span", { class: "kisten-chip" }, money(d.value)),
    );
  }

  function banner(pid: string, d: Drop): void {
    const skin = skinById(d.skin)!;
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

  function landed(d: Drop, v: View): boolean {
    return serverNow() >= d.at + v.spinMs;
  }

  /** Plätze der Partie: alle, die schon etwas gezogen haben, plus alle aktuellen Mitspieler (Zuschauer gibt es im Duell nicht) */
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
    title.textContent = `⚔️ Runde ${idx + 1}/${v.totalRounds}`;
    replace(stageHead, h("span", { class: "kisten-pill" }, `Runde ${idx + 1}/${v.totalRounds}`), h("span", { class: "kisten-sub" }, `${c.emblem} ${c.name} · ${money(c.price)}`));

    const key = `d${idx}`;
    if (key !== shownKey) {
      shownKey = key;
      clearReels();
      pendingPull = false;
    }
    const mine = round.drops[you];
    if (mine && !myReel) {
      pendingPull = false;
      const rare = isRare(mine) && v.playerCount >= PRIZE_MIN_PLAYERS;
      spinOnStage(
        mine,
        toPerf(mine.at),
        v.spinMs,
        () => (rare ? h("div", { class: "kisten-saved" }, "🏆 Gewinnst du das Duell, kommt das in dein Inventar!") : null),
        () => null,
        () => view && renderDuelBelow(view),
      );
    } else if (!mine) {
      replace(stageBody, idleCase(round.case, null, pendingPull));
    }
    for (const [pid, d] of Object.entries(round.drops)) {
      if (pid === you || oppReels.has(pid)) continue;
      oppReels.set(pid, new Reel({ drop: d, startPerf: toPerf(d.at), duration: v.spinMs, small: true, onDone: () => view && renderDuelBelow(view) }));
    }
    if (!mine) {
      const can = !pendingPull && serverNow() >= round.openAt;
      replace(
        controls,
        h(
          "button",
          {
            class: "kisten-go kisten-go-pulse",
            type: "button",
            disabled: !can,
            onclick: () => {
              if (pendingPull) return;
              sfx.unlock();
              pendingPull = true;
              api.sendMove({ type: "pull" });
              replace(stageBody, idleCase(round.case, null, true));
              renderDuel(view!);
              setTimeout(() => {
                if (pendingPull && view && !view.rounds[view.rounds.length - 1]?.drops[you]) {
                  pendingPull = false;
                  renderDuel(view);
                }
              }, 3000);
            },
          },
          pendingPull ? "Öffnet …" : `🔓 Kiste öffnen`,
        ),
      );
    } else {
      replace(controls);
    }
    updateDuelStatus(v);
    renderDuelBelow(v);
  }

  function updateDuelStatus(v: View): void {
    const round = v.rounds[v.rounds.length - 1];
    if (!round) return;
    const mine = round.drops[you];
    const missing = duelIds(v).filter((id) => !round.drops[id]);
    let text = "";
    if (!mine) {
      const left = v.autoAt !== null ? v.autoAt - serverNow() : Infinity;
      text = left < 20_000 ? `⏱️ Öffnet automatisch in ${Math.max(0, Math.ceil(left / 1000))} s` : "Tippe auf „Kiste öffnen“!";
    } else if (myReel?.finished) {
      const others = missing.filter((id) => id !== you);
      text = others.length ? `Warte auf ${others.map(nameOf).join(", ")} …` : v.rounds.length < v.totalRounds ? "Nächste Runde gleich …" : "Gleich kommt die Auswertung …";
    }
    stageStatus.textContent = text;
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
        h("div", { class: "card kisten-prize small" }, "🏆 Wer am Ende den höchsten Gesamtwert hat, bekommt alle Legendär- und ★ Mythisch-Items dieser Partie ins Inventar."),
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
                !d ? h("span", { class: "muted small" }, "⏳ öffnet noch") : done ? h("span", { class: "kisten-chip", style: rc(skinById(d.skin)!.rarity) }, `+${money(d.value)}`) : h("span", { class: "muted small" }, "🎰 dreht …"),
                h("span", { class: "kisten-num" }, coin(totals[pid] ?? 0)),
              ),
              reel && reel.el,
            );
          }),
        ),
      ),
      myPast.length > 0 &&
        h("div", { class: "card stack" }, h("div", { class: "label" }, "Deine Runden"), h("div", { class: "kisten-loot" }, myPast.map((d) => lootTile(d, () => showDrop(d))))),
    );
  }

  // ---------------------------------------------------------------- Frei

  function openFree(): void {
    const v = view;
    if (!v || busy || spinning()) return;
    sfx.unlock();
    setBusy(true);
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
      replace(controls, h("div", { class: "kisten-status" }, "Du schaust zu 👀"));
      return;
    }
    const c = caseById(selectedCase)!;
    const ended = v.endAt !== null;
    const can = !ended && !busy && !spinning() && me.balance >= c.price;
    const label = ended ? "Runde beendet" : busy ? "Öffnet …" : spinning() ? "Walze läuft …" : me.balance >= c.price ? `🔓 Öffnen · ${money(c.price)}` : "Nicht genug Spielgeld";
    replace(controls, ...caseControls(me.balance, can, label, openFree, () => { if (!myReel) replace(stageBody, idleCase(selectedCase, coin(caseById(selectedCase)!.price))); renderFreeControls(v); }));
  }

  function renderFree(v: View): void {
    title.textContent = "🛒 Frei öffnen";
    const me = v.wallets[you];
    const hidden = hiddenValues(v);
    replace(stageHead, h("span", { class: "kisten-pill" }, me ? coin(me.balance) : "👀"), h("span", { class: "kisten-sub" }, me ? `Beute ${coin(me.total - (hidden[you] ?? 0))}` : "Zuschauer"));
    stageStatus.textContent = "";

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
    } else if (!myReel) {
      replace(stageBody, idleCase(selectedCase, coin(caseById(selectedCase)!.price)));
    }
    renderFreeControls(v);

    const ranking = Object.entries(v.wallets).sort((a, b) => b[1].total - (hidden[b[0]] ?? 0) - (a[1].total - (hidden[a[0]] ?? 0)));
    const myLoot = [...v.myDrops].filter((d) => !spinning() || d.id !== myReel?.drop.id).sort((a, b) => b.value - a.value);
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
      myLoot.length > 0 &&
        h("div", { class: "card stack" }, h("div", { class: "label" }, `Deine Beute (${myLoot.length})`), h("div", { class: "kisten-loot" }, myLoot.slice(0, 30).map((d) => lootTile(d, () => showDrop(d))))),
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
    replace(controls);
    stageStatus.textContent = "";
    title.textContent = "🏁 Endstand";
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
      mine = dailyDrops;
    }
    mine = [...mine].sort((a, b) => b.value - a.value);
    const prizes = v.prizes[you] ?? [];
    const best = prizes[0] ?? mine[0];
    replace(stageHead, h("span", null, prizes.length ? "🏆 Dein Gewinn" : "Dein bester Drop"), h("span", { class: "kisten-sub" }, mode === "taeglich" ? "" : coin(totals[you] ?? 0)));
    replace(stageBody, best ? h("div", { class: "kisten-reveal", style: rc(skinById(best.skin)!.rarity) }, bigArt(best), ...dropInfo(best)) : h("div", { class: "kisten-msg" }, "Nichts gezogen."));
    const loggedIn = !!getSession().user;
    replace(
      below,
      prizes.length > 0 &&
        h(
          "div",
          { class: "card stack kisten-prize" },
          h("div", { class: "label" }, `🏆 Gewonnen fürs Inventar (${prizes.length})`),
          h("div", { class: "kisten-loot" }, prizes.map((d) => lootTile(d, () => showDrop(d)))),
          h("p", { class: "small" }, loggedIn ? "Liegt jetzt in deinem 🎒 Inventar." : "Ohne Konto kann der Gewinn leider nicht gespeichert werden."),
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
      mine.length > 0 &&
        h("div", { class: "card stack" }, h("div", { class: "label" }, `Deine Drops (${mine.length})`), h("div", { class: "kisten-loot" }, mine.slice(0, 40).map((d) => lootTile(d, () => showDrop(d))))),
      h("div", { class: "card stack" }, h("div", { class: "label" }, "🎒 Dein Inventar"), invSummary),
    );
    if (prizes.length) reloadInventory();
    refreshInvSummary();
  }

  // ---------------------------------------------------------------- Takt

  function tick(): void {
    const v = view;
    if (!v) return;
    if (v.phase === "duell") {
      updateDuelStatus(v);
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
        if (!busy) renderDaily(v);
      }
    }
  }
  ticker = window.setInterval(tick, 250);

  // Inventar-Zahl einmal laden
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
      clearInterval(ticker);
      clearTimeout(busyTimer);
      clearReels();
      root.removeEventListener("pointerdown", unlock);
      sfx.close();
      document.querySelectorAll(".kisten-banner").forEach((e) => e.remove());
    },
  };
});

export type { FeedEntry };
