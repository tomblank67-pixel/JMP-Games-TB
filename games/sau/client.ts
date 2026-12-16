/**
 * „Unter aller Sau“ – Client-UI.
 *
 * Bildschirme (aus view.phase): prep → pick → reveal → vote → result → (pick …) → done
 * Der Host-Browser lädt in der Vorbereitung die Meme-Kiste (/api/kiste) und die
 * Imgflip-Vorlagen (/api/kiste/imgflip) und gibt sie als Verweise ins Spiel (Move "pool").
 * Die Kiste selbst (ansehen, hochladen, löschen) öffnet sich IM Spiel (client-kiste.ts, Knopf 📦).
 * Ändert jemand die Kiste, schickt sein Browser dem Host ein Relay {t:"kiste"} → der Host lädt
 * seinen Pool neu (nur in der Vorbereitung; danach ist der Pool der Partie fest).
 * Der Bildschirm „Legen“ wird nur neu gebaut, wenn sich Hand/Runde ändern – sonst gingen
 * Auswahl und Joker-Text bei jedem Update der Mitspieler verloren.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { post, request } from "../../client/api";
import { forceTheme } from "../../client/theme";
import type { ImgflipMeme, KisteList } from "../../shared/kiste";
import { MEME_CSS, answerEl, questionEl } from "./client-meme";
import { KISTE_CSS, openKiste } from "./client-kiste";
import { THEME_CSS, neonSign } from "./client-theme";
import { setVoicePref, speak, stopSpeaking, unlockVoice, voicePref, voiceSupported } from "./client-voice";
import {
  JOKER_MAX_LEN,
  MEME_HAND_MAX,
  MEME_ROUND_NAMES,
  PACKS,
  PACK_IDS,
  PICK_TIMES,
  POOL_MAX,
  TARGET_MAX,
  TARGET_MIN,
  fillSentence,
  fmtTime,
  memeAllowed,
  needed,
  type HandCard,
  type PackId,
  type Played,
  type Pool,
  type Settings,
} from "./rules";
import type { Move, View } from "./server";

const CSS = `
.sau { display: grid; gap: var(--space-3); }
.sau button { touch-action: manipulation; }
.sau-top { display: grid; gap: var(--space-2); }
.sau-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.sau-bar h2 { margin: 0; font-size: 1.25rem; font-weight: 900; }
.sau-bar .right { display: flex; align-items: center; gap: var(--space-2); }
.sau-timer { font-weight: 900; font-variant-numeric: tabular-nums; padding: var(--space-1) var(--space-3); border-radius: 999px;
  background: var(--surface-2); }
.sau-timer.low { background: color-mix(in srgb, var(--danger) 22%, var(--surface)); color: var(--danger); }
.sau-iconbtn { min-width: var(--tap); min-height: var(--tap); border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface); color: var(--text); font-size: 1.2rem; cursor: pointer; }
.sau-iconbtn[aria-pressed="false"] { opacity: .5; }
.sau-scores { display: flex; gap: var(--space-2); overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
.sau-scores::-webkit-scrollbar { display: none; }
.sau-score { flex: none; display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: var(--surface); border: 1px solid var(--border); font-size: .85rem; white-space: nowrap; }
.sau-score b { font-variant-numeric: tabular-nums; }
.sau-score.me { border-color: var(--accent); }
.sau-score.done { background: color-mix(in srgb, var(--success) 16%, var(--surface)); border-color: var(--success); }
.sau-score.off { opacity: .55; }
.sau-sec { display: grid; gap: var(--space-3); }
.sau-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: var(--tap); }
.sau-row + .sau-row { border-top: 1px solid var(--border); padding-top: var(--space-2); }
.sau-row .lbl { display: grid; min-width: 0; }
.sau-row .lbl small { color: var(--muted); font-size: .8rem; }
.sau-modes { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.sau-opt { display: grid; gap: 2px; text-align: left; padding: var(--space-3); border-radius: var(--radius); min-height: var(--tap);
  border: 2px solid var(--border); background: var(--surface-2); color: var(--text); font: inherit; cursor: pointer; }
.sau-opt b { font-weight: 800; }
.sau-opt span { font-size: .78rem; color: var(--muted); }
.sau-opt[aria-pressed="true"] { border-color: var(--fun-1); background: color-mix(in srgb, var(--fun-1) 14%, var(--surface)); }
.sau-seg { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.sau-seg .chip { cursor: pointer; }
.sau-seg .chip[aria-pressed="true"], .sau-packs .chip[aria-pressed="true"] { background: color-mix(in srgb, var(--fun-1) 16%, var(--surface));
  border-color: var(--fun-1); font-weight: 800; }
.sau-packs { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.sau-packs .chip { display: grid; justify-items: start; text-align: left; gap: 0; border-radius: var(--radius); padding: var(--space-2) var(--space-3);
  min-height: var(--tap); cursor: pointer; }
.sau-packs .chip small { font-size: .72rem; color: var(--muted); font-weight: 500; }
.sau-stepper { display: flex; align-items: center; gap: var(--space-1); flex: none; }
.sau-stepper output { min-width: 2.4rem; text-align: center; font-weight: 800; font-size: 1.15rem; font-variant-numeric: tabular-nums; }
.sau-stepper .btn { width: var(--tap); padding: 0; font-size: 1.3rem; }
.sau-toggle { position: relative; width: 54px; height: 32px; flex: none; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface-2); padding: 0; cursor: pointer; }
.sau-toggle::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%;
  background: var(--muted); transition: transform .2s; }
.sau-toggle[aria-checked="true"] { background: color-mix(in srgb, var(--fun-1) 25%, var(--surface)); border-color: var(--fun-1); }
.sau-toggle[aria-checked="true"]::after { transform: translateX(22px); background: var(--fun-1); }
.sau-toggle:disabled { opacity: .4; cursor: default; }
.sau-kistebtn { flex-direction: column; gap: 2px; }
.sau-kistebtn small { font-weight: 400; font-size: .78rem; color: var(--muted); }
.sau-links { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.sau-sticky { position: sticky; bottom: calc(var(--space-2) + env(safe-area-inset-bottom)); z-index: 2; }
.sau-sticky .btn { width: 100%; box-shadow: var(--shadow); }
.sau-warn { border-left: 4px solid var(--fun-1); }
.sau-hint { text-align: center; margin: 0; }
.sau-hand { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.sau-pick { position: relative; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; border-radius: var(--radius);
  transition: transform .15s; }
.sau-pick .sau-acard { height: 100%; }
.sau-pick[aria-pressed="true"] { transform: translateY(-4px); }
.sau-pick[aria-pressed="true"] .sau-acard { border-color: var(--fun-1); box-shadow: 0 0 0 3px var(--fun-1), var(--shadow); }
.sau-pick:disabled { opacity: .38; cursor: default; }
.sau-num { position: absolute; top: -8px; right: -6px; z-index: 1; width: 28px; height: 28px; border-radius: 50%;
  display: grid; place-items: center; background: var(--fun-1); color: white; font-weight: 900; box-shadow: var(--shadow); }
.sau-joker-in { width: 100%; }
.sau-list { display: grid; gap: var(--space-3); }
.sau-entry { display: grid; gap: var(--space-2); }
.sau-entry-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-height: 32px; }
.sau-entry-head b { overflow-wrap: anywhere; }
.sau-entry.win .sau-qcard, .sau-entry.win .sau-meme { box-shadow: 0 0 0 4px var(--fun-3), var(--shadow); }
.sau-entry.new { animation: sau-pop .45s cubic-bezier(.2,.9,.3,1.3); }
@keyframes sau-pop { from { transform: scale(.85); opacity: 0; } }
.sau-vote { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: left; font: inherit; color: inherit;
  cursor: pointer; border-radius: var(--radius-lg); }
.sau-vote:disabled { cursor: default; }
.sau-vote[aria-pressed="true"] .sau-qcard, .sau-vote[aria-pressed="true"] .sau-meme { box-shadow: 0 0 0 4px var(--fun-4), var(--shadow); }
.sau-mine-tag { font-size: .75rem; font-weight: 800; color: var(--muted); }
.sau-speak { border: 0; background: none; font-size: 1.15rem; min-width: 40px; min-height: 40px; cursor: pointer; }
.sau-big { text-align: center; display: grid; gap: var(--space-2); }
.sau-big .icon { font-size: 3rem; line-height: 1; }
.sau-big h3 { margin: 0; font-size: 1.35rem; font-weight: 900; }
.sau-rank { display: grid; gap: var(--space-1); }
.sau-rank div { display: flex; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0; border-top: 1px solid var(--border); }
.sau-rank div:first-child { border-top: 0; }
@media (prefers-reduced-motion: reduce) {
  .sau-entry.new { animation: none; }
  .sau-pick { transition: none; }
}
`;

const STEPPER = (value: number, min: number, max: number, onChange: (v: number) => void, disabled = false) =>
  h(
    "div",
    { class: "sau-stepper" },
    h("button", { class: "btn", disabled: disabled || value <= min, onclick: () => onChange(value - 1), "aria-label": "weniger" }, "−"),
    h("output", null, String(value)),
    h("button", { class: "btn", disabled: disabled || value >= max, onclick: () => onChange(value + 1), "aria-label": "mehr" }, "+"),
  );

const TOGGLE = (on: boolean, onChange: (v: boolean) => void, disabled = false) =>
  h("button", { class: "sau-toggle", role: "switch", "aria-checked": String(on), disabled, onclick: () => onChange(!on) });

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Kiste + Imgflip laden und so zuschneiden, dass die Nachricht unter das 64-KB-Limit passt. */
async function loadPool(): Promise<{ pool: Pool; error: string | null }> {
  const [kiste, imgflip] = await Promise.all([
    request<KisteList>("/api/kiste").catch(() => null),
    request<ImgflipMeme[]>("/api/kiste/imgflip").catch(() => [] as ImgflipMeme[]),
  ]);
  const pool: Pool = {
    uploads: shuffled(kiste?.memes ?? []).slice(0, POOL_MAX.uploads).map((m) => `k:${m.id}`),
    imgflip: (Array.isArray(imgflip) ? imgflip : []).slice(0, POOL_MAX.imgflip).map((m) => m.ref),
    qs: shuffled((kiste?.cards ?? []).filter((c) => c.kind === "q")).slice(0, POOL_MAX.qs).map((c) => c.text),
    as: shuffled((kiste?.cards ?? []).filter((c) => c.kind === "a")).slice(0, POOL_MAX.as).map((c) => c.text),
  };
  const size = () => JSON.stringify({ type: "move", move: { type: "pool", pool } }).length;
  while (size() > 60_000) {
    // Größte Liste kürzen (sie sind gemischt → zufällige Auswahl bleibt)
    const keys = (["as", "uploads", "qs", "imgflip"] as const).filter((k) => pool[k].length > 0);
    const big = keys.sort((a, b) => JSON.stringify(pool[b]).length - JSON.stringify(pool[a]).length)[0];
    pool[big] = pool[big].slice(0, Math.floor(pool[big].length * 0.9));
  }
  return { pool, error: kiste ? null : "Meme-Kiste konnte nicht geladen werden" };
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("sau", CSS + MEME_CSS + THEME_CSS + KISTE_CSS);
  forceTheme("night"); // Neon-Kaschemme: die ganze Seite ist während der Partie dunkel
  const el = h("div", { class: "sau" });
  root.append(el);
  const top = h("div", { class: "sau-top" });
  const main = h("div", { class: "sau-sec" });
  el.append(top, main);

  let st: GameUIState<View> | null = null;
  let offset = 0; // Serverzeit − eigene Uhr
  let screenKey = "";
  let sel: number[] = [];
  const jokerText: Record<number, string> = {};
  let waitEl: HTMLElement | null = null;
  let sendBtn: HTMLButtonElement | null = null;
  let timerEl: HTMLElement | null = null;
  let spokenKey = "";
  /** eigene Bildunterschrift (Meme-Runde, Freitext) */
  let freeText = "";
  let lastRound = -1;
  let poolRequested = false;
  let poolBusy = false;
  let poolAgain = false;
  let closeKiste: (() => void) | null = null;
  const savedJokers = new Set<string>();

  const v = () => st!.view;
  const me = () => st!.you;
  const isHost = () => v().hostId === me();
  const nameOf = (id: string) => st?.players.find((p) => p.id === id)?.name ?? "?";
  const names = (ids: string[]) => ids.map(nameOf).join(", ");
  const voiceOn = () => voiceSupported() && (voicePref() ?? isHost());
  const presenter = () => isHost() || v().judge === me();

  // ---------------------------------------------------------------- Kopf

  function renderTop(): void {
    const view = v();
    const phaseDone = (id: string) =>
      (view.phase === "pick" && view.submitted.includes(id)) || (view.phase === "vote" && view.voted.includes(id));
    const voiceBtn = voiceSupported()
      ? h(
          "button",
          {
            class: "sau-iconbtn",
            "aria-pressed": String(voiceOn()),
            "aria-label": "Vorlesen auf diesem Handy",
            title: "Vorlesen auf diesem Handy",
            onclick: () => {
              const on = !voiceOn();
              setVoicePref(on);
              if (on) {
                unlockVoice();
                api.toast("🤖 Vorlesen an (auf diesem Handy)");
              } else api.toast("🤖 Vorlesen aus");
              renderTop();
            },
          },
          "🤖",
        )
      : null;
    timerEl = h("span", { class: "sau-timer", hidden: true });
    const big = view.phase === "prep" || view.phase === "done";
    replace(
      top,
      h(
        "div",
        { class: "sau-bar" },
        neonSign(!big),
        h(
          "div",
          { class: "right" },
          big ? null : h("span", { class: "sau-round" }, `Runde ${view.round}`),
          timerEl,
          h("button", { class: "sau-iconbtn", "aria-label": "Meme-Kiste", title: "Meme-Kiste", onclick: showKiste }, "📦"),
          voiceBtn,
        ),
      ),
      view.phase === "prep"
        ? null
        : h(
            "div",
            { class: "sau-scores" },
            [...st!.players]
              .sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0) || a.seat - b.seat)
              .map((p) =>
                h(
                  "span",
                  {
                    class: `sau-score${p.id === me() ? " me" : ""}${phaseDone(p.id) ? " done" : ""}${p.connected ? "" : " off"}`,
                  },
                  view.judge === p.id ? "👨‍⚖️" : null,
                  p.name,
                  h("b", null, String(view.scores[p.id] ?? 0)),
                ),
              ),
          ),
    );
    updateTimer();
  }

  function updateTimer(): void {
    if (!st || !timerEl) return;
    const view = v();
    const end = view.phase === "pick" ? view.pickEnds : view.phase === "vote" ? view.voteEnds : null;
    if (end === null) {
      timerEl.hidden = true;
      return;
    }
    const left = end - (Date.now() + offset);
    timerEl.hidden = false;
    timerEl.textContent = `⏱ ${fmtTime(left)}`;
    timerEl.classList.toggle("low", left < 10_000);
  }
  const tick = window.setInterval(updateTimer, 250);

  // ---------------------------------------------------------------- Vorbereitung

  function setSetting(patch: Partial<Settings>): void {
    api.sendMove({ type: "settings", patch });
  }

  /** Kiste wurde geändert (hier oder bei einem Mitspieler) → Host lädt den Pool neu */
  function kisteChanged(): void {
    if (!st || v().phase !== "prep") return;
    if (isHost()) void refreshPool(false);
    else api.relay({ t: "kiste" }, v().hostId ?? undefined);
  }

  function showKiste(): void {
    if (closeKiste) return;
    closeKiste = openKiste({ toast: api.toast, onChange: kisteChanged, onClose: () => (closeKiste = null) });
  }

  async function refreshPool(manual: boolean): Promise<void> {
    if (poolBusy) {
      poolAgain = true;
      return;
    }
    poolBusy = true;
    if (manual) api.toast("📦 Lade die Meme-Kiste …");
    try {
      const { pool, error } = await loadPool();
      if (error) api.toast(error);
      api.sendMove({ type: "pool", pool });
      if (manual) api.toast(`📦 ${pool.uploads.length} Memes, ${pool.qs.length + pool.as.length} eigene Karten geladen`);
    } finally {
      poolBusy = false;
      if (poolAgain) {
        poolAgain = false;
        if (st && v().phase === "prep" && isHost()) void refreshPool(false);
      }
    }
  }

  const kisteBtn = () =>
    h(
      "button",
      { class: "btn btn-lg sau-kistebtn", onclick: showKiste },
      h("span", null, "📦 Meme-Kiste"),
      h("small", null, "Memes & eigene Karten hochladen – landen sofort im Spiel"),
    );

  function renderPrep(): void {
    const view = v();
    const s = view.settings;
    const pi = view.poolInfo;
    const warn = h(
      "div",
      { class: "card stack sau-warn" },
      h("span", { class: "sau-stamp" }, "NUR AB 18"),
      h("b", null, "Unter der Gürtellinie. Mit Absicht."),
      h("p", { class: "muted small", style: "margin:0" }, "Schwarzer Humor, Sex, Ekel. Wer empfindlich ist: Pakete abwählen."),
    );
    if (!isHost()) {
      replace(
        main,
        warn,
        h(
          "div",
          { class: "card stack" },
          h("b", null, "Der Host stellt gerade ein …"),
          h(
            "p",
            { class: "muted small", style: "margin:0" },
            `${s.mode === "vote" ? "🗳️ Abstimmung" : "👨‍⚖️ Richter"} · ${s.target} Punkte zum Sieg · `,
            s.packs.map((p) => PACKS[p].icon).join(" "),
          ),
          h("p", { class: "muted small", style: "margin:0" }, "Tipp: Mit 🤖 oben rechts liest dein Handy die Karten vor."),
        ),
        kisteBtn(),
      );
      return;
    }
    if (!poolRequested) {
      poolRequested = true;
      void refreshPool(false);
    }
    const memesAvail = (s.useUploads ? pi.uploads : 0) + (s.useImgflip ? pi.imgflip : 0);
    const togglePack = (id: PackId) =>
      setSetting({ packs: s.packs.includes(id) ? s.packs.filter((p) => p !== id) : [...s.packs, id] });

    replace(
      main,
      warn,
      kisteBtn(),
      h(
        "div",
        { class: "card sau-sec" },
        h("div", { class: "label" }, "Wer entscheidet?"),
        h(
          "div",
          { class: "sau-modes" },
          h(
            "button",
            { class: "sau-opt", "aria-pressed": String(s.mode === "vote"), onclick: () => setSetting({ mode: "vote" }) },
            h("b", null, "🗳️ Abstimmung"),
            h("span", null, "Alle stimmen ab, nur nicht für sich selbst"),
          ),
          h(
            "button",
            { class: "sau-opt", "aria-pressed": String(s.mode === "judge"), onclick: () => setSetting({ mode: "judge" }) },
            h("b", null, "👨‍⚖️ Richter"),
            h("span", null, "Reihum entscheidet einer allein"),
          ),
        ),
        h(
          "div",
          { class: "sau-row" },
          h("div", { class: "lbl" }, h("b", null, "Punkte zum Sieg")),
          STEPPER(s.target, TARGET_MIN, TARGET_MAX, (target) => setSetting({ target })),
        ),
      ),
      h(
        "div",
        { class: "card sau-sec" },
        h("div", { class: "label" }, "Kartenpakete"),
        h(
          "div",
          { class: "sau-packs" },
          PACK_IDS.map((id) =>
            h(
              "button",
              { class: "chip", "aria-pressed": String(s.packs.includes(id)), onclick: () => togglePack(id) },
              h("span", null, `${PACKS[id].icon} ${PACKS[id].name}`),
              h("small", null, PACKS[id].desc),
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "card sau-sec" },
        h("div", { class: "label" }, "Memes"),
        h(
          "div",
          { class: "sau-row" },
          h("div", { class: "lbl" }, h("b", null, "📦 Eure Kiste"), h("small", null, `${pi.uploads} Memes`)),
          TOGGLE(s.useUploads, (useUploads) => setSetting({ useUploads })),
        ),
        h(
          "div",
          { class: "sau-row" },
          h(
            "div",
            { class: "lbl" },
            h("b", null, "🌐 Imgflip-Klassiker"),
            h("small", null, pi.imgflip ? `${pi.imgflip} bekannte Vorlagen` : "gerade nicht erreichbar"),
          ),
          TOGGLE(s.useImgflip, (useImgflip) => setSetting({ useImgflip })),
        ),
        h("div", { class: "label" }, "Meme-Runden (Bild statt Frage)"),
        h(
          "div",
          { class: "sau-seg" },
          MEME_ROUND_NAMES.map((name, i) =>
            h(
              "button",
              { class: "chip", "aria-pressed": String(s.memeRounds === i), onclick: () => setSetting({ memeRounds: i }) },
              name,
            ),
          ),
        ),
        h(
          "div",
          { class: "sau-row" },
          h("div", { class: "lbl" }, h("b", null, "Meme-Karten auf der Hand"), h("small", null, "als Antwort auf Fragen")),
          STEPPER(s.memeHand, 0, MEME_HAND_MAX, (memeHand) => setSetting({ memeHand })),
        ),
        memesAvail === 0
          ? h("p", { class: "muted small", style: "margin:0" }, "Noch keine Memes da – lad welche in die Kiste! 👇")
          : null,
      ),
      h(
        "div",
        { class: "card sau-sec" },
        h("div", { class: "label" }, "Extras"),
        h(
          "div",
          { class: "sau-row" },
          h(
            "div",
            { class: "lbl" },
            h("b", null, "✍️ Eigene Karten aus der Kiste"),
            h("small", null, `${pi.qs} Fragen, ${pi.as} Antworten`),
          ),
          TOGGLE(s.useCustom, (useCustom) => setSetting({ useCustom })),
        ),
        h(
          "div",
          { class: "sau-row" },
          h("div", { class: "lbl" }, h("b", null, "🃏 Joker-Karten"), h("small", null, "selbst was draufschreiben")),
          TOGGLE(s.jokers, (jokers) => setSetting({ jokers })),
        ),
        h(
          "div",
          { class: "sau-row" },
          h("div", { class: "lbl" }, h("b", null, "🖼️ Eigene Unterschrift in Meme-Runden"), h("small", null, "statt einer Karte selbst tippen")),
          TOGGLE(s.memeFree, (memeFree) => setSetting({ memeFree })),
        ),
        h("div", { class: "label" }, "Bedenkzeit"),
        h(
          "div",
          { class: "sau-seg" },
          PICK_TIMES.map((t) =>
            h(
              "button",
              { class: "chip", "aria-pressed": String(s.pickTime === t), onclick: () => setSetting({ pickTime: t }) },
              t === 0 ? "Keine" : `${t} s`,
            ),
          ),
        ),
        h(
          "div",
          { class: "sau-links" },
          h("button", { class: "btn btn-ghost", onclick: () => void refreshPool(true) }, "🔄 Neu laden"),
        ),
      ),
      h(
        "div",
        { class: "sau-sticky" },
        h(
          "button",
          {
            class: "btn btn-primary btn-lg",
            disabled: s.packs.length === 0 && !(s.useCustom && pi.qs + pi.as > 0),
            onclick: () => {
              if (voiceOn()) unlockVoice();
              api.sendMove({ type: "start" });
            },
          },
          "🐷 Los geht's",
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- Legen

  function selectedPlayed(hand: HandCard[]): Played[] {
    return sel
      .map((id) => hand.find((c) => c.id === id))
      .filter((c): c is HandCard => !!c)
      .map((c) =>
        "meme" in c ? { meme: c.meme } : "joker" in c ? { text: jokerText[c.id]?.trim() || "…", joker: true } : { text: c.text },
      );
  }

  function updatePickStatus(): void {
    const view = v();
    const missing = view.pickers.filter((id) => !view.submitted.includes(id));
    if (waitEl) {
      waitEl.textContent = missing.length ? `Warte auf: ${names(missing)}` : "Alle haben gelegt";
    }
    if (sendBtn) {
      const q = view.question!;
      const n = needed(q);
      const jokersOk = sel.every((id) => {
        const c = view.hand.find((x) => x.id === id);
        return !c || !("joker" in c) || (jokerText[id] ?? "").trim().length > 0;
      });
      if (freeText.trim()) {
        sendBtn.disabled = false;
        sendBtn.textContent = "🐷 Eigene Unterschrift legen";
        return;
      }
      sendBtn.disabled = sel.length !== n || !jokersOk;
      sendBtn.textContent = sel.length === n ? "🐷 Karte legen" : n === 1 ? "Wähl eine Karte" : `Wähl ${n} Karten (${sel.length}/${n})`;
    }
  }

  function hostForce(label: string): HTMLElement | null {
    if (!isHost()) return null;
    return h(
      "button",
      {
        class: "btn btn-ghost",
        onclick: () => {
          if (confirm(`${label}?`)) api.sendMove({ type: "force" });
        },
      },
      `⏩ ${label}`,
    );
  }

  function renderPick(): void {
    const view = v();
    const q = view.question!;
    const n = needed(q);
    waitEl = h("p", { class: "muted small sau-hint" });
    sendBtn = null;

    if (view.judge === me()) {
      replace(
        main,
        questionEl(q),
        h(
          "div",
          { class: "card sau-big" },
          h("div", { class: "icon" }, "👨‍⚖️"),
          h("h3", null, "Du bist der Richter"),
          h("p", { class: "muted", style: "margin:0" }, "Lehn dich zurück. Gleich deckst du die Antworten auf und entscheidest."),
        ),
        waitEl,
        hostForce("Ohne die Fehlenden weiter"),
      );
      updatePickStatus();
      return;
    }

    if (view.mine) {
      replace(
        main,
        questionEl(q, view.mine),
        h("div", { class: "card sau-big" }, h("div", { class: "icon" }, "✅"), h("h3", null, "Gelegt!"), waitEl),
        hostForce("Ohne die Fehlenden weiter"),
      );
      updatePickStatus();
      return;
    }

    sel = sel.filter((id) => view.hand.some((c) => c.id === id));
    const preview = h("div");
    const jokerBox = h("div", { class: "stack" });
    const handEl = h("div", { class: "sau-hand" });
    const previewCards = (): Played[] | null =>
      freeText.trim() ? [{ text: freeText.trim(), joker: true }] : sel.length ? selectedPlayed(view.hand) : null;
    const freeIn =
      "meme" in q && view.settings.memeFree
        ? h("input", {
            class: "input sau-joker-in",
            maxlength: JOKER_MAX_LEN,
            placeholder: "✍️ … oder eigene Unterschrift tippen",
            value: freeText,
            oninput: (e: Event) => {
              freeText = (e.target as HTMLInputElement).value;
              if (freeText.trim() && sel.length) sel = [];
              redraw();
            },
          })
        : null;

    const redraw = () => {
      replace(preview, questionEl(q, previewCards()));
      for (const btn of handEl.querySelectorAll<HTMLButtonElement>(".sau-pick")) {
        const id = Number(btn.dataset.id);
        const idx = sel.indexOf(id);
        btn.setAttribute("aria-pressed", String(idx >= 0));
        btn.querySelector(".sau-num")?.remove();
        if (idx >= 0 && n > 1) btn.prepend(h("span", { class: "sau-num" }, String(idx + 1)));
      }
      // Joker-Eingaben nur neu bauen, wenn sich die gewählten Joker ändern (Fokus behalten!)
      const jokers = sel.filter((id) => view.hand.some((c) => c.id === id && "joker" in c));
      if (jokerBox.dataset.ids !== jokers.join(",")) {
        jokerBox.dataset.ids = jokers.join(",");
        replace(
          jokerBox,
          jokers.map((id) =>
            h("input", {
              class: "input sau-joker-in",
              maxlength: JOKER_MAX_LEN,
              placeholder: "✍️ Dein Joker-Text …",
              value: jokerText[id] ?? "",
              oninput: (e: Event) => {
                jokerText[id] = (e.target as HTMLInputElement).value;
                replace(preview, questionEl(q, previewCards()));
                updatePickStatus();
              },
            }),
          ),
        );
        const first = jokerBox.querySelector("input");
        if (first && !first.value) first.focus();
      }
      updatePickStatus();
    };

    for (const card of view.hand) {
      const allowed = !("meme" in card) || memeAllowed(q);
      const btn = h(
        "button",
        {
          class: "sau-pick",
          "data-id": card.id,
          disabled: !allowed,
          "aria-pressed": "false",
          onclick: () => {
            if (freeIn && freeText) {
              freeText = "";
              freeIn.value = "";
            }
            const i = sel.indexOf(card.id);
            if (i >= 0) sel.splice(i, 1);
            else {
              if (sel.length >= n) sel = n === 1 ? [] : sel.slice(1);
              sel.push(card.id);
            }
            redraw();
          },
        },
        answerEl(card),
      );
      handEl.append(btn);
    }

    sendBtn = h(
      "button",
      {
        class: "btn btn-primary btn-lg",
        onclick: () => {
          if (voiceOn()) unlockVoice();
          if (freeText.trim()) {
            api.sendMove({ type: "play", ids: [], free: freeText.trim() });
            return;
          }
          const texts = sel.map((id) => {
            const c = view.hand.find((x) => x.id === id);
            return c && "joker" in c ? (jokerText[id] ?? "").trim() : null;
          });
          if (voiceOn()) unlockVoice();
          api.sendMove({ type: "play", ids: [...sel], texts });
        },
      },
      "",
    );

    const hint =
      "meme" in q
        ? "Deine Karte wird zur Bildunterschrift. Die gelben Karten gibt's nur in dieser Runde."
        : n > 1
          ? `Wähl ${n} Karten – in der Reihenfolge der Lücken.`
          : memeAllowed(q) && view.hand.some((c) => "meme" in c)
            ? "Text oder Meme – was ist schlimmer?"
            : "Wähl deine schlimmste Karte.";

    replace(
      main,
      preview,
      h("p", { class: "muted small sau-hint" }, hint),
      freeIn,
      jokerBox,
      handEl,
      waitEl,
      view.canSwap
        ? h(
            "button",
            {
              class: "btn btn-ghost",
              onclick: () => {
                if (confirm("Alle Karten tauschen? Kostet 1 Punkt (geht nur einmal).")) {
                  sel = [];
                  api.sendMove({ type: "swap" });
                }
              },
            },
            "🔄 Hand tauschen (−1 Punkt)",
          )
        : null,
      hostForce("Ohne die Fehlenden weiter"),
      h("div", { class: "sau-sticky" }, sendBtn),
    );
    redraw();
  }

  // ---------------------------------------------------------------- Aufdecken / Abstimmen

  function speakBtn(cards: Played[]): HTMLElement | null {
    if (!voiceSupported()) return null;
    return h(
      "button",
      { class: "sau-speak", "aria-label": "Vorlesen", onclick: () => speak(fillSentence(v().question!, cards)) },
      "🔊",
    );
  }

  function renderReveal(): void {
    const view = v();
    const q = view.question!;
    const list = h("div", { class: "sau-list" });
    view.shown
      .map((sub, i) => ({ sub, i }))
      .reverse()
      .forEach(({ sub, i }) =>
        list.append(
          h(
            "div",
            { class: `sau-entry${i === view.shown.length - 1 ? " new" : ""}` },
            h(
              "div",
              { class: "sau-entry-head" },
              h("b", null, `#${i + 1}`),
              h("span", null, sub.mine ? h("span", { class: "sau-mine-tag" }, "deine") : null, speakBtn(sub.cards)),
            ),
            questionEl(q, sub.cards),
          ),
        ),
      );
    const who = view.judge ? nameOf(view.judge) : nameOf(view.hostId ?? "");
    const last = view.shown.length + 1 >= view.total;
    replace(
      main,
      view.shown.length === 0 ? questionEl(q) : null,
      presenter()
        ? h(
            "div",
            { class: "sau-sticky" },
            h(
              "button",
              {
                class: "btn btn-primary btn-lg",
                onclick: () => {
                  if (voiceOn()) unlockVoice();
                  api.sendMove({ type: "next" });
                },
              },
              view.shown.length === 0
                ? `🃏 Erste Antwort aufdecken (1/${view.total})`
                : last
                  ? view.settings.mode === "judge"
                    ? "🃏 Letzte aufdecken"
                    : "🃏 Letzte aufdecken & abstimmen"
                  : `🃏 Nächste aufdecken (${view.shown.length + 1}/${view.total})`,
            ),
          )
        : h("p", { class: "muted small sau-hint" }, `${who} deckt auf … (${view.shown.length}/${view.total})`),
      list,
    );
  }

  function renderVote(): void {
    const view = v();
    const q = view.question!;
    const judgeMode = view.settings.mode === "judge";
    const canVote = judgeMode ? view.judge === me() : view.myVote === null;
    const missing = st!.players.map((p) => p.id).filter((id) => !view.voted.includes(id));
    const head = judgeMode
      ? view.judge === me()
        ? "👨‍⚖️ Du entscheidest: Tipp auf die beste Antwort"
        : `👨‍⚖️ ${nameOf(view.judge!)} entscheidet …`
      : view.myVote === null
        ? "🗳️ Tipp auf die beste Antwort"
        : `✅ Abgestimmt – warte auf: ${names(missing)}`;
    replace(
      main,
      h("div", { class: "card" }, h("b", null, head)),
      h(
        "div",
        { class: "sau-list" },
        view.shown.map((sub, i) =>
          h(
            "div",
            { class: "sau-entry" },
            h(
              "div",
              { class: "sau-entry-head" },
              h("b", null, `#${i + 1}`),
              h("span", null, sub.mine ? h("span", { class: "sau-mine-tag" }, "deine") : null, speakBtn(sub.cards)),
            ),
            h(
              "button",
              {
                class: "sau-vote",
                "aria-pressed": String(view.myVote === i),
                disabled: !canVote || (sub.mine && !judgeMode),
                onclick: () => api.sendMove({ type: "vote", index: i }),
              },
              questionEl(q, sub.cards),
            ),
          ),
        ),
      ),
      hostForce(judgeMode ? "Zufällig entscheiden" : "Abstimmung beenden"),
    );
  }

  // ---------------------------------------------------------------- Auflösung

  function saveJoker(text: string): void {
    post("/api/kiste/card", { kind: "a", text })
      .then(() => {
        savedJokers.add(text);
        api.toast("💾 In der Kiste gespeichert");
        render(true);
      })
      .catch((e: Error) => api.toast(e.message === "Bitte zuerst anmelden" ? "Zum Speichern brauchst du ein Konto" : e.message));
  }

  function renderResult(): void {
    const view = v();
    const q = view.question;
    const reveal = view.reveal ?? [];
    const winners = view.winners;
    const winSub = reveal.find((r) => r.win);
    const key = `win:${view.round}`;
    if (winSub && q && voiceOn() && spokenKey !== key) {
      spokenKey = key;
      speak(`Gewinner: ${fillSentence(q, winSub.cards)}`);
    }
    const myJokers = (reveal.find((r) => r.by === me())?.cards ?? []).filter(
      (c): c is { text: string; joker?: boolean } => "text" in c && !!c.joker,
    );
    const canNext = presenter();
    replace(
      main,
      h(
        "div",
        { class: "card sau-big" },
        h("div", { class: "icon" }, winners.length ? "🏆" : "🤷"),
        h(
          "h3",
          null,
          winners.length === 0
            ? "Diese Runde gewinnt keiner"
            : `${names(winners)} ${winners.length > 1 ? "gewinnen" : "gewinnt"} die Runde`,
        ),
        view.final ? h("p", { style: "margin:0" }, "Das Punkte-Ziel ist erreicht! 🐷") : null,
      ),
      h(
        "div",
        { class: "sau-list" },
        [...reveal]
          .sort((a, b) => Number(b.win) - Number(a.win) || b.votes - a.votes)
          .map((r) =>
            h(
              "div",
              { class: `sau-entry${r.win ? " win" : ""}` },
              h(
                "div",
                { class: "sau-entry-head" },
                h("b", null, `${r.win ? "👑 " : ""}${nameOf(r.by)}`),
                h(
                  "span",
                  null,
                  view.settings.mode === "vote" ? h("span", { class: "sau-mine-tag" }, `${r.votes} 🗳️`) : null,
                  speakBtn(r.cards),
                ),
              ),
              q ? questionEl(q, r.cards) : null,
            ),
          ),
      ),
      myJokers
        .filter((j) => !savedJokers.has(j.text))
        .map((j) => h("button", { class: "btn btn-ghost", onclick: () => saveJoker(j.text) }, `💾 Joker „${j.text}“ in die Kiste`)),
      canNext
        ? h(
            "div",
            { class: "sau-sticky" },
            h(
              "button",
              { class: "btn btn-primary btn-lg", onclick: () => api.sendMove({ type: "next" }) },
              view.final ? "🏁 Zum Endstand" : "➡️ Nächste Runde",
            ),
          )
        : h("p", { class: "muted small sau-hint" }, `Warte auf ${view.judge ? nameOf(view.judge) : nameOf(view.hostId ?? "")} …`),
    );
  }

  function renderDone(): void {
    const view = v();
    const ranking = [...st!.players].sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0));
    replace(
      main,
      h(
        "div",
        { class: "card sau-sec" },
        h("div", { class: "label" }, "Endstand"),
        h(
          "div",
          { class: "sau-rank" },
          ranking.map((p, i) =>
            h("div", null, h("span", null, `${i === 0 ? "🐷 " : `${i + 1}. `}${p.name}`), h("b", null, String(view.scores[p.id] ?? 0))),
          ),
        ),
      ),
      view.history.length
        ? h(
            "div",
            { class: "sau-sec" },
            h("div", { class: "label" }, "🏆 Hall of Shame – alle Gewinnerkarten"),
            h(
              "div",
              { class: "sau-list" },
              view.history.map((w) =>
                h(
                  "div",
                  { class: "sau-entry" },
                  h(
                    "div",
                    { class: "sau-entry-head" },
                    h("b", null, `Runde ${w.round} · ${nameOf(w.by)}`),
                    voiceSupported()
                      ? h("button", { class: "sau-speak", "aria-label": "Vorlesen", onclick: () => speak(fillSentence(w.q, w.cards)) }, "🔊")
                      : null,
                  ),
                  questionEl(w.q, w.cards),
                ),
              ),
            ),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------- Steuerung

  function render(force = false): void {
    const view = v();
    renderTop();
    const key =
      view.phase === "pick"
        ? `pick|${view.round}|${view.mine ? 1 : 0}|${view.judge}|${view.canSwap}|${view.hand.map((c) => c.id).join(",")}`
        : view.phase === "reveal"
          ? `reveal|${view.round}|${view.shown.length}|${view.hostId}`
          : `${view.phase}|${view.round}|${JSON.stringify([view.voted, view.myVote, view.settings, view.poolInfo, view.final, view.hostId])}`;
    if (!force && key === screenKey) {
      if (view.phase === "pick") updatePickStatus();
      return;
    }
    screenKey = key;
    if (view.round !== lastRound) {
      lastRound = view.round;
      sel = [];
      freeText = "";
      for (const k of Object.keys(jokerText)) delete jokerText[Number(k)];
    }

    // Neue Karte aufgedeckt → vorlesen
    if (view.phase === "reveal" && view.shown.length > 0 && view.question) {
      const k = `${view.round}:${view.shown.length}`;
      if (spokenKey !== k && voiceOn()) {
        spokenKey = k;
        speak(fillSentence(view.question, view.shown[view.shown.length - 1].cards));
      }
    }

    switch (view.phase) {
      case "prep":
        return renderPrep();
      case "pick":
        return renderPick();
      case "reveal":
        return renderReveal();
      case "vote":
        return renderVote();
      case "result":
        return renderResult();
      case "done":
        return renderDone();
    }
  }

  return {
    update(state) {
      const prevPhase = st?.view.phase;
      st = state;
      offset = state.view.serverNow - Date.now();
      if (prevPhase && prevPhase !== state.view.phase && state.view.phase === "pick") stopSpeaking();
      render();
    },
    relay(_from, data) {
      // ungeprüft – löst nur ein Neuladen der Kiste aus (das der Server ohnehin prüft)
      if ((data as { t?: unknown } | null)?.t === "kiste" && st && isHost() && v().phase === "prep") void refreshPool(false);
    },
    destroy() {
      closeKiste?.();
      clearInterval(tick);
      stopSpeaking();
      forceTheme(null);
    },
  };
});
