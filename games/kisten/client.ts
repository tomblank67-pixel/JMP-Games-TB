/**
 * „Kistenrausch“ – Browser-UI.
 *
 * Bühne (dunkel) mit Walze + Enthüllung, darunter je nach Phase:
 *   prep  – Einstellungen (Host), Kisten-Galerie mit Inhalt & Chancen
 *   duell – Rundenanzeige, Countdown, Mini-Walzen der Mitspieler, Zwischenstand
 *   frei  – Kistenwahl + Öffnen, eigene Beute, Rangliste, Live-Feed (+ Banner bei seltenen Drops)
 * Die Vitrine (seltene Drops im Konto) ist jederzeit über 🏆 erreichbar.
 */
import { defineClient } from "../client-types";
import { confetti, h, injectStyle, modal, replace } from "../../client/dom";
import { request, post } from "../../client/api";
import { getSession } from "../../client/session";
import type { PublicPlayer } from "../../shared/protocol";
import type { FeedEntry, Move, Settings, View } from "./server";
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
const GAME_ID = "kisten";

const CSS = `
.kisten { display: flex; flex-direction: column; gap: var(--space-3); }
.kisten-bar { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.kisten-bar .kisten-title { font-weight: 800; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kisten-iconbtn { min-width: 44px; min-height: 44px; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface); font-size: 1.15rem; touch-action: manipulation; cursor: pointer; }
.kisten-iconbtn[aria-pressed="false"] { opacity: .5; }
.kisten-coins { font-weight: 800; padding: 6px 12px; border-radius: 999px; background: var(--surface);
  border: 1px solid var(--border); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* ---------- Bühne ---------- */
.kisten-stage { position: relative; border-radius: var(--radius-lg); overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--fun-6) 22%, black), color-mix(in srgb, var(--fun-5) 8%, black) 70%);
  color: color-mix(in srgb, white 92%, var(--fun-5)); padding: var(--space-3); box-shadow: var(--shadow);
  min-height: 200px; display: flex; flex-direction: column; gap: var(--space-2); }
.kisten-stage-head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-weight: 700; }
.kisten-stage-head .kisten-sub { opacity: .7; font-weight: 500; font-size: .9rem; }
.kisten-idle { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-2);
  min-height: 150px; text-align: center; opacity: .9; }
.kisten-idle img { width: 140px; filter: drop-shadow(0 8px 18px color-mix(in srgb, var(--fun-6) 50%, transparent)); }
.kisten-idle.kisten-bob img { animation: kisten-bob 2.4s ease-in-out infinite; }
@keyframes kisten-bob { 50% { transform: translateY(-6px) rotate(-1.5deg); } }
.kisten-count { font-size: 3.4rem; font-weight: 900; line-height: 1; animation: kisten-pop .9s ease-out infinite; }
@keyframes kisten-pop { 0% { transform: scale(1.35); opacity: 0; } 30% { transform: scale(1); opacity: 1; } 100% { transform: scale(.9); opacity: .6; } }

/* ---------- Walze ---------- */
.kisten-reel { position: relative; overflow: hidden; height: 112px; border-radius: var(--radius);
  background: color-mix(in srgb, black 55%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent, black 14%, black 86%, transparent);
  mask-image: linear-gradient(90deg, transparent, black 14%, black 86%, transparent); }
.kisten-reel-sm { height: 52px; border-radius: 10px; }
.kisten-strip { position: absolute; left: 0; top: 0; bottom: 0; display: flex; gap: 6px; padding: 8px 0; will-change: transform; }
.kisten-reel-sm .kisten-strip { gap: 3px; padding: 4px 0; }
.kisten-card { position: relative; flex: 0 0 112px; border-radius: 10px; overflow: hidden; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--rc) 50%, black), color-mix(in srgb, var(--rc) 14%, black) 75%);
  box-shadow: inset 0 -4px 0 var(--rc), inset 0 0 0 1px color-mix(in srgb, var(--rc) 40%, transparent); }
.kisten-card img { width: 96%; height: auto; pointer-events: none; user-select: none; -webkit-user-drag: none; }
.kisten-card-sm { flex-basis: 64px; border-radius: 6px; box-shadow: inset 0 -3px 0 var(--rc); }
.kisten-mystery { background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--fun-3) 80%, white), color-mix(in srgb, var(--fun-3) 45%, black) 80%); }
.kisten-star { font-size: 2.6rem; font-weight: 900; color: color-mix(in srgb, var(--fun-3) 40%, black);
  text-shadow: 0 1px 0 color-mix(in srgb, white 60%, transparent); }
.kisten-card-sm .kisten-star { font-size: 1.4rem; }
.kisten-marker { position: absolute; left: 50%; top: 0; bottom: 0; width: 3px; transform: translateX(-50%);
  background: var(--fun-3); box-shadow: 0 0 10px var(--fun-3); }
.kisten-marker::before, .kisten-marker::after { content: ""; position: absolute; left: 50%; transform: translateX(-50%);
  border: 8px solid transparent; }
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

/* ---------- Enthüllung ---------- */
.kisten-reveal { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center;
  gap: 4px; padding: var(--space-2) 0 var(--space-1); animation: kisten-in .45s cubic-bezier(.2, 1.4, .4, 1) both; }
@keyframes kisten-in { from { opacity: 0; transform: translateY(14px) scale(.9); } to { opacity: 1; transform: none; } }
.kisten-art { position: relative; width: min(100%, 340px); aspect-ratio: 2 / 1; display: grid; place-items: center; }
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
.kisten-rarity { font-size: .78rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: var(--rc);
  text-shadow: 0 0 10px color-mix(in srgb, var(--rc) 60%, transparent); }
.kisten-name { font-size: 1.15rem; font-weight: 800; line-height: 1.2; }
.kisten-meta { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; font-size: .82rem; }
.kisten-meta span { padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, white 12%, transparent); }
.kisten-meta .kisten-shim { background: linear-gradient(90deg, var(--fun-1), var(--fun-3), var(--fun-4), var(--fun-5), var(--fun-6));
  color: black; font-weight: 800; }
.kisten-value { font-size: 1.5rem; font-weight: 900; font-variant-numeric: tabular-nums; }
.kisten-saved { font-size: .85rem; font-weight: 700; color: var(--fun-3); }
.kisten-wear { width: min(100%, 220px); height: 6px; border-radius: 3px; position: relative; margin: 2px 0 6px;
  background: linear-gradient(90deg, var(--fun-4) 0 7%, color-mix(in srgb, var(--fun-4) 60%, var(--fun-3)) 7% 15%, var(--fun-3) 15% 38%, var(--fun-2) 38% 45%, var(--fun-1) 45%); }
.kisten-wear i { position: absolute; top: -4px; width: 3px; height: 14px; border-radius: 2px; background: white;
  box-shadow: 0 0 4px black; transform: translateX(-50%); }
.kisten-actions { display: flex; gap: var(--space-2); width: 100%; margin-top: var(--space-2); }
.kisten-actions .btn { flex: 1; }
.kisten-skip { position: absolute; right: 8px; bottom: 8px; z-index: 2; font-size: .8rem; padding: 4px 10px; min-height: 32px;
  border-radius: 999px; border: 0; background: color-mix(in srgb, white 16%, transparent); color: inherit; }

/* ---------- Kisten-Wahl ---------- */
.kisten-cases { display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: var(--space-2); }
.kisten-case { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px 8px;
  border-radius: var(--radius); background: var(--surface-2); border: 2px solid transparent; cursor: pointer;
  touch-action: manipulation; color: var(--text); font: inherit; min-height: var(--tap); }
.kisten-case img { width: 100%; max-width: 92px; }
.kisten-case b { font-size: .8rem; line-height: 1.15; text-align: center; }
.kisten-case small { font-weight: 800; font-variant-numeric: tabular-nums; }
.kisten-case[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
.kisten-case[disabled] { opacity: .45; }
.kisten-case .kisten-info { position: absolute; right: 2px; top: 2px; width: 30px; height: 30px; border-radius: 50%;
  border: 0; background: var(--surface); font-size: .85rem; cursor: pointer; }
.kisten-open { font-size: 1.15rem; }

/* ---------- Listen ---------- */
.kisten-row { display: flex; align-items: center; gap: var(--space-2); }
.kisten-row .kisten-pname { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-row .kisten-num { font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kisten-opp { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; border-top: 1px solid var(--border); }
.kisten-opp:first-child { border-top: 0; }
.kisten-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px; font-size: .78rem;
  font-weight: 800; background: color-mix(in srgb, var(--rc) 22%, var(--surface)); border: 1px solid var(--rc); white-space: nowrap; }
.kisten-loot { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
.kisten-loot button { all: unset; cursor: pointer; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: color-mix(in srgb, var(--rc) 10%, var(--surface-2)); box-shadow: inset 0 -3px 0 var(--rc); }
.kisten-loot .kisten-card { flex: none; aspect-ratio: 2 / 1.15; border-radius: 0; box-shadow: none; }
.kisten-loot span { font-size: .7rem; padding: 2px 6px 6px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-loot span b { font-variant-numeric: tabular-nums; }
.kisten-feed { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow: auto; }
.kisten-feed .kisten-row { font-size: .88rem; }
.kisten-feed img { width: 56px; flex: none; }
.kisten-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.kisten-seg .chip { min-height: 40px; cursor: pointer; border: 2px solid transparent; font: inherit; }
.kisten-seg .chip[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); font-weight: 800; }
.kisten-seg .chip[disabled] { cursor: default; }
.kisten-banner { position: fixed; left: 50%; top: calc(env(safe-area-inset-top) + 64px); z-index: 60; width: min(92vw, 420px);
  transform: translateX(-50%); display: flex; align-items: center; gap: var(--space-2); padding: 8px 12px; border-radius: var(--radius);
  background: color-mix(in srgb, var(--rc) 25%, black); color: white; box-shadow: 0 0 0 2px var(--rc), 0 10px 30px color-mix(in srgb, black 50%, transparent);
  animation: kisten-banner 4.2s ease-in-out both; pointer-events: none; }
.kisten-banner img { width: 72px; flex: none; }
@keyframes kisten-banner { 0% { opacity: 0; transform: translate(-50%, -20px); } 8%, 85% { opacity: 1; transform: translate(-50%, 0); } 100% { opacity: 0; transform: translate(-50%, -10px); } }
.kisten-odds { display: flex; flex-direction: column; gap: var(--space-2); }
.kisten-modal { max-height: calc(100dvh - 2 * var(--space-4) - env(safe-area-inset-top)); overflow: auto; overscroll-behavior: contain; }
.kisten-odds h4 { margin: 0; display: flex; justify-content: space-between; color: var(--rc); }
.kisten-detail { background: color-mix(in srgb, var(--fun-5) 8%, black); color: white; border-radius: var(--radius); padding: var(--space-3); }

@media (prefers-reduced-motion: reduce) {
  .kisten-rays, .kisten-holo::before, .kisten-idle.kisten-bob img, .kisten-win::after, .kisten-count { animation: none; }
  .kisten-win, .kisten-reveal, .kisten-flash { animation-duration: .01s; }
}
`;

// ------------------------------------------------------------------ Helfer

const rc = (rarity: number) => `--rc:${RARITIES[rarity].css}`;
const coin = (cents: number) => `${money(cents)} 🪙`;

function bigArt(d: SavedDrop, opts: { flash?: boolean } = {}): HTMLElement {
  const skin = skinById(d.skin)!;
  const url = itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer });
  const art = h("div", { class: "kisten-art", style: rc(skin.rarity) });
  if (skin.rarity >= 2) art.append(h("div", { class: "kisten-rays" }));
  art.append(h("div", { class: "kisten-halo" }), h("img", { src: url, alt: fullName(skin) }));
  if (d.shimmer) {
    art.append(h("div", { class: "kisten-holo", style: `-webkit-mask-image:url(${url});mask-image:url(${url})` }));
  }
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

function seg<T>(
  options: { value: T; label: string }[],
  current: T,
  enabled: boolean,
  onPick: (v: T) => void,
): HTMLElement {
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
    const head = h("h4", { style: rc(r) }, h("span", null, RARITIES[r].name), h("span", null, `${pct} %`));
    if (r === 4) {
      const knifeSkins = tiers[4].filter((s, i, a) => a.findIndex((x) => x.name === s.name) === i);
      body.append(
        head,
        h(
          "div",
          { class: "kisten-loot" },
          tiers[4].map((s) => h("div", { style: `${rc(4)};display:flex;flex-direction:column` }, cardEl(s, false, false))),
        ),
        h(
          "div",
          { class: "muted small" },
          `${Object.values(MODELS).filter((m) => m.kind === "messer" || m.kind === "handschuhe").length} Modelle × ${knifeSkins.length} Oberflächen: ${knifeSkins.map((s) => s.name).join(", ")}`,
        ),
      );
    } else {
      body.append(
        head,
        h(
          "div",
          { class: "kisten-loot" },
          tiers[r].map((s) =>
            h(
              "div",
              { style: `${rc(r)};display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--surface-2)` },
              cardEl(s, false),
              h("span", { class: "small", style: "padding:2px 6px 6px;font-size:.7rem" }, `${MODELS[s.model].name} | ${s.name}`),
            ),
          ),
        ),
      );
    }
  }
  body.append(
    h(
      "p",
      { class: "muted small" },
      `Zustand: ${CONDITIONS.map((x) => x.name).join(" · ")}. 10 % Chance auf ✦ Schimmer (Wert ×1,8).`,
    ),
  );
  let close = () => {};
  const content = h(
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
  );
  close = modal(content);
}

// ------------------------------------------------------------------ Vitrine

interface VitrineItem {
  id: number;
  data: SavedDrop;
  createdAt: number;
}

async function showVitrine(sfx: Sfx): Promise<void> {
  let close = () => {};
  const box = h("div", { class: "card stack kisten-modal" }, h("h3", { class: "h2" }, "🏆 Deine Vitrine"));
  close = modal(box);
  const user = getSession().user;
  if (!user) {
    box.append(
      h(
        "p",
        null,
        "Hier landen deine Legendär- und ★ Mythisch-Drops – dauerhaft. Dafür brauchst du ein Konto.",
      ),
      h("a", { class: "btn btn-primary", href: "/konto", target: "_blank", rel: "noopener" }, "Konto anlegen / anmelden"),
      h("p", { class: "muted small" }, "Tipp: Nach dem Anmelden den Raum neu laden, dann zählen deine Drops."),
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    );
    return;
  }
  const list = h("div", { class: "muted" }, "Lädt …");
  box.append(list, h("button", { class: "btn", onclick: () => close() }, "Schließen"));
  let items: VitrineItem[] = [];
  try {
    const res = await request<{ items: { id: number; data: unknown; createdAt: number }[] }>(
      `/api/me/items?game=${GAME_ID}`,
    );
    items = res.items.filter((i): i is VitrineItem => isSavedDrop(i.data));
  } catch (e) {
    replace(list, (e as Error).message);
    return;
  }
  const render = () => {
    if (!items.length) {
      replace(list, "Noch leer. Ab Legendär (rot) landet ein Drop automatisch hier – viel Glück! 🍀");
      return;
    }
    items.sort((a, b) => b.data.value - a.data.value);
    const total = items.reduce((s, i) => s + i.data.value, 0);
    list.className = "stack";
    replace(
      list,
      h("div", { class: "kisten-row" }, h("span", { class: "kisten-pname" }, `${items.length} Stück`), h("span", { class: "kisten-num" }, `Wert ${coin(total)}`)),
      h(
        "div",
        { class: "kisten-loot" },
        items.map((it) => {
          const skin = skinById(it.data.skin)!;
          return h(
            "button",
            { style: rc(skin.rarity), onclick: () => detail(it) },
            lootCard(it.data),
            h("span", null, `${it.data.shimmer ? "✦ " : ""}${MODELS[skin.model].name}`, h("br"), h("b", null, coin(it.data.value))),
          );
        }),
      ),
    );
  };
  const detail = (it: VitrineItem) => {
    let closeD = () => {};
    const skin = skinById(it.data.skin)!;
    const el = h(
      "div",
      { class: "card stack kisten-modal" },
      h(
        "div",
        { class: "kisten-detail" },
        h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(it.data), ...dropInfo(it.data)),
        h("div", { class: "small center", style: "opacity:.7" }, `Gezogen am ${new Date(it.createdAt).toLocaleDateString("de-DE")} aus der ${caseById(it.data.case)?.name ?? "Kiste"}`),
      ),
      h(
        "button",
        {
          class: "btn btn-ghost",
          onclick: async () => {
            if (!confirm("Wirklich aus der Vitrine entfernen?")) return;
            try {
              await post("/api/me/items/delete", { id: it.id });
              items = items.filter((x) => x.id !== it.id);
              render();
              closeD();
            } catch (e) {
              alert((e as Error).message);
            }
          },
        },
        "🗑️ Entfernen",
      ),
      h("button", { class: "btn", onclick: () => closeD() }, "Zurück"),
    );
    closeD = modal(el);
    sfx.reveal(Math.min(2, skin.rarity));
  };
  render();
}

function lootCard(d: SavedDrop): HTMLElement {
  const skin = skinById(d.skin)!;
  return h(
    "div",
    { class: "kisten-card", style: rc(skin.rarity) },
    h("img", { src: itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer }), alt: "", decoding: "async" }),
  );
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
  let finished = false;
  /** Serverzeit = Date.now() + offset */
  let offset = 0;
  const serverNow = () => Date.now() + offset;
  const toPerf = (serverTs: number) => performance.now() + (serverTs - serverNow());
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";

  // --- feste Bereiche
  const soundBtn = h("button", { class: "kisten-iconbtn", "aria-pressed": String(sfx.enabled), title: "Ton", onclick: () => {
    soundBtn.setAttribute("aria-pressed", String(sfx.toggleSound()));
    soundBtn.textContent = sfx.enabled ? "🔊" : "🔇";
  } }, sfx.enabled ? "🔊" : "🔇");
  const buzzBtn = h("button", { class: "kisten-iconbtn", "aria-pressed": String(sfx.buzz), title: "Vibration", onclick: () => {
    buzzBtn.setAttribute("aria-pressed", String(sfx.toggleBuzz()));
  } }, "📳");
  const vitrineBtn = h("button", { class: "kisten-iconbtn", title: "Vitrine", onclick: () => void showVitrine(sfx) }, "🏆");
  const title = h("div", { class: "kisten-title" });
  const coinsEl = h("div", { class: "kisten-coins", hidden: true });
  const bar = h("div", { class: "kisten-bar" }, title, coinsEl, vitrineBtn, soundBtn, buzzBtn);

  const stageHead = h("div", { class: "kisten-stage-head" });
  const stageBody = h("div", { class: "stack" });
  const stage = h("div", { class: "kisten-stage" }, stageHead, stageBody);
  const below = h("div", { class: "stack-lg" });
  replace(root, h("div", { class: "kisten" }, bar, stage, below));

  // --- Walzen-Zustand
  let myReel: Reel | null = null;
  let revealEl: HTMLElement | null = null;
  const oppReels = new Map<string, Reel>();
  let shownRound = -1;
  let selectedCase: CaseId = "werkstatt";
  let pendingOpen = false;
  let pendingTimer = 0;
  let lastAnimatedId = 0;
  const announced = new Set<number>();
  let ticker = 0;
  let lastTickerKey = "";

  function clearReels(): void {
    myReel?.destroy();
    myReel = null;
    for (const r of oppReels.values()) r.destroy();
    oppReels.clear();
    revealEl = null;
  }

  // ---------------------------------------------------------------- Enthüllen

  function revealPanel(d: Drop, late: boolean, actions: HTMLElement | null): HTMLElement {
    const skin = skinById(d.skin)!;
    const loggedIn = !!getSession().user;
    const saved =
      skin.rarity >= SAVE_MIN_RARITY
        ? h("div", { class: "kisten-saved" }, loggedIn ? "🏆 In deiner Vitrine gespeichert!" : "🏆 Mit Konto käme das in deine Vitrine")
        : null;
    const el = h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(d, { flash: !late }), ...dropInfo(d), saved, actions);
    if (!late) {
      sfx.land();
      setTimeout(() => sfx.reveal(skin.rarity), skin.rarity === 4 ? 120 : 60);
      if (skin.rarity >= 3) setTimeout(() => confetti(skin.rarity === 4 ? 160 : 90), skin.rarity === 4 ? 700 : 250);
    }
    return el;
  }

  // ---------------------------------------------------------------- Phasen

  function renderPrep(v: View): void {
    title.textContent = "🎁 Kistenrausch";
    coinsEl.hidden = true;
    replace(stageHead, h("span", null, "Vorbereitung"), h("span", { class: "kisten-sub" }, v.isHost ? "Du bist Host" : "Host stellt ein"));
    const s = v.settings;
    const set = (patch: Partial<Settings>) => api.sendMove({ type: "settings", settings: patch });
    replace(
      stageBody,
      h(
        "div",
        { class: "kisten-idle kisten-bob" },
        h("img", { src: caseUrl(s.mode === "duell" && s.duelCase !== "mix" ? s.duelCase : "galaxie"), alt: "" }),
        h("div", null, s.mode === "duell" ? `⚔️ Duell · ${s.rounds} Runden` : `🛒 Frei · ${coin(s.budget)} pro Kopf`),
      ),
    );
    const caseOptions = [{ value: "mix" as const, label: "🎲 Gemischt" }, ...CASES.map((c) => ({ value: c.id, label: `${c.emblem} ${c.name.replace("-Kiste", "")}` }))];
    replace(
      below,
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Modus"),
        seg(
          [
            { value: "duell" as const, label: "⚔️ Duell" },
            { value: "frei" as const, label: "🛒 Frei öffnen" },
          ],
          s.mode,
          v.isHost,
          (mode) => set({ mode }),
        ),
        h(
          "p",
          { class: "muted small" },
          s.mode === "duell"
            ? "Alle öffnen gleichzeitig dieselbe Kiste. Nach allen Runden gewinnt der höchste Gesamtwert."
            : "Gleiches Budget für alle. Jeder öffnet, was und wann er will – höchster Beutewert gewinnt.",
        ),
        s.mode === "duell" && [
          h("div", { class: "label" }, "Runden"),
          seg(ROUND_OPTIONS.map((n) => ({ value: n, label: String(n) })), s.rounds, v.isHost, (rounds) => set({ rounds })),
          h("div", { class: "label" }, "Kiste"),
          seg(caseOptions, s.duelCase, v.isHost, (duelCase) => set({ duelCase })),
        ],
        s.mode === "frei" && [
          h("div", { class: "label" }, "Startguthaben"),
          seg(BUDGET_OPTIONS.map((b) => ({ value: b, label: coin(b) })), s.budget, v.isHost, (budget) => set({ budget })),
        ],
        h("div", { class: "label" }, "Walze"),
        seg(
          [
            { value: false, label: "🎰 Normal" },
            { value: true, label: "⚡ Schnell" },
          ],
          s.fast,
          v.isHost,
          (fast) => set({ fast }),
        ),
        v.isHost
          ? h("button", { class: "btn btn-primary btn-lg", onclick: () => { sfx.unlock(); api.sendMove({ type: "start" }); } }, "Los geht's! 🎁")
          : h("p", { class: "muted center" }, "Warte, bis der Host startet …"),
      ),
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Kisten – antippen für Inhalt & Chancen"),
        h(
          "div",
          { class: "kisten-cases" },
          CASES.map((c) =>
            h("button", { class: "kisten-case", type: "button", onclick: () => showContents(c.id) },
              h("img", { src: caseUrl(c.id), alt: "" }), h("b", null, c.name), h("small", null, coin(c.price))),
          ),
        ),
      ),
    );
  }

  // ---- Duell

  function renderDuel(v: View): void {
    coinsEl.hidden = true;
    const idx = v.rounds.length - 1;
    const round = v.rounds[idx];
    if (!round) return;
    const c = caseById(round.case)!;
    title.textContent = `⚔️ Runde ${idx + 1}/${v.totalRounds}`;

    if (idx !== shownRound) {
      shownRound = idx;
      clearReels();
      const mine = round.drops[you];
      const startPerf = toPerf(round.startAt);
      if (mine) {
        const reelWrap = h("div", { class: "stack" });
        myReel = new Reel({
          drop: mine,
          startPerf,
          duration: v.spinMs,
          sfx,
          onDone: (late) => {
            revealEl = revealPanel(mine, late, null);
            reelWrap.append(revealEl);
            renderDuelBelow();
          },
        });
        reelWrap.prepend(myReel.el);
        replace(stageBody, h("div", { class: "kisten-count-wrap center" }), reelWrap);
      } else {
        replace(stageBody, h("p", { class: "center" }, "Du schaust zu 👀"));
      }
      for (const [pid, d] of Object.entries(round.drops)) {
        if (pid === you) continue;
        oppReels.set(pid, new Reel({ drop: d, startPerf, duration: v.spinMs, small: true, onDone: () => renderDuelBelow() }));
      }
      if (performance.now() < startPerf) sfx.open();
    }
    replace(stageHead, h("span", null, `${c.emblem} ${c.name}`), h("span", { class: "kisten-sub" }, coin(c.price)));
    renderDuelBelow();
  }

  /** Zwischenstand: nur Runden, deren Walzen schon stehen */
  function duelTotalsShown(v: View): Record<string, number> {
    const out: Record<string, number> = {};
    const now = serverNow();
    v.rounds.forEach((r) => {
      if (now < r.startAt + v.spinMs) return;
      for (const [pid, d] of Object.entries(r.drops)) out[pid] = (out[pid] ?? 0) + d.value;
    });
    return out;
  }

  function renderDuelBelow(): void {
    const v = view;
    if (!v || v.phase !== "duell") return;
    const totals = duelTotalsShown(v);
    const round = v.rounds[v.rounds.length - 1];
    const ids = Object.keys(round.drops);
    const sorted = [...ids].sort((a, b) => (totals[b] ?? 0) - (totals[a] ?? 0));
    const lead = sorted.length > 1 && (totals[sorted[0]] ?? 0) > 0 ? sorted[0] : null;
    replace(
      below,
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
            const landed = pid === you ? myReel?.finished : reel?.finished;
            const skin = skinById(d.skin)!;
            return h(
              "div",
              { class: "kisten-opp" },
              h(
                "div",
                { class: "kisten-row" },
                h("span", { class: "kisten-pname" }, `${pid === lead ? "👑 " : ""}${nameOf(pid)}${pid === you ? " (du)" : ""}`),
                landed && h("span", { class: "kisten-chip", style: rc(skin.rarity) }, `+${money(d.value)}`),
                h("span", { class: "kisten-num" }, coin(totals[pid] ?? 0)),
              ),
              reel && reel.el,
            );
          }),
        ),
      ),
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Bisherige Runden"),
        h(
          "div",
          { class: "kisten-loot" },
          v.rounds
            .filter((r) => serverNow() >= r.startAt + v.spinMs && r.drops[you])
            .map((r) => {
              const d = r.drops[you];
              const skin = skinById(d.skin)!;
              return h("button", { style: rc(skin.rarity), onclick: () => showDrop(d) }, lootCard(d),
                h("span", null, MODELS[skin.model].name, h("br"), h("b", null, coin(d.value))));
            }),
        ),
      ),
    );
  }

  function showDrop(d: SavedDrop): void {
    const skin = skinById(d.skin)!;
    let close = () => {};
    close = modal(
      h(
        "div",
        { class: "card stack kisten-modal" },
        h("div", { class: "kisten-detail" }, h("div", { class: "kisten-reveal", style: rc(skin.rarity) }, bigArt(d), ...dropInfo(d))),
        h("button", { class: "btn", onclick: () => close() }, "Schließen"),
      ),
    );
  }

  // ---- Frei

  function openCase(id: CaseId): void {
    const v = view;
    if (!v || pendingOpen || finished) return;
    if (myReel && !myReel.finished) return;
    sfx.unlock();
    pendingOpen = true;
    api.sendMove({ type: "open", case: id });
    clearTimeout(pendingTimer);
    pendingTimer = window.setTimeout(() => {
      pendingOpen = false;
      if (view) renderFree(view);
    }, 2500);
    if (view) renderFreeBelow(view);
  }

  function freeIdle(v: View): void {
    const c = caseById(selectedCase)!;
    replace(
      stageBody,
      h(
        "div",
        { class: "kisten-idle kisten-bob" },
        h("img", { src: caseUrl(c.id), alt: "" }),
        h("div", null, `${c.name} · ${coin(c.price)}`),
        v.endAt !== null && h("div", { class: "kisten-sub" }, "Runde beendet"),
      ),
    );
  }

  /** Werte, deren Walze noch läuft, nicht vorab verraten (pro Spieler) */
  function hiddenValues(v: View): Record<string, number> {
    const out: Record<string, number> = {};
    const now = serverNow();
    for (const e of v.feed) {
      if (e.pid === you) continue;
      if (now < e.drop.at + v.spinMs) out[e.pid] = (out[e.pid] ?? 0) + e.drop.value;
    }
    if (myReel && !myReel.finished && v.myDrops.some((d) => d.id === myReel!.drop.id)) {
      out[you] = (out[you] ?? 0) + myReel.drop.value;
    }
    return out;
  }

  function freeHead(v: View): void {
    const me = v.wallets[you];
    const hidden = hiddenValues(v);
    coinsEl.hidden = !me;
    if (me) coinsEl.textContent = coin(me.balance);
    replace(
      stageHead,
      h("span", null, "Deine Walze"),
      h("span", { class: "kisten-sub" }, me ? `Beute ${coin(me.total - (hidden[you] ?? 0))}` : "Zuschauer"),
    );
  }

  function renderFree(v: View): void {
    title.textContent = "🛒 Frei";

    const last = v.myDrops[v.myDrops.length - 1];
    if (last && last.id > lastAnimatedId) {
      lastAnimatedId = last.id;
      pendingOpen = false;
      clearTimeout(pendingTimer);
      clearReels();
      const late = serverNow() > last.at + v.spinMs + 500;
      const wrap = h("div", { class: "stack", style: "position:relative" });
      const skipBtn = h("button", { class: "kisten-skip", type: "button", onclick: () => myReel?.skip() }, "⏩ Überspringen");
      myReel = new Reel({
        drop: last,
        startPerf: late ? performance.now() - v.spinMs : Math.min(performance.now(), toPerf(last.at)),
        duration: v.spinMs,
        sfx,
        onDone: (wasLate) => {
          skipBtn.remove();
          const c = caseById(selectedCase)!;
          const cur = view;
          const can = !!cur && cur.endAt === null && (cur.wallets[you]?.balance ?? 0) >= c.price && !finished;
          revealEl = revealPanel(
            last,
            wasLate,
            h(
              "div",
              { class: "kisten-actions" },
              h("button", { class: "btn btn-primary", disabled: !can, onclick: () => openCase(selectedCase) }, `Nochmal · ${money(c.price)}`),
            ),
          );
          wrap.append(revealEl);
          if (cur) {
            freeHead(cur);
            renderFreeBelow(cur);
          }
        },
      });
      const reelBox = h("div", { style: "position:relative" }, myReel.el, !late && skipBtn);
      myReel.el.addEventListener("click", () => myReel?.skip());
      wrap.append(reelBox);
      replace(stageBody, wrap);
      if (!late) sfx.open();
    } else if (!myReel) {
      freeIdle(v);
    }
    freeHead(v);
    renderFreeBelow(v);
  }

  function visibleFeed(v: View): FeedEntry[] {
    const now = serverNow();
    return v.feed.filter((e) => now >= e.drop.at + v.spinMs).slice().reverse();
  }

  function renderFreeBelow(v: View): void {
    const me = v.wallets[you];
    const spinning = !!myReel && !myReel.finished;
    const blocked = !me || finished || v.endAt !== null || pendingOpen || spinning;
    const c = caseById(selectedCase)!;
    const canPay = !!me && me.balance >= c.price;

    const picker = me
      ? h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, "Kiste wählen"),
          h(
            "div",
            { class: "kisten-cases" },
            CASES.map((k) =>
              h(
                "div",
                {
                  class: "kisten-case",
                  role: "button",
                  "aria-pressed": String(k.id === selectedCase),
                  disabled: me.balance < k.price,
                  onclick: () => {
                    selectedCase = k.id;
                    if (!myReel || myReel.finished) {
                      if (!myReel) freeIdle(v);
                    }
                    renderFreeBelow(v);
                  },
                },
                h("button", { class: "kisten-info", type: "button", title: "Inhalt", onclick: (e: Event) => { e.stopPropagation(); showContents(k.id); } }, "ⓘ"),
                h("img", { src: caseUrl(k.id), alt: "" }),
                h("b", null, k.name),
                h("small", null, coin(k.price)),
              ),
            ),
          ),
          h(
            "button",
            { class: "btn btn-primary btn-lg kisten-open", disabled: blocked || !canPay, onclick: () => openCase(selectedCase) },
            v.endAt !== null
              ? "Runde beendet"
              : pendingOpen
                ? "Öffnet …"
                : spinning
                  ? "Walze läuft …"
                  : canPay
                    ? `🔓 ${c.name} öffnen · ${money(c.price)}`
                    : "Nicht genug Münzen",
          ),
          v.isHost && v.endAt === null && h("button", { class: "btn btn-ghost", onclick: () => confirm("Runde für alle beenden?") && api.sendMove({ type: "end" }) }, "🏁 Runde beenden"),
        )
      : null;

    const hidden = hiddenValues(v);
    const shownTotal = (pid: string, w: { total: number }) => w.total - (hidden[pid] ?? 0);
    const ranking = Object.entries(v.wallets).sort((a, b) => shownTotal(b[0], b[1]) - shownTotal(a[0], a[1]));
    const myLoot = [...v.myDrops].sort((a, b) => b.value - a.value);
    const feed = visibleFeed(v);

    replace(
      below,
      picker,
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Rangliste"),
        ranking.map(([pid, w], i) =>
          h(
            "div",
            { class: "kisten-row" },
            h("span", { class: "kisten-pname" }, `${i === 0 && shownTotal(pid, w) > 0 ? "👑" : `${i + 1}.`} ${nameOf(pid)}${pid === you ? " (du)" : ""}`),
            h("span", { class: "kisten-chip", style: "--rc:var(--border)" }, `${w.count}×`),
            h("span", { class: "kisten-num" }, coin(shownTotal(pid, w))),
          ),
        ),
      ),
      myLoot.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, `Deine Beute (${myLoot.length})`),
          h(
            "div",
            { class: "kisten-loot" },
            myLoot
              .filter((d) => d.id !== lastAnimatedId || !spinning)
              .slice(0, 30)
              .map((d) => {
                const skin = skinById(d.skin)!;
                return h("button", { style: rc(skin.rarity), onclick: () => showDrop(d) }, lootCard(d),
                  h("span", null, `${d.shimmer ? "✦ " : ""}${MODELS[skin.model].name}`, h("br"), h("b", null, coin(d.value))));
              }),
          ),
        ),
      feed.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, "Live"),
          h(
            "div",
            { class: "kisten-feed" },
            feed.map((e) => {
              const skin = skinById(e.drop.skin)!;
              return h(
                "div",
                { class: "kisten-row", style: rc(skin.rarity) },
                h("img", { src: itemUrl(skin, { seed: e.drop.seed, wear: e.drop.wear, shimmer: e.drop.shimmer }), alt: "" }),
                h("span", { class: "kisten-pname", style: "font-weight:500" }, h("b", null, nameOf(e.pid)), " · ", `${e.drop.shimmer ? "✦ " : ""}${fullName(skin)}`),
                h("span", { class: "kisten-chip" }, money(e.drop.value)),
              );
            }),
          ),
        ),
    );
  }

  /** Banner, wenn jemand anderes etwas Seltenes zieht (sobald seine Walze steht) */
  function announce(v: View): void {
    if (v.phase !== "frei") return;
    for (const e of visibleFeed(v)) {
      if (announced.has(e.drop.id)) continue;
      announced.add(e.drop.id);
      const skin = skinById(e.drop.skin)!;
      if (e.pid === you || skin.rarity < SAVE_MIN_RARITY) continue;
      // Beim ersten Laden nicht alte Drops ankündigen
      if (serverNow() - (e.drop.at + v.spinMs) > 5000) continue;
      const el = h(
        "div",
        { class: "kisten-banner", style: rc(skin.rarity) },
        h("img", { src: itemUrl(skin, { seed: e.drop.seed, wear: e.drop.wear, shimmer: e.drop.shimmer }), alt: "" }),
        h("div", null, h("b", null, `🔥 ${nameOf(e.pid)}`), " hat ", h("b", null, fullName(skin)), " gezogen!"),
      );
      document.body.append(el);
      setTimeout(() => el.remove(), 4400);
      sfx.reveal(Math.min(2, skin.rarity));
    }
  }

  // ---------------------------------------------------------------- Ende

  function renderDone(v: View): void {
    clearReels();
    coinsEl.hidden = true;
    title.textContent = "🏁 Endstand";
    const totals: Record<string, number> = {};
    const loot: Record<string, Drop[]> = {};
    if (v.settings.mode === "duell") {
      for (const r of v.rounds) for (const [pid, d] of Object.entries(r.drops)) {
        totals[pid] = (totals[pid] ?? 0) + d.value;
        (loot[pid] ??= []).push(d);
      }
    } else {
      for (const [pid, w] of Object.entries(v.wallets)) totals[pid] = w.total;
      loot[you] = v.myDrops;
    }
    const mine = [...(loot[you] ?? [])].sort((a, b) => b.value - a.value);
    const best = mine[0];
    replace(stageHead, h("span", null, "Dein bester Drop"), h("span", { class: "kisten-sub" }, coin(totals[you] ?? 0)));
    replace(
      stageBody,
      best ? h("div", { class: "kisten-reveal", style: rc(skinById(best.skin)!.rarity) }, bigArt(best), ...dropInfo(best)) : h("p", { class: "center" }, "Nichts gezogen."),
    );
    replace(
      below,
      h(
        "div",
        { class: "card stack" },
        h("div", { class: "label" }, "Endstand"),
        Object.entries(totals)
          .sort((a, b) => b[1] - a[1])
          .map(([pid, t], i) =>
            h("div", { class: "kisten-row" },
              h("span", { class: "kisten-pname" }, `${i === 0 ? "🏆" : `${i + 1}.`} ${nameOf(pid)}${pid === you ? " (du)" : ""}`),
              h("span", { class: "kisten-num" }, coin(t))),
          ),
      ),
      mine.length > 0 &&
        h(
          "div",
          { class: "card stack" },
          h("div", { class: "label" }, `Deine Beute (${mine.length})`),
          h("div", { class: "kisten-loot" }, mine.slice(0, 40).map((d) => {
            const skin = skinById(d.skin)!;
            return h("button", { style: rc(skin.rarity), onclick: () => showDrop(d) }, lootCard(d),
              h("span", null, MODELS[skin.model].name, h("br"), h("b", null, coin(d.value))));
          })),
        ),
    );
  }

  // ---------------------------------------------------------------- Takt (Countdown, Feed)

  function tick(): void {
    const v = view;
    if (!v) return;
    if (v.phase === "duell") {
      const r = v.rounds[v.rounds.length - 1];
      const wrap = stageBody.querySelector(".kisten-count-wrap");
      if (r && wrap) {
        const left = r.startAt - serverNow();
        const n = Math.ceil(left / 1000);
        const key = left > 0 ? String(n) : "";
        if (wrap.getAttribute("data-n") !== key) {
          wrap.setAttribute("data-n", key);
          replace(wrap, left > 0 && v.rounds.length === 1 ? h("div", { class: "kisten-count" }, String(n)) : null);
          if (left > 0 && v.rounds.length === 1) sfx.tick(1);
        }
      }
    }
    if (v.phase === "frei") {
      const key = `${visibleFeed(v).length}`;
      if (key !== lastTickerKey) {
        lastTickerKey = key;
        announce(v);
        if (!pendingOpen) renderFreeBelow(v);
      }
    }
  }
  ticker = window.setInterval(tick, 200);

  return {
    update(state) {
      const v = state.view;
      const prev = view;
      view = v;
      you = state.you;
      players = state.players;
      finished = state.phase === "finished";
      offset = v.now - Date.now();

      if (prev && prev.phase !== v.phase) {
        clearReels();
        shownRound = -1;
      }
      if (!prev && v.phase === "frei") {
        // Nach Neuladen: alte Drops nicht noch einmal drehen
        const last = v.myDrops[v.myDrops.length - 1];
        if (last && serverNow() > last.at + v.spinMs + 500) lastAnimatedId = last.id;
        for (const e of v.feed) if (serverNow() - (e.drop.at + v.spinMs) > 5000) announced.add(e.drop.id);
      }

      if (v.phase === "prep") renderPrep(v);
      else if (v.phase === "duell") renderDuel(v);
      else if (v.phase === "frei") {
        renderFree(v);
        announce(v);
      } else renderDone(v);
    },
    destroy() {
      clearInterval(ticker);
      clearTimeout(pendingTimer);
      clearReels();
      root.removeEventListener("pointerdown", unlock);
      sfx.close();
      document.querySelectorAll(".kisten-banner").forEach((e) => e.remove());
    },
  };
});
