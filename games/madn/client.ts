/**
 * „Mensch ärgere dich nicht“ – Client-UI.
 *
 * Phasen (aus der View):
 *   prep → Modus, Brett, Bots/Gäste (Host), „Los geht's“
 *   play → Spielerleiste, Brett (client-render.ts), Würfel + Statuszeile
 *   done → Brett bleibt stehen, Ergebnis zeigt der Rahmen
 *
 * Der Server schickt jede Änderung als Ereignis-Liste (`fx`). Die UI spielt neue Ereignisse
 * nacheinander ab (Würfeln, Hüpfen, Rauswerfen, Mystery …) und setzt danach alles exakt auf
 * den Server-Stand. Fehlen Ereignisse (Reconnect, Tab im Hintergrund), springt sie direkt hin.
 * Regeln entscheidet allein der Server – die UI zeigt nur an, was erlaubt ist.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { armColor, armsFor } from "./board";
import { BoardView, col, reducedMotion, wait } from "./client-render";
import { Sfx } from "./client-sound";
import { ANIM, PIECES, spotOf, trackLen, type Fx, type MysteryKind } from "./rules";
import type { Move, Seat, View } from "./server";

const CSS = `
.madn { display: grid; gap: var(--space-3); user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent; }
.madn button { touch-action: manipulation; }

/* ---------- Vorbereitung */
.madn-title { display: grid; justify-items: center; gap: var(--space-1); text-align: center; }
.madn-title .madn-hero { font-size: 2.6rem; line-height: 1; filter: drop-shadow(0 4px 6px rgb(0 0 0 / .15)); }
.madn-modes { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.madn-mode { display: grid; gap: var(--space-1); justify-items: center; text-align: center; padding: var(--space-3);
  border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface-2); color: var(--text);
  font: inherit; min-height: var(--tap); cursor: pointer; transition: transform .1s; }
.madn-mode:active { transform: scale(.97); }
.madn-mode .e { font-size: 1.8rem; line-height: 1; }
.madn-mode strong { font-size: 1rem; }
.madn-mode small { color: var(--muted); font-size: .78rem; line-height: 1.25; }
.madn-mode[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.madn-mode.chaos[aria-pressed="true"] { border-color: var(--fun-6); background: color-mix(in srgb, var(--fun-6) 16%, var(--surface));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--fun-6) 25%, transparent); }
.madn-mode:disabled { cursor: default; opacity: 1; }
.madn-boards { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.madn-boards .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.madn-lineup { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.madn-lineup li { display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-2); align-items: center;
  padding: var(--space-1) var(--space-2); border-radius: var(--radius); background: var(--surface-2); min-height: var(--tap); }
.madn-lineup .name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.madn-lineup .x { width: 40px; height: 40px; border-radius: 50%; border: none; background: transparent; color: var(--muted);
  font-size: 1.1rem; cursor: pointer; }
.madn-dot { width: 22px; height: 22px; border-radius: 50% 50% 45% 45%; background: var(--c);
  box-shadow: inset -3px -4px 0 color-mix(in srgb, var(--c) 60%, black), inset 2px 2px 0 color-mix(in srgb, var(--c) 50%, white); }
.madn-add { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.madn-add .input { grid-column: 1 / -1; }

/* ---------- Spielerleiste */
.madn-bar { display: flex; gap: var(--space-2); overflow-x: auto; scrollbar-width: none; padding: 2px 2px 4px; }
.madn-bar::-webkit-scrollbar { display: none; }
.madn-chip { flex: none; display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 6px; border-radius: 999px;
  background: var(--glass); border: 2px solid transparent; box-shadow: var(--shadow); font-size: .85rem; font-weight: 700;
  max-width: 11rem; transition: transform .2s, border-color .2s; }
.madn-chip .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.madn-chip .g { font-weight: 800; color: var(--muted); font-variant-numeric: tabular-nums; }
.madn-chip.on { border-color: var(--c); transform: translateY(-2px);
  background: color-mix(in srgb, var(--c) 22%, var(--surface)); }
.madn-chip.me .n::after { content: " (du)"; color: var(--muted); font-weight: 600; }
.madn-chip .madn-dot { width: 18px; height: 18px; }

/* ---------- Brett */
.madn-stage { position: relative; width: min(100%, calc((100dvh - 15.5rem) * 1.12)); min-width: min(100%, 300px);
  margin: 0 auto; border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow);
  background: var(--hill-2); border: 3px solid var(--glass-border); touch-action: manipulation; }
.madn-svg { display: block; width: 100%; height: auto; }
.madn-tuft { fill: none; stroke: var(--hill-3); stroke-width: 1.2; stroke-linecap: round; opacity: .8; }
.madn-wave { fill: none; stroke: rgb(255 255 255 / .6); stroke-width: 1.4; stroke-linecap: round;
  animation: madn-wave 3s ease-in-out infinite; }
.madn-plank { stroke: color-mix(in srgb, var(--fun-2) 30%, var(--ground-edge)); stroke-width: 1.2; }
.madn-rail { stroke: color-mix(in srgb, var(--fun-2) 25%, var(--ground-edge)); stroke-width: 3; stroke-linecap: round; }
.madn-road { fill: none; stroke: color-mix(in srgb, var(--fun-2) 38%, var(--hill-1)); stroke-width: 24; stroke-linejoin: round; }
.madn-road-edge { fill: none; stroke: color-mix(in srgb, var(--ground-edge) 80%, var(--fun-2)); stroke-width: 26;
  stroke-linejoin: round; opacity: .55; }
.madn-lane { stroke-width: 22; stroke-linecap: round; }
.madn-ripple { fill: none; stroke: rgb(255 255 255 / .7); stroke-width: 1.2; transform-box: fill-box; transform-origin: center;
  animation: madn-ripple 2.4s ease-out infinite; }
.madn-jet { stroke: color-mix(in srgb, var(--fun-5) 45%, var(--surface)); stroke-width: 2.5; stroke-linecap: round; }
.madn-flag { transform-box: fill-box; transform-origin: left center; animation: madn-flag 1.6s ease-in-out infinite; }
.madn-castle-glow { fill: none; stroke-width: 3; opacity: 0; }
.madn-castle.active .madn-castle-glow { animation: madn-pulse 1.2s ease-in-out infinite; }
.madn-castle.off { opacity: .6; }
.madn-tree { transform-box: fill-box; transform-origin: bottom center; animation: madn-sway 5s ease-in-out infinite; }
.madn-tree:nth-child(odd) { animation-duration: 6.5s; animation-delay: -2s; }

.madn-piece { cursor: pointer; }
.madn-can .madn-bob { animation: madn-bob .7s ease-in-out infinite; }
.madn-glow { fill: color-mix(in srgb, var(--fun-3) 40%, transparent); stroke: var(--fun-3); stroke-width: 3;
  transform-box: fill-box; transform-origin: center; animation: madn-pulse 0.9s ease-in-out infinite; }
.madn-target { fill: none; stroke-width: 2.5; stroke-dasharray: 5 4; opacity: .9; }
.madn-target.cap { stroke: var(--danger) !important; stroke-width: 3.5; }
.madn-bubble { fill: color-mix(in srgb, var(--fun-5) 22%, transparent); stroke: var(--fun-5); stroke-width: 2;
  transform-box: fill-box; transform-origin: center; animation: madn-pulse 1.4s ease-in-out infinite; }
.madn-emoji { text-anchor: middle; }
.madn-float { animation: madn-float 1.6s ease-in-out infinite; }
.madn-halo { fill: color-mix(in srgb, var(--fun-3) 45%, transparent); transform-box: fill-box; transform-origin: center;
  animation: madn-pulse 1.1s ease-in-out infinite; }
.madn-q { text-anchor: middle; font-size: 17px; font-weight: 900; fill: var(--on-accent);
  stroke: color-mix(in srgb, var(--fun-2) 70%, black); stroke-width: 1; paint-order: stroke fill; }
.madn-drop { animation: madn-drop .45s cubic-bezier(.3,1.5,.6,1) both; }
.madn-burst { transform-box: fill-box; transform-origin: center bottom; animation: madn-burst .5s ease-out forwards; }
.madn-spark { text-anchor: middle; pointer-events: none; animation: madn-spark 1.05s ease-out forwards; }
.madn-label { text-anchor: middle; font-size: 15px; font-weight: 900; fill: var(--surface); stroke: var(--text); stroke-width: 3;
  paint-order: stroke fill; pointer-events: none; animation: madn-rise 1.3s ease-out forwards; }
.madn-portal { fill: none; stroke: var(--fun-6); stroke-width: 4; transform-box: fill-box; transform-origin: center;
  animation: madn-portal 1s ease-out forwards; }
.madn-shieldring { fill: none; stroke: var(--fun-5); stroke-width: 4; transform-box: fill-box; transform-origin: center;
  animation: madn-portal .7s ease-out forwards; }
.madn-shake { animation: madn-shake .3s ease-in-out 3; }

/* Popup (Mystery, Hinweise) */
.madn-pop { position: absolute; left: 50%; top: 8px; translate: -50% 0; width: min(84%, 280px); pointer-events: none;
  display: grid; grid-template-columns: auto 1fr; column-gap: var(--space-3); align-items: center; text-align: left;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-lg); background: var(--glass); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
  border: 3px solid var(--fun-6); box-shadow: var(--shadow); opacity: 0; scale: .7; transition: opacity .2s, scale .25s cubic-bezier(.3,1.6,.6,1); }
.madn-pop.show { opacity: 1; scale: 1; }
.madn-pop .e { grid-row: span 2; font-size: 2.1rem; line-height: 1; }
.madn-pop.show .e { animation: madn-wiggle .6s ease-in-out 2; }
.madn-pop strong { font-size: 1.05rem; line-height: 1.2; }
.madn-pop span:last-child { font-size: .82rem; line-height: 1.25; color: var(--muted); }
.madn-bar .madn-mode-badge { flex: none; align-self: center; }

/* ---------- Würfel + Status */
.madn-controls { display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-3); align-items: center;
  padding: var(--space-2) var(--space-3); }
.madn-die { --c: var(--accent); width: 64px; height: 64px; border-radius: 16px; border: 3px solid var(--c); padding: 9px;
  background: var(--surface); display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr);
  box-shadow: 0 5px 0 color-mix(in srgb, var(--c) 65%, black), var(--shadow); cursor: pointer; position: relative;
  transition: transform .1s; }
.madn-die i { width: 10px; height: 10px; border-radius: 50%; background: var(--text); place-self: center; opacity: 0; }
.madn-die[data-v="1"] i:nth-child(5), .madn-die[data-v="2"] i:nth-child(3), .madn-die[data-v="2"] i:nth-child(7),
.madn-die[data-v="3"] i:nth-child(3), .madn-die[data-v="3"] i:nth-child(5), .madn-die[data-v="3"] i:nth-child(7),
.madn-die[data-v="4"] i:nth-child(1), .madn-die[data-v="4"] i:nth-child(3), .madn-die[data-v="4"] i:nth-child(7),
.madn-die[data-v="4"] i:nth-child(9), .madn-die[data-v="5"] i:nth-child(1), .madn-die[data-v="5"] i:nth-child(3),
.madn-die[data-v="5"] i:nth-child(5), .madn-die[data-v="5"] i:nth-child(7), .madn-die[data-v="5"] i:nth-child(9),
.madn-die[data-v="6"] i:nth-child(1), .madn-die[data-v="6"] i:nth-child(3), .madn-die[data-v="6"] i:nth-child(4),
.madn-die[data-v="6"] i:nth-child(6), .madn-die[data-v="6"] i:nth-child(7), .madn-die[data-v="6"] i:nth-child(9) { opacity: 1; }
.madn-die[data-v="6"] i { background: var(--c); }
.madn-die[data-v="0"]::after { content: "?"; position: absolute; inset: 0; display: grid; place-items: center;
  font-size: 1.8rem; font-weight: 900; color: var(--muted); }
.madn-die:disabled { cursor: default; opacity: 1; }
.madn-die.ready { animation: madn-ready 1s ease-in-out infinite; }
.madn-die:active:not(:disabled) { transform: translateY(4px); box-shadow: 0 1px 0 color-mix(in srgb, var(--c) 65%, black); }
.madn-die.rolling { animation: madn-tumble .2s linear infinite; }
.madn-status { font-weight: 800; line-height: 1.25; }
.madn-status small { display: block; font-weight: 600; color: var(--muted); }
.madn-sound { width: var(--tap); height: var(--tap); border-radius: 50%; border: 1px solid var(--border);
  background: var(--surface-2); font-size: 1.2rem; }

@keyframes madn-wave { 0%, 100% { opacity: .2; transform: translateX(-3px); } 50% { opacity: .9; transform: translateX(3px); } }
@keyframes madn-ripple { from { transform: scale(.4); opacity: .9; } to { transform: scale(1.7); opacity: 0; } }
@keyframes madn-flag { 0%, 100% { transform: skewY(0) scaleX(1); } 50% { transform: skewY(8deg) scaleX(.85); } }
@keyframes madn-sway { 0%, 100% { transform: rotate(-1.5deg); } 50% { transform: rotate(1.5deg); } }
@keyframes madn-pulse { 0%, 100% { opacity: .35; transform: scale(.94); } 50% { opacity: 1; transform: scale(1.06); } }
@keyframes madn-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
@keyframes madn-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@keyframes madn-drop { from { transform: translateY(-90px); opacity: 0; } to { opacity: 1; } }
@keyframes madn-burst { to { transform: scale(2.2); opacity: 0; } }
@keyframes madn-spark { 0% { opacity: 0; transform: translate(0, 0) scale(.4); } 25% { opacity: 1; }
  100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.2); } }
@keyframes madn-rise { 0% { opacity: 0; transform: translateY(8px) scale(.6); } 20% { opacity: 1; transform: none; }
  80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-14px); } }
@keyframes madn-portal { from { transform: scale(.2); opacity: 1; } to { transform: scale(1.9); opacity: 0; } }
@keyframes madn-shake { 0%, 100% { transform: none; } 25% { transform: translateX(-4px) rotate(-.6deg); } 75% { transform: translateX(4px) rotate(.6deg); } }
@keyframes madn-wiggle { 0%, 100% { transform: none; } 25% { transform: rotate(-12deg) scale(1.1); } 75% { transform: rotate(12deg) scale(1.1); } }
@keyframes madn-ready { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(-4px) rotate(-6deg); } }
@keyframes madn-tumble { 0% { transform: rotate(0) scale(1); } 50% { transform: rotate(180deg) scale(.88); } 100% { transform: rotate(360deg) scale(1); } }

@media (prefers-reduced-motion: reduce) {
  .madn-wave, .madn-ripple, .madn-flag, .madn-tree, .madn-can .madn-bob, .madn-glow, .madn-bubble, .madn-float,
  .madn-halo, .madn-die.ready, .madn-die.rolling, .madn-shake, .madn-castle.active .madn-castle-glow,
  .madn-pop.show .e { animation: none; }
  .madn-castle.active .madn-castle-glow, .madn-glow { opacity: 1; }
  .madn-pop { transition: none; }
}
`;

const MYSTERY: Record<MysteryKind, { e: string; title: string }> = {
  teleport: { e: "🌀", title: "Teleport!" },
  turbo: { e: "🚀", title: "Rückenwind!" },
  banana: { e: "🍌", title: "Bananenschale!" },
  extra: { e: "🎲", title: "Extrawurf!" },
  shield: { e: "🛡️", title: "Schutzzauber!" },
  storm: { e: "🌪️", title: "Wirbelsturm!" },
};

const MODES = {
  classic: { e: "🏰", title: "Klassisch", text: "Die bekannten Regeln – rauswerfen erlaubt!" },
  chaos: { e: "❓", title: "Mystery-Chaos", text: "Leuchtende Würfel auf dem Brett lösen verrückte Ereignisse aus." },
} as const;

const BOARDS: { size: 0 | 4 | 6; label: string }[] = [
  { size: 0, label: "Auto" },
  { size: 4, label: "✚ 4er" },
  { size: 6, label: "✶ 6er" },
];

const KIND_ICON = { player: "", local: "📱", bot: "🤖" } as const;

export default defineClient<View, Move>((root, api) => {
  injectStyle("madn", CSS);
  const sfx = new Sfx();
  let st: GameUIState<View> | null = null;
  let destroyed = false;

  const wrap = h("div", { class: "madn" });
  root.append(wrap);
  const unlock = () => sfx.unlock();
  wrap.addEventListener("pointerdown", unlock);

  const seatName = (s: Seat) => (s.kind === "bot" ? `🤖 ${s.name}` : s.name);
  const mine = (s: Seat | undefined) => !!s && !!st && s.owner === st.you;

  // ================================================================ Vorbereitung

  const prep = (() => {
    const modeBtns = (["classic", "chaos"] as const).map((m) =>
      h(
        "button",
        { class: `madn-mode ${m}`, type: "button", "aria-pressed": "false", onclick: () => api.sendMove({ type: "mode", mode: m }) },
        h("span", { class: "e" }, MODES[m].e),
        h("strong", null, MODES[m].title),
        h("small", null, MODES[m].text),
      ),
    );
    const boardBtns = BOARDS.map((b) =>
      h("button", { class: "btn", type: "button", "aria-pressed": "false", onclick: () => api.sendMove({ type: "board", size: b.size }) }, b.label),
    );
    const list = h("ul", { class: "madn-lineup" });
    const count = h("p", { class: "label" });
    const nameInput = h("input", { class: "input", type: "text", maxlength: "16", placeholder: "Name für Gast am Handy (optional)", autocomplete: "off" });
    const addBot = h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "add", kind: "bot" }) }, "＋ 🤖 Bot");
    const addLocal = h(
      "button",
      {
        class: "btn",
        type: "button",
        onclick: () => {
          api.sendMove({ type: "add", kind: "local", name: nameInput.value });
          nameInput.value = "";
        },
      },
      "＋ 📱 Gast",
    );
    const addBox = h("div", { class: "madn-add" }, addBot, addLocal, nameInput);
    const addHint = h("p", { class: "muted small" }, "📱 Gäste spielen an deinem Handy mit (Pass & Play) – einfach weitergeben, wenn sie dran sind.");
    const boardHint = h("p", { class: "muted small" });
    const startBtn = h(
      "button",
      {
        class: "btn btn-primary btn-lg",
        type: "button",
        onclick: () => {
          sfx.unlock();
          api.sendMove({ type: "start" });
        },
      },
      "🎲 Los geht's!",
    );
    const waitText = h("p", { class: "muted center" });

    const el = h(
      "div",
      { class: "stack" },
      h(
        "section",
        { class: "card stack" },
        h("div", { class: "madn-title" }, h("span", { class: "madn-hero" }, "🏰🎲"), h("h2", { class: "h2" }, "Mensch ärgere dich nicht")),
        h("p", { class: "label" }, "Spielmodus"),
        h("div", { class: "madn-modes" }, modeBtns),
      ),
      h("section", { class: "card stack" }, count, list, addBox, addHint),
      h("section", { class: "card stack" }, h("p", { class: "label" }, "Spielbrett"), h("div", { class: "madn-boards" }, boardBtns), boardHint),
      startBtn,
      waitText,
    );

    function update(s: GameUIState<View>) {
      const v = s.view;
      const host = v.hostId === s.you;
      const n = v.lineup.length;
      modeBtns.forEach((b, i) => {
        b.setAttribute("aria-pressed", String((i === 0 ? "classic" : "chaos") === v.mode));
        b.disabled = !host;
      });
      const arms = v.board === 6 || n > 4 ? 6 : 4;
      boardBtns.forEach((b, i) => {
        b.setAttribute("aria-pressed", String(BOARDS[i].size === v.board));
        b.disabled = !host;
      });
      boardHint.textContent =
        arms === 4 ? "Klassisches Kreuz-Brett für bis zu 4 Spieler." : "Sternförmiges Brett für bis zu 6 Spieler – freie Burgen bleiben leer.";
      const armList = armsFor(arms, Math.max(1, n));
      count.textContent = `Mitspieler (${n}/6)`;
      replace(
        list,
        v.lineup.map((e, i) =>
          h(
            "li",
            null,
            h("span", { class: "madn-dot", style: `--c:${col(armColor(arms, armList[i] ?? 0))}` }),
            h("span", { class: "name" }, `${KIND_ICON[e.kind]} ${e.name}`.trim()),
            host && e.extra !== null
              ? h("button", { class: "x", type: "button", "aria-label": `${e.name} entfernen`, onclick: () => api.sendMove({ type: "remove", index: e.extra! }) }, "✕")
              : h("span", { class: "small muted" }, e.kind === "player" ? (s.players.find((p) => p.name === e.name)?.connected === false ? "offline" : "") : ""),
          ),
        ),
      );
      addBox.hidden = !host || n >= 6;
      addHint.hidden = !host;
      startBtn.hidden = !host;
      startBtn.disabled = n < 2;
      startBtn.textContent = n < 2 ? "Füge mindestens einen Bot hinzu" : "🎲 Los geht's!";
      const hostName = s.players.find((p) => p.id === v.hostId)?.name ?? "der Host";
      waitText.textContent = host ? "" : `${hostName} stellt das Spiel ein …`;
      waitText.hidden = host;
    }
    return { el, update };
  })();

  // ================================================================ Spiel

  const bar = h("div", { class: "madn-bar" });
  const stage = h("div", { class: "madn-stage" });
  const popE = h("span", { class: "e" });
  const popT = h("strong");
  const popS = h("span");
  const pop = h("div", { class: "madn-pop", "aria-live": "polite" }, popE, popT, popS);
  const modeBadge = h("span", { class: "chip madn-mode-badge" });
  const pips = Array.from({ length: 9 }, () => h("i"));
  const die = h("button", { class: "madn-die", type: "button", "data-v": "0", "aria-label": "Würfeln" }, pips);
  const statusMain = h("span");
  const statusSub = h("small");
  const status = h("div", { class: "madn-status", role: "status" }, statusMain, statusSub);
  const soundBtn = h("button", { class: "madn-sound", type: "button", "aria-label": "Ton an/aus" }, sfx.enabled ? "🔊" : "🔇");
  soundBtn.addEventListener("click", () => (soundBtn.textContent = sfx.toggle() ? "🔊" : "🔇"));
  const controls = h("div", { class: "card madn-controls" }, die, status, soundBtn);
  const game = h("div", { class: "madn madn-game" }, bar, stage, controls);

  let board: BoardView | null = null;
  let boardKey = "";
  let lastSeq = -1;
  const queue: Fx[] = [];
  let running = false;
  let rollPending = false;
  let movePending = false;
  let autoTimer = 0;
  let popTimer = 0;
  let clockOffset = 0;
  let animStatus: string | null = null;
  let shownDice = 0;

  const view = () => st!.view;
  const keyOf = (si: number, pi: number) => `${si}.${pi}`;
  const curSeat = () => view().seats[view().turn];
  const idle = () => !running && queue.length === 0;
  const canRoll = () => !!st && st.phase === "playing" && view().phase === "play" && view().awaiting === "roll" && mine(curSeat()) && idle() && !rollPending;
  const canMove = () => !!st && st.phase === "playing" && view().phase === "play" && view().awaiting === "move" && mine(curSeat()) && idle() && !movePending;

  function setDie(v: number, color: number) {
    die.dataset.v = String(v);
    die.style.setProperty("--c", col(color));
  }

  die.addEventListener("click", () => {
    if (!canRoll()) return;
    sfx.unlock();
    rollPending = true;
    die.classList.remove("ready");
    api.sendMove({ type: "roll" });
  });

  stage.addEventListener("pointerdown", (e) => {
    if (!board || !canMove()) return;
    const v = view();
    const cands = v.legal.map((o) => ({ key: keyOf(v.turn, o.piece), to: spotOf(curSeat().arm, o.piece, o.to, v.arms) }));
    const key = board.nearest(e.clientX, e.clientY, cands);
    if (!key) return;
    sendMove(Number(key.split(".")[1]));
  });

  function sendMove(piece: number) {
    if (movePending) return;
    movePending = true;
    clearTimeout(autoTimer);
    board?.setHints([]);
    board?.setCanMove(new Set());
    api.sendMove({ type: "move", piece });
  }

  function showPop(e: string, title: string, text: string, color = 6, ms = ANIM.mystery + 400) {
    popE.textContent = e;
    popT.textContent = title;
    popS.textContent = text;
    pop.style.borderColor = col(color);
    pop.classList.add("show");
    clearTimeout(popTimer);
    popTimer = window.setTimeout(() => pop.classList.remove("show"), ms);
  }

  function ensureBoard(v: View): boolean {
    const me = v.seats.find((s) => s.owner === st!.you && s.kind === "player") ?? v.seats.find((s) => s.owner === st!.you);
    const viewArm = me?.arm ?? 0;
    const key = `${v.arms}|${viewArm}|${v.seats.map((s) => `${s.arm}:${s.color}`).join(",")}`;
    if (key === boardKey && board) return false;
    boardKey = key;
    board = new BoardView(v.arms, viewArm, v.seats.map((s) => ({ arm: s.arm, color: s.color })));
    replace(stage, board.svg, pop);
    return true;
  }

  /** Alles exakt auf den Server-Stand setzen */
  function snap() {
    if (!board || !st) return;
    const v = view();
    v.seats.forEach((seat, si) =>
      seat.pieces.forEach((p, pi) => {
        board!.place(keyOf(si, pi), spotOf(seat.arm, pi, p.pos, v.arms));
        board!.setShield(keyOf(si, pi), p.shield);
      }),
    );
    board.setBlocks(v.mode === "chaos" ? v.blocks : []);
    board.sortPieces();
    if (v.dice) shownDice = v.dice;
    renderHud();
  }

  function renderBar(v: View) {
    replace(
      bar,
      modeBadge,
      v.seats.map((s, si) => {
        const done = s.pieces.filter((p) => p.pos >= trackLen(v.arms)).length;
        return h(
          "div",
          { class: `madn-chip${si === v.turn && v.phase === "play" ? " on" : ""}${s.owner === st!.you && s.kind === "player" ? " me" : ""}`, style: `--c:${col(s.color)}` },
          h("span", { class: "madn-dot" }),
          h("span", { class: "n" }, `${KIND_ICON[s.kind]} ${s.name}`.trim()),
          h("span", { class: "g" }, `${done}/${PIECES}`),
        );
      }),
    );
  }

  function renderHud() {
    if (!st || !board) return;
    const v = view();
    const seat = curSeat();
    renderBar(v);
    modeBadge.textContent = v.mode === "chaos" ? "❓ Chaos" : "🏰 Klassisch";
    if (!die.classList.contains("rolling")) setDie(shownDice, seat?.color ?? 0);
    board.setActiveArm(v.phase === "play" ? (seat?.arm ?? null) : null);

    const rollOk = canRoll();
    const moveOk = canMove();
    die.disabled = !rollOk;
    die.classList.toggle("ready", rollOk);

    if (moveOk) {
      board.setCanMove(new Set(v.legal.map((o) => keyOf(v.turn, o.piece))));
      board.setHints(
        v.legal.map((o) => ({
          from: spotOf(seat.arm, o.piece, seat.pieces[o.piece].pos, v.arms),
          to: spotOf(seat.arm, o.piece, o.to, v.arms),
          color: seat.color,
          capture: !!o.capture,
        })),
      );
    } else {
      board.setCanMove(new Set());
      board.setHints([]);
    }

    // Statuszeile
    let main = "";
    let sub = "";
    if (animStatus) main = animStatus;
    else if (v.phase === "done" && v.winner !== null) main = `🏆 ${seatName(v.seats[v.winner])} hat gewonnen!`;
    else if (seat) {
      const who = mine(seat) ? (seat.kind === "local" ? `📱 ${seat.name}` : "Du") : seatName(seat);
      if (mine(seat)) {
        if (v.awaiting === "roll") {
          main = seat.kind === "local" ? `${who}: Tippe auf den Würfel!` : "Du bist dran – würfeln!";
          if (v.tries > 1) sub = `Noch ${v.tries} Versuche für eine 6`;
          else if (v.dice === 6) sub = "Eine 6 – nochmal würfeln!";
        } else {
          main = v.legal.length === 1 ? "Figur zieht …" : "Tippe auf eine leuchtende Figur";
          sub = `Gewürfelt: ${v.dice}`;
        }
        const left = v.actAt !== null ? Math.ceil((v.actAt - (Date.now() + clockOffset)) / 1000) : Infinity;
        if (left <= 15 && left >= 0) sub = `${sub ? sub + " · " : ""}Automatischer Zug in ${left} s`;
      } else {
        main = seat.kind === "bot" ? `${who} überlegt …` : `${who} ist dran …`;
        if (v.awaiting === "move" && v.dice) sub = `Gewürfelt: ${v.dice}`;
      }
    }
    statusMain.textContent = main;
    statusSub.textContent = sub;

    // Nur ein Zug möglich → automatisch ziehen
    clearTimeout(autoTimer);
    if (moveOk && v.legal.length === 1) {
      const seq = v.seq;
      autoTimer = window.setTimeout(() => {
        if (canMove() && view().seq === seq) sendMove(view().legal[0].piece);
      }, 550);
    }
  }

  async function rollAnim(value: number, color: number) {
    sfx.roll();
    setDie(1 + Math.floor(Math.random() * 6), color);
    if (!reducedMotion()) {
      die.classList.add("rolling");
      const t0 = performance.now();
      while (performance.now() - t0 < ANIM.roll - 120 && !destroyed) {
        setDie(1 + Math.floor(Math.random() * 6), color);
        await wait(80);
      }
      die.classList.remove("rolling");
    }
    shownDice = value;
    setDie(value, color);
    await wait(120);
  }

  async function play(fx: Fx) {
    if (!board || !st) return;
    const v = view();
    const seatOf = (i: number) => v.seats[i];
    switch (fx.k) {
      case "turn": {
        const s = seatOf(fx.seat);
        s.pieces.forEach((_, pi) => board!.setShield(keyOf(fx.seat, pi), false));
        board.setActiveArm(s.arm);
        if (mine(s)) {
          sfx.turn();
          if (s.kind === "local") showPop("📱", `${s.name} ist dran!`, "Handy weitergeben", s.color, 1400);
          if (navigator.vibrate) navigator.vibrate(30);
        }
        shownDice = 0;
        animStatus = null;
        renderBarAt(fx.seat);
        break;
      }
      case "roll": {
        const s = seatOf(fx.seat);
        animStatus = `${mine(s) && s.kind === "player" ? "Du würfelst" : `${seatName(s)} würfelt`} …`;
        statusMain.textContent = animStatus;
        statusSub.textContent = "";
        await rollAnim(fx.value, s.color);
        animStatus = null;
        statusMain.textContent = `${fx.value === 6 ? "🎉 " : ""}${fx.value} gewürfelt`;
        break;
      }
      case "nomove": {
        const s = seatOf(fx.seat);
        statusMain.textContent = fx.again ? "Kein Zug möglich – nochmal!" : "Kein Zug möglich";
        board.label(board.pt(`h${s.arm}.0`), fx.again ? "Nochmal!" : "Schade!");
        await wait(ANIM.nomove);
        break;
      }
      case "move": {
        const key = keyOf(fx.seat, fx.piece);
        if (fx.style === "slide") sfx.slide();
        const step = fx.style === "hop" ? ANIM.hop : ANIM[fx.style];
        await board.walk(key, fx.path, fx.style, (i) => fx.style !== "slide" && sfx.hop(i), step);
        const last = fx.path[fx.path.length - 1];
        if (last[0] === "g" && fx.path[fx.path.length - 2]?.[0] !== "g") board.sparkle(board.pt(last), "🏁", 0, 18);
        board.sortPieces();
        break;
      }
      case "capture": {
        sfx.capture();
        if (navigator.vibrate && mine(seatOf(fx.seat))) navigator.vibrate([40, 40, 60]);
        await board.fling(keyOf(fx.seat, fx.piece), fx.from, fx.to, ANIM.capture - 80);
        board.sortPieces();
        break;
      }
      case "mystery": {
        const s = seatOf(fx.seat);
        const info = MYSTERY[fx.ev];
        const name = seatName(s);
        const text =
          fx.ev === "teleport" ? `${name} wird durchs Portal gebeamt!`
          : fx.ev === "turbo" ? `${name} saust ${fx.n} Felder weiter!`
          : fx.ev === "banana" ? `${name} rutscht 3 Felder zurück!`
          : fx.ev === "extra" ? `${name} darf nochmal würfeln!`
          : fx.ev === "shield" ? "Diese Figur ist eine Runde unschlagbar."
          : `Alle Figuren rücken 1 Feld ${fx.dir === 1 ? "vor" : "zurück"}!`;
        sfx.mystery();
        await board.popBlock(fx.at);
        showPop(info.e, info.title, text, s.color);
        await wait(ANIM.mystery - 400);
        break;
      }
      case "teleport":
        sfx.teleport();
        await board.teleport(fx.hops, ANIM.teleport);
        break;
      case "storm":
        sfx.storm();
        await board.storm(fx.hops, ANIM.storm);
        break;
      case "shield":
        sfx.shield();
        await board.shieldUp(keyOf(fx.seat, fx.piece));
        break;
      case "spawn":
        sfx.pop();
        await board.spawnBlock(fx.field);
        break;
      case "fizzle":
        sfx.fizzle();
        statusMain.textContent = "… verpufft! 💨";
        await wait(ANIM.fizzle);
        break;
      case "win": {
        const s = seatOf(fx.seat);
        sfx.win();
        showPop("🏆", `${seatName(s)} gewinnt!`, "Alle Figuren sind sicher in der Burg.", s.color, 2600);
        await board.cheer(s.pieces.map((_, pi) => keyOf(fx.seat, pi)));
        break;
      }
    }
  }

  function renderBarAt(turn: number) {
    for (const [i, chip] of [...bar.querySelectorAll(".madn-chip")].entries()) chip.classList.toggle("on", i === turn);
  }

  async function pump() {
    if (running) return;
    running = true;
    board?.setCanMove(new Set());
    board?.setHints([]);
    die.disabled = true;
    die.classList.remove("ready");
    while (queue.length && !destroyed) {
      const fx = queue.shift()!;
      try {
        await play(fx);
      } catch (e) {
        console.error("madn-Animation", e);
      }
    }
    running = false;
    animStatus = null;
    if (!destroyed) snap();
  }

  // Countdown für „Automatischer Zug“ aktuell halten
  const ticker = window.setInterval(() => {
    if (st && st.view.phase === "play" && idle() && mine(curSeat())) renderHud();
  }, 1000);

  function updateGame(s: GameUIState<View>) {
    const v = s.view;
    clockOffset = v.serverNow - Date.now();
    rollPending = false;
    movePending = false;
    const fresh = ensureBoard(v);
    const news = v.fx.filter((f) => f.seq > lastSeq);
    const gap = news.length > 0 && news[0].seq !== lastSeq + 1;
    if (fresh || lastSeq < 0 || gap || queue.length + news.length > 12 || document.hidden) {
      // Sprung: kein Nachspielen (Reconnect, Hintergrund, erster Aufbau)
      queue.length = 0;
      lastSeq = v.seq;
      if (!running) snap();
      return;
    }
    lastSeq = v.seq;
    if (news.length) {
      queue.push(...news);
      void pump();
    } else if (!running) snap();
  }

  return {
    update(s) {
      st = s;
      if (s.view.phase === "prep") {
        if (prep.el.parentElement !== wrap) replace(wrap, prep.el);
        prep.update(s);
        return;
      }
      if (game.parentElement !== wrap) replace(wrap, game);
      updateGame(s);
    },
    destroy() {
      destroyed = true;
      clearInterval(ticker);
      clearTimeout(autoTimer);
      clearTimeout(popTimer);
      wrap.removeEventListener("pointerdown", unlock);
      sfx.close();
    },
  };
});
