/**
 * „Imposter“ – Client-UI.
 *
 * Phasen (aus der View): setup → reveal → talk → vote → (guess) → (out → talk …) → done
 * Jeder sieht nur seine eigene Karte (gedrückt halten zum Aufdecken).
 * Die UI entscheidet nichts selbst – jeder Klick ist nur ein Wunsch an den Server.
 *
 * Bildschirme mit Eingabefeldern (Karte, Antwort, Tipp) werden nur beim Phasenwechsel
 * neu gebaut, damit Fokus und Aufdeck-Zustand bei Updates erhalten bleiben.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import {
  CUSTOM_CAT,
  MAX_ANSWER_LEN,
  MAX_CUSTOM_TEXT,
  MAX_GUESS_LEN,
  MODES,
  MODE_IDS,
  TIMER_MAX,
  TIMER_MIN,
  TIMER_STEP,
  customToText,
  fmtTime,
  jesterAllowed,
  maxImposters,
  parseCustomWords,
  type Role,
} from "./rules";
import { CATEGORY_NAMES } from "./words";
import type { Card, Move, View, VoteResult } from "./server";

const LOGO = `<svg viewBox="0 0 64 32" aria-hidden="true"><path d="M3 8c9-6 20-4 29 2 9-6 20-8 29-2 2 10-2 20-12 22-7 1-12-4-17-8-5 4-10 9-17 8C5 28 1 18 3 8z" fill="currentColor"/><ellipse cx="19" cy="15" rx="6" ry="3.6" fill="var(--imp-eye)"/><ellipse cx="45" cy="15" rx="6" ry="3.6" fill="var(--imp-eye)"/></svg>`;
const FINGER = `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 11v3a6 6 0 0 1-1 3.5"/><path d="M8.5 9.5a3.5 3.5 0 0 1 7 1.5v2a10 10 0 0 1-.8 4"/><path d="M6 13v-2a6 6 0 0 1 11-3.3"/><path d="M18.5 11v1.5a13 13 0 0 1-.6 4"/><path d="M5.6 16.5c.3-1 .4-2 .4-3"/></svg>`;
const RING_C = 2 * Math.PI * 52;

const CSS = `
.imp { display: grid; gap: var(--space-3); --imp-crew: var(--success); --imp-imp: var(--danger);
  --imp-jes: var(--warning); --imp-eye: var(--surface); }
.imp button { touch-action: manipulation; }
.imp-brand { display: flex; align-items: center; gap: var(--space-3); }
.imp-brand svg { width: 56px; height: 28px; color: var(--imp-imp); flex: none; }
.imp-brand h2 { margin: 0; font-size: 1.6rem; font-weight: 900; letter-spacing: .08em; line-height: 1; }
.imp-brand p { margin: var(--space-1) 0 0; }
.imp-sec { display: grid; gap: var(--space-3); }
.imp-sec > .label { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); }
.imp-modes { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.imp-mode { display: grid; gap: 2px; text-align: left; padding: var(--space-3); border-radius: var(--radius);
  border: 2px solid var(--border); background: var(--surface-2); color: var(--text); font: inherit; min-height: var(--tap); }
.imp-mode b { font-weight: 800; }
.imp-mode span { font-size: .78rem; color: var(--muted); }
.imp-mode[aria-pressed="true"] { border-color: var(--imp-imp); background: color-mix(in srgb, var(--imp-imp) 14%, var(--surface)); }
.imp-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: var(--tap); }
.imp-row + .imp-row { border-top: 1px solid var(--border); padding-top: var(--space-2); }
.imp-row .lbl { display: grid; min-width: 0; }
.imp-row .lbl small { color: var(--muted); font-size: .8rem; }
.imp-stepper { display: flex; align-items: center; gap: var(--space-1); flex: none; }
.imp-stepper output { min-width: 3.2rem; text-align: center; font-weight: 800; font-size: 1.15rem; font-variant-numeric: tabular-nums; }
.imp-stepper .btn { width: var(--tap); padding: 0; font-size: 1.3rem; }
.imp-toggle { position: relative; width: 54px; height: 32px; flex: none; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface-2); padding: 0; cursor: pointer; }
.imp-toggle::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%;
  background: var(--muted); transition: transform .2s; }
.imp-toggle[aria-checked="true"] { background: color-mix(in srgb, var(--imp-crew) 25%, var(--surface)); border-color: var(--imp-crew); }
.imp-toggle[aria-checked="true"]::after { transform: translateX(22px); background: var(--imp-crew); }
.imp-toggle.gold[aria-checked="true"] { background: color-mix(in srgb, var(--imp-jes) 25%, var(--surface)); border-color: var(--imp-jes); }
.imp-toggle.gold[aria-checked="true"]::after { background: var(--imp-jes); }
.imp-toggle:disabled { opacity: .4; cursor: default; }
.imp-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.imp-chips .chip { max-width: 100%; }
.imp-chips .chip[aria-pressed="true"] { background: color-mix(in srgb, var(--imp-crew) 18%, var(--surface)); border-color: var(--imp-crew); font-weight: 700; }
.imp-chips .chip.custom { border-style: dashed; }
.imp-chips .chip.custom[aria-pressed="true"] { border-style: solid; border-color: var(--imp-jes);
  background: color-mix(in srgb, var(--imp-jes) 18%, var(--surface)); }
.imp-links { display: flex; gap: var(--space-3); }
.imp-links button { border: 0; background: none; color: var(--accent); font: inherit; font-size: .8rem; font-weight: 700;
  text-transform: none; letter-spacing: 0; padding: var(--space-1); cursor: pointer; }
.imp-claim { background: var(--glass); }
.imp-sticky { position: sticky; bottom: calc(var(--space-2) + env(safe-area-inset-bottom)); z-index: 2; }
.imp-sticky .btn { width: 100%; }
.imp-textarea { width: 100%; min-height: 12rem; padding: var(--space-3); border-radius: var(--radius); border: 1px solid var(--border);
  background: var(--surface); color: var(--text); font: inherit; font-size: 1rem; line-height: 1.5; resize: vertical; }

/* ---------- Karte */
.imp-head { text-align: center; display: grid; gap: var(--space-1); }
.imp-head h2 { margin: 0; font-size: clamp(1.5rem, 7vw, 2.1rem); font-weight: 900; overflow-wrap: anywhere; }
.imp-stage { perspective: 1200px; display: flex; justify-content: center; }
.imp-card { position: relative; width: min(100%, 320px); aspect-ratio: 3 / 4; transform-style: preserve-3d;
  transition: transform .45s cubic-bezier(.2,.8,.2,1); user-select: none; -webkit-user-select: none;
  touch-action: none; -webkit-touch-callout: none; cursor: pointer; }
.imp-card.small { width: min(100%, 260px); aspect-ratio: 4 / 3; }
.imp-card.open { transform: rotateY(180deg); }
.imp-face { position: absolute; inset: 0; border-radius: var(--radius-lg); backface-visibility: hidden; -webkit-backface-visibility: hidden;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-3);
  padding: var(--space-4); text-align: center; border: 2px solid var(--border); box-shadow: var(--shadow); }
.imp-front { background: repeating-linear-gradient(135deg, transparent 0 14px, color-mix(in srgb, var(--text) 4%, transparent) 14px 28px), var(--surface); }
.imp-front svg:first-child { width: 88px; height: 44px; color: var(--imp-imp); }
.imp-card.small .imp-front svg:first-child { width: 60px; height: 30px; }
.imp-fp { width: 72px; height: 72px; border-radius: 50%; border: 2px solid var(--border); display: grid; place-items: center;
  color: var(--muted); animation: imp-pulse 2s ease-in-out infinite; }
.imp-card.small .imp-fp { display: none; }
@keyframes imp-pulse { 50% { box-shadow: 0 0 0 10px color-mix(in srgb, var(--imp-imp) 12%, transparent); border-color: var(--imp-imp); } }
.imp-front b { font-size: 1.1rem; }
.imp-back { transform: rotateY(180deg); background: var(--surface); --c: var(--imp-crew); border-color: var(--c);
  box-shadow: inset 0 0 60px color-mix(in srgb, var(--c) 22%, transparent), var(--shadow); }
.imp-back.imposter { --c: var(--imp-imp); }
.imp-back.jester { --c: var(--imp-jes); }
.imp-back .tag { font-size: .75rem; letter-spacing: .16em; text-transform: uppercase; font-weight: 800; color: var(--c); }
.imp-back .big { font-weight: 900; font-size: clamp(1.6rem, 8vw, 2.2rem); line-height: 1.1; overflow-wrap: anywhere; }
.imp-back.imposter .big, .imp-back.jester .big { color: var(--c); }
.imp-card.small .imp-back .big { font-size: 1.4rem; }
.imp-back .qtext { font-weight: 700; font-size: 1.1rem; line-height: 1.3; }
.imp-back .info { display: grid; gap: var(--space-1); width: 100%; }
.imp-back .info div { background: var(--surface-2); border-radius: var(--radius); padding: var(--space-2) var(--space-3); font-size: .9rem; }
.imp-card.small .imp-back .info { display: none; }
.imp-hint { text-align: center; margin: 0; min-height: 1.3em; }
.imp-dots { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; }
.imp-dots i { width: 9px; height: 9px; border-radius: 50%; background: var(--border); }
.imp-dots i.on { background: var(--imp-crew); }

/* ---------- Diskussion */
.imp-title { margin: 0; font-size: 1.5rem; font-weight: 900; text-align: center; }
.imp-starter { text-align: center; }
.imp-starter b { display: block; font-size: 1.6rem; font-weight: 900; overflow-wrap: anywhere; }
.imp-ring { position: relative; width: min(220px, 62vw); aspect-ratio: 1; margin: 0 auto; }
.imp-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.imp-ring circle { fill: none; stroke-width: 10; }
.imp-ring .bg { stroke: var(--surface-2); }
.imp-ring .fg { stroke: var(--imp-crew); stroke-linecap: round; transition: stroke-dashoffset .25s linear; }
.imp-ring.low .fg { stroke: var(--imp-imp); }
.imp-ring span { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 900;
  font-size: clamp(2.4rem, 12vw, 3.2rem); font-variant-numeric: tabular-nums; }
.imp-ring.paused span { opacity: .45; }
.imp-qa { display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) 0; border-top: 1px solid var(--border); }
.imp-qa b, .imp-qa span { overflow-wrap: anywhere; min-width: 0; }
.imp-qa span { text-align: right; font-weight: 700; }
.imp-qa.gone { opacity: .45; }
.imp-qa.gone b { text-decoration: line-through; }

/* ---------- Abstimmung */
.imp-votes { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.imp-vote { min-height: 60px; border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface);
  color: var(--text); font: inherit; font-weight: 800; padding: var(--space-2); overflow-wrap: anywhere; min-width: 0; cursor: pointer; }
.imp-vote[aria-pressed="true"] { border-color: var(--imp-imp); background: color-mix(in srgb, var(--imp-imp) 16%, var(--surface)); }
.imp-vote:disabled { opacity: .45; cursor: default; }
.imp-vote.nobody { grid-column: 1 / -1; border-style: dashed; color: var(--muted); }
.imp-vote.nobody[aria-pressed="true"] { color: var(--text); }
.imp-tally { display: grid; gap: var(--space-1); }
.imp-tally div { display: flex; justify-content: space-between; gap: var(--space-2); font-size: .9rem; }
.imp-tally div.top b { color: var(--imp-imp); }
.imp-tally small { color: var(--muted); text-align: right; }

/* ---------- Urteil & Auflösung */
.imp-verdict { border-radius: var(--radius-lg); padding: var(--space-5) var(--space-4); text-align: center; display: grid; gap: var(--space-2);
  border: 2px solid var(--c, var(--border)); background: color-mix(in srgb, var(--c, var(--surface)) 14%, var(--surface)); box-shadow: var(--shadow); }
.imp-verdict.crew { --c: var(--imp-crew); }
.imp-verdict.imposter { --c: var(--imp-imp); }
.imp-verdict.jester { --c: var(--imp-jes); }
.imp-verdict small { font-size: .75rem; letter-spacing: .16em; text-transform: uppercase; font-weight: 800; color: var(--muted); }
.imp-verdict h2 { margin: 0; font-size: clamp(1.5rem, 7vw, 2rem); font-weight: 900; color: var(--c, var(--text)); overflow-wrap: anywhere; }
.imp-verdict p { margin: 0; }
.imp-quote { font-size: 1.5rem; font-weight: 900; text-align: center; overflow-wrap: anywhere; }
.imp-secret { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; }
.imp-secret b { font-size: 1.2rem; font-weight: 900; overflow-wrap: anywhere; min-width: 0; }
.imp-secret.q b { font-size: 1rem; font-weight: 700; }
.imp-roles { display: grid; }
.imp-rrow { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) 0; border-top: 1px solid var(--border); }
.imp-rrow:first-child { border-top: 0; }
.imp-rrow .nm { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
.imp-rrow .nm small { display: block; font-weight: 500; color: var(--muted); }
.imp-pill { font-size: .7rem; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; padding: 3px 8px;
  border-radius: 999px; color: var(--c); background: color-mix(in srgb, var(--c) 16%, var(--surface)); }
.imp-pill.crew { --c: var(--imp-crew); } .imp-pill.imposter { --c: var(--imp-imp); } .imp-pill.jester { --c: var(--imp-jes); }
.imp-pts { width: 3rem; text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; }
.imp-pts small { display: block; color: var(--imp-crew); font-size: .7rem; }

@media (prefers-reduced-motion: reduce) {
  .imp-card, .imp-ring .fg, .imp-toggle::after { transition: none; }
  .imp-fp { animation: none; }
}
`;

type SettingsPatch = Extract<Move, { type: "settings" }>["patch"];

const ROLE_LABEL: Record<Role, string> = { crew: "Crew", imposter: "Imposter", jester: "Jester" };

function beep() {
  try {
    navigator.vibrate?.([300, 120, 300]);
  } catch {
    /* egal */
  }
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const a = new Ctx();
    [0, 0.35, 0.7].forEach((t) => {
      const o = a.createOscillator();
      const g = a.createGain();
      o.frequency.value = 880;
      o.connect(g);
      g.connect(a.destination);
      g.gain.setValueAtTime(0.25, a.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t + 0.3);
      o.start(a.currentTime + t);
      o.stop(a.currentTime + t + 0.3);
    });
    setTimeout(() => a.close(), 1500);
  } catch {
    /* kein Ton – auch gut */
  }
}

interface Screen {
  el: HTMLElement;
  update(s: GameUIState<View>): void;
  destroy?(): void;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("imposter", CSS);
  const container = h("div", { class: "imp" });
  root.append(container);

  let st: GameUIState<View> | null = null;
  let screen: Screen | null = null;
  let screenKey = "";
  let clockOffset = -Infinity;
  const serverNow = () => Date.now() + (Number.isFinite(clockOffset) ? clockOffset : 0);

  const nameOf = (id: string | null | undefined, players: PublicPlayer[] = st?.players ?? []) =>
    players.find((p) => p.id === id)?.name ?? "?";
  const isHost = () => !!st && st.view.hostId === st.you;
  const send = (m: Move) => api.sendMove(m);
  const svg = (markup: string) => {
    const d = h("span");
    d.innerHTML = markup;
    return d.firstElementChild as SVGElement;
  };

  // ================================================================ Bausteine

  function toggle(on: boolean, onClick: () => void, label: string, gold = false, disabled = false) {
    return h("button", {
      type: "button",
      class: `imp-toggle${gold ? " gold" : ""}`,
      role: "switch",
      "aria-checked": String(on),
      "aria-label": label,
      disabled: disabled || !isHost(),
      onclick: onClick,
    });
  }

  function row(title: string, sub: string, control: Node) {
    return h("div", { class: "imp-row" }, h("div", { class: "lbl" }, h("b", null, title), h("small", null, sub)), control);
  }

  /** Karte zum Gedrückthalten. `onSeen` beim ersten Aufdecken. */
  function makeCard(card: Card, small: boolean, onOpen?: () => void, onClose?: () => void) {
    const back = h("div", { class: "imp-face imp-back" });
    const info = (...lines: (string | Node)[]) => h("div", { class: "info" }, lines.map((l) => h("div", null, l)));
    const kv = (k: string, v: string) => h("span", null, h("span", { class: "muted" }, `${k}: `), v);
    switch (card.kind) {
      case "word":
        back.append(
          h("div", { class: "tag" }, "Dein Wort"),
          h("div", { class: "big" }, card.word),
          card.undercover
            ? info("Achtung: Einer hat vielleicht ein anderes Wort. Vielleicht du?")
            : info(kv("Kategorie", card.cat ?? "")),
        );
        break;
      case "question":
        back.append(
          h("div", { class: "tag" }, "Deine Frage"),
          h("div", { class: "qtext" }, card.question),
          info("Merk sie dir und tippe unten deine Antwort ein."),
        );
        break;
      case "imposter": {
        back.classList.add("imposter");
        const lines: (string | Node)[] = [];
        if (card.count === null) lines.push("Wie viele Imposter es gibt, weiß niemand.");
        else if (card.count > 1) lines.push(`Ihr seid ${card.count} Imposter. Wer der andere ist, weißt du nicht.`);
        if (card.cat) lines.push(kv("Kategorie", card.cat));
        if (card.hint) lines.push(kv("Hinweis", card.hint));
        if (!card.cat && !card.hint) lines.push("Keine Hilfe. Hör gut zu und bluff dich durch.");
        back.append(h("div", { class: "tag" }, "Du bist der"), h("div", { class: "big" }, "IMPOSTER"), info(...lines));
        break;
      }
      case "jester":
        back.classList.add("jester");
        back.append(
          h("div", { class: "tag" }, "Du bist der"),
          h("div", { class: "big" }, "JESTER"),
          info(
            card.word ? kv("Wort", card.word) : kv("Frage", card.question ?? ""),
            "Wirk verdächtig und lass dich rauswählen. Dann gewinnst du allein.",
          ),
        );
        break;
    }
    const front = h(
      "div",
      { class: "imp-face imp-front" },
      svg(LOGO.replace(/var\(--imp-eye\)/g, "var(--surface)")),
      small ? null : h("div", { class: "imp-fp" }, svg(FINGER)),
      h("b", null, small ? "Gedrückt halten: deine Karte" : "Gedrückt halten"),
      small ? null : h("span", { class: "muted small" }, "Nur du schaust hin. Loslassen verdeckt die Karte wieder."),
    );
    const el = h(
      "div",
      {
        class: `imp-card${small ? " small" : ""}`,
        tabindex: "0",
        role: "button",
        "aria-label": "Gedrückt halten, um deine Rolle zu sehen",
      },
      front,
      back,
    );
    const open = (e?: Event) => {
      e?.preventDefault();
      el.classList.add("open");
      onOpen?.();
    };
    const close = () => {
      if (!el.classList.contains("open")) return;
      el.classList.remove("open");
      onClose?.();
    };
    el.addEventListener("pointerdown", open);
    for (const t of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(t, close);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) open(e);
    });
    el.addEventListener("keyup", (e) => {
      if (e.key === " " || e.key === "Enter") close();
    });
    return h("div", { class: "imp-stage" }, el);
  }

  function tallyEl(v: VoteResult) {
    const best = v.tally[0]?.voters.length ?? 0;
    return h(
      "div",
      { class: "imp-tally" },
      v.tally.map((r) =>
        h(
          "div",
          { class: r.voters.length === best ? "top" : "" },
          h("b", null, r.target === null ? "Niemand" : nameOf(r.target)),
          h(
            "small",
            null,
            `${r.voters.length} ${r.voters.length === 1 ? "Stimme" : "Stimmen"} · ${r.voters.map((id) => nameOf(id)).join(", ")}`,
          ),
        ),
      ),
      v.byLot ? h("p", { class: "muted small" }, "🎲 Wieder Gleichstand – das Los hat entschieden.") : null,
    );
  }

  /** Mini-Karte zum erneuten Nachschauen (Diskussion, Abstimmung) */
  function peek() {
    const card = st?.view.card;
    return card ? h("div", { class: "card stack" }, makeCard(card, true)) : null;
  }

  function lineup(v: View) {
    const n = v.alive.length;
    return h(
      "p",
      { class: "muted center small" },
      `Noch im Spiel: ${n} Spieler · ${v.impAlive === null ? "?" : v.impAlive} Imposter${v.jesterAlive ? " · 1 Jester" : ""}`,
    );
  }

  // ================================================================ Vorbereitung

  function openCustomEditor(words: { w: string; h: string }[]) {
    const ta = h("textarea", {
      class: "imp-textarea",
      maxlength: String(MAX_CUSTOM_TEXT),
      placeholder: "Pizza = Italien\nSushi = Reis\nOnkel Heinz",
    });
    ta.value = customToText(words);
    const count = h("p", { class: "muted small" });
    const upd = () => (count.textContent = `${parseCustomWords(ta.value).length} Wörter`);
    ta.addEventListener("input", upd);
    upd();
    const close = modal(
      h(
        "div",
        { class: "card stack" },
        h("p", { class: "h2" }, "Eigene Wörter"),
        h(
          "p",
          { class: "muted small" },
          "Eins pro Zeile oder mit Komma getrennt. Hinweis für den Imposter optional mit „=“. Ideal für Insider und Namen aus eurer Runde. Nur du siehst die Liste.",
        ),
        ta,
        count,
        h(
          "div",
          { class: "btn-row" },
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
          h(
            "button",
            {
              class: "btn btn-primary",
              type: "button",
              onclick: () => {
                send({ type: "custom", text: ta.value });
                close();
              },
            },
            "Speichern",
          ),
        ),
      ),
    );
    setTimeout(() => ta.focus(), 50);
  }

  function setupScreen(): Screen {
    const el = h("div", { class: "imp" });
    return {
      el,
      update(s) {
        const v = s.view;
        const set = v.settings;
        const host = isHost();
        const n = s.players.length;
        const patch = (p: SettingsPatch) => send({ type: "settings", patch: p });
        const maxImp = maxImposters(n, set.jester && jesterAllowed(n));
        const imps = Math.min(set.imposters, maxImp);
        const m = set.mode;
        const wordModes = m !== "fragen";
        const helpers = m === "klassisch" || m === "chaos";

        const modes = h(
          "div",
          { class: "imp-modes" },
          MODE_IDS.map((id) =>
            h(
              "button",
              {
                type: "button",
                class: "imp-mode",
                "aria-pressed": String(m === id),
                disabled: !host,
                onclick: () => patch({ mode: id }),
              },
              h("b", null, MODES[id].name),
              h("span", null, MODES[id].desc),
            ),
          ),
        );

        const stepper = (val: string, minus: () => void, plus: () => void, minDis: boolean, maxDis: boolean, what: string) =>
          h(
            "div",
            { class: "imp-stepper" },
            h("button", { class: "btn", type: "button", "aria-label": `${what} weniger`, disabled: !host || minDis, onclick: minus }, "−"),
            h("output", null, val),
            h("button", { class: "btn", type: "button", "aria-label": `${what} mehr`, disabled: !host || maxDis, onclick: plus }, "+"),
          );

        const roles = h(
          "div",
          { class: "card imp-sec" },
          h("p", { class: "label" }, "Rollen"),
          m === "chaos"
            ? row("Imposter", "Zufällig – von keinem bis fast alle", h("span"))
            : row(
                "Imposter",
                imps > 1 ? "Wissen nicht, wer der andere ist" : m === "undercover" ? "Hat ein ähnliches Wort" : "Kennt das Wort nicht",
                stepper(
                  String(imps),
                  () => patch({ imposters: imps - 1 }),
                  () => patch({ imposters: imps + 1 }),
                  imps <= 1,
                  imps >= maxImp,
                  "Imposter",
                ),
              ),
          row(
            "Jester",
            jesterAllowed(n) ? "Gewinnt, wenn er rausgewählt wird" : "Ab 4 Spielern möglich",
            toggle(set.jester && jesterAllowed(n), () => patch({ jester: !set.jester }), "Jester", true, !jesterAllowed(n)),
          ),
        );

        const help = h(
          "div",
          { class: "card imp-sec" },
          h("p", { class: "label" }, "Hilfen für den Imposter"),
          helpers
            ? row("Kategorie anzeigen", "Imposter sieht, aus welcher Kategorie das Wort ist", toggle(set.showCat, () => patch({ showCat: !set.showCat }), "Kategorie anzeigen"))
            : null,
          helpers ? row("Hinweis anzeigen", "Ein vager Tipp zum Wort", toggle(set.hint, () => patch({ hint: !set.hint }), "Hinweis anzeigen")) : null,
          row(
            "Letzte Chance",
            m === "fragen" ? "Enttarnter Imposter darf die Frage der anderen raten" : "Enttarnter Imposter darf das Wort raten",
            toggle(set.lastChance, () => patch({ lastChance: !set.lastChance }), "Letzte Chance"),
          ),
        );

        const timer = h(
          "div",
          { class: "card imp-sec" },
          h("p", { class: "label" }, "Timer"),
          row(
            "Diskussionszeit",
            set.timerOn ? "Danach wird automatisch abgestimmt" : "Aus – der Host startet die Abstimmung",
            toggle(set.timerOn, () => patch({ timerOn: !set.timerOn }), "Timer an"),
          ),
          set.timerOn
            ? row(
                "Dauer",
                "In 30-Sekunden-Schritten",
                stepper(
                  fmtTime(set.timer),
                  () => patch({ timer: set.timer - TIMER_STEP }),
                  () => patch({ timer: set.timer + TIMER_STEP }),
                  set.timer <= TIMER_MIN,
                  set.timer >= TIMER_MAX,
                  "Zeit",
                ),
              )
            : null,
        );

        const toggleCat = (c: string) =>
          patch({ cats: set.cats.includes(c) ? set.cats.filter((x) => x !== c) : [...set.cats, c] });
        const cats = wordModes
          ? h(
              "div",
              { class: "card imp-sec" },
              h(
                "div",
                { class: "label" },
                h("span", null, `Kategorien · ${set.cats.length}`),
                host
                  ? h(
                      "span",
                      { class: "imp-links" },
                      h(
                        "button",
                        {
                          type: "button",
                          onclick: () => patch({ cats: [...CATEGORY_NAMES, ...(set.customCount ? [CUSTOM_CAT] : [])] }),
                        },
                        "Alle",
                      ),
                      h("button", { type: "button", onclick: () => patch({ cats: [] }) }, "Keine"),
                    )
                  : null,
              ),
              h(
                "div",
                { class: "imp-chips" },
                CATEGORY_NAMES.map((c) =>
                  h(
                    "button",
                    { type: "button", class: "chip", "aria-pressed": String(set.cats.includes(c)), disabled: !host, onclick: () => toggleCat(c) },
                    c,
                  ),
                ),
                set.customCount
                  ? h(
                      "button",
                      {
                        type: "button",
                        class: "chip custom",
                        "aria-pressed": String(set.cats.includes(CUSTOM_CAT)),
                        disabled: !host,
                        onclick: () => toggleCat(CUSTOM_CAT),
                      },
                      `${CUSTOM_CAT} · ${set.customCount}`,
                    )
                  : null,
              ),
              host
                ? h(
                    "button",
                    { class: "btn btn-ghost", type: "button", onclick: () => openCustomEditor(set.custom ?? []) },
                    set.customCount ? "✏️ Eigene Wörter bearbeiten" : "+ Eigene Wörter",
                  )
                : null,
            )
          : null;

        const scored = s.players.filter((p) => (v.scores[p.id] ?? 0) > 0);
        const scores = scored.length
          ? h(
              "div",
              { class: "card imp-sec" },
              h("p", { class: "label" }, "Punkte"),
              h(
                "div",
                { class: "imp-chips" },
                [...s.players]
                  .sort((a, b) => (v.scores[b.id] ?? 0) - (v.scores[a.id] ?? 0))
                  .map((p) => h("span", { class: "chip" }, `${p.name} · ${v.scores[p.id] ?? 0}`)),
              ),
            )
          : null;

        replace(
          el,
          h(
            "div",
            { class: "card stack" },
            h(
              "div",
              { class: "imp-brand" },
              svg(LOGO),
              h(
                "div",
                null,
                h("h2", null, "IMPOSTER"),
                h("p", { class: "muted small" }, `${n} Spieler · jeder sieht seine Rolle auf dem eigenen Handy`),
              ),
            ),
            host ? null : h("p", { class: "muted small" }, "Der Host stellt ein und startet die Runde."),
          ),
          h("div", { class: "card imp-sec" }, h("p", { class: "label" }, "Modus"), modes, h("p", { class: "muted small" }, MODES[m].note)),
          roles,
          help,
          timer,
          cats,
          scores,
          host
            ? h(
                "div",
                { class: "imp-sticky" },
                h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => send({ type: "start" }) }, "Karten verteilen"),
              )
            : h("p", { class: "muted center" }, `Warte auf ${nameOf(v.hostId)} …`),
        );
      },
    };
  }

  // ================================================================ Karte ansehen

  function revealScreen(s0: GameUIState<View>): Screen {
    const v0 = s0.view;
    const fragen = v0.mode === "fragen";
    let seen = false;
    const hint = h("p", { class: "muted imp-hint" }, "Halte die Karte, um deine Rolle zu sehen");
    const answer = h("input", {
      class: "input",
      maxlength: String(MAX_ANSWER_LEN),
      placeholder: "Deine Antwort",
      autocomplete: "off",
      "aria-label": "Deine Antwort",
    });
    const ansBox = h("div", { hidden: true }, answer);
    const readyBtn = h("button", { class: "btn btn-primary btn-lg", type: "button", disabled: true }, "Verstanden – bereit");
    const canReady = () => seen && (!fragen || answer.value.trim().length > 0);
    answer.addEventListener("input", () => (readyBtn.disabled = !canReady() || iAmReady()));
    answer.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && canReady()) readyBtn.click();
    });
    const iAmReady = () => !!st && st.view.ready.includes(st.you);
    readyBtn.addEventListener("click", () => {
      if (!canReady()) return;
      send(fragen ? { type: "ready", answer: answer.value.trim() } : { type: "ready" });
    });
    const card = v0.card
      ? makeCard(
          v0.card,
          false,
          () => {
            seen = true;
            if (fragen) ansBox.hidden = false;
            readyBtn.disabled = !canReady() || iAmReady();
            hint.textContent = "Loslassen zum Verdecken";
          },
          () => {
            hint.textContent = fragen ? "Tippe deine Antwort ein, dann bereit." : "Karte verdeckt. Merk dir alles!";
          },
        )
      : h("p", { class: "muted center" }, "Du schaust zu.");
    const dots = h("div", { class: "imp-dots" });
    const status = h("div", { class: "stack" });
    const el = h(
      "div",
      { class: "imp" },
      h("div", { class: "imp-head" }, h("span", { class: "label" }, "Deine geheime Rolle"), h("h2", null, nameOf(s0.you))),
      card,
      hint,
      ansBox,
      readyBtn,
      h("div", { class: "card stack" }, dots, status),
    );
    return {
      el,
      update(s) {
        const v = s.view;
        const mine = v.ready.includes(s.you);
        readyBtn.disabled = mine || !canReady();
        readyBtn.textContent = mine ? "✓ Bereit" : "Verstanden – bereit";
        answer.disabled = mine;
        replace(
          dots,
          s.players.map((p) => h("i", { class: v.ready.includes(p.id) ? "on" : "", title: p.name })),
        );
        const waiting = s.players.filter((p) => !v.ready.includes(p.id));
        replace(
          status,
          h("p", { class: "center small" }, `${v.ready.length} von ${s.players.length} bereit`),
          waiting.length
            ? h(
                "p",
                { class: "muted center small" },
                `Warte auf: ${waiting.map((p) => p.name + (p.connected ? "" : " (offline)")).join(", ")}`,
              )
            : null,
          isHost() && waiting.length
            ? h(
                "button",
                { class: "btn btn-ghost btn-small", type: "button", onclick: () => send({ type: "forceTalk" }) },
                "Nicht mehr warten – Diskussion starten",
              )
            : null,
        );
      },
    };
  }

  // ================================================================ Diskussion

  function talkScreen(s0: GameUIState<View>): Screen {
    const fg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const ringSvg = svg(`<svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/></svg>`);
    fg.setAttribute("class", "fg");
    fg.setAttribute("cx", "60");
    fg.setAttribute("cy", "60");
    fg.setAttribute("r", "52");
    fg.style.strokeDasharray = String(RING_C);
    ringSvg.append(fg);
    const ringTime = h("span");
    const ring = h("div", { class: "imp-ring" }, ringSvg, ringTime);
    const ctrl = h("div", { class: "btn-row" });
    const top = h("div", { class: "stack" });
    const bottom = h("div", { class: "stack" });
    const el = h("div", { class: "imp" }, top, h("div", { class: "card stack" }, ring, ctrl), bottom, peek());
    let int = 0;
    const tick = () => {
      const t = st?.view.timer;
      if (!t) return;
      const leftMs = t.left ?? Math.max(0, (t.endsAt ?? 0) - serverNow());
      const sec = Math.ceil(leftMs / 1000);
      fg.style.strokeDashoffset = String(RING_C * (1 - Math.min(1, leftMs / Math.max(1, t.total))));
      ring.classList.toggle("low", sec <= 10);
      ring.classList.toggle("paused", t.left !== null);
      ringTime.textContent = fmtTime(sec);
    };
    int = window.setInterval(tick, 250);
    void s0;
    return {
      el,
      update(s) {
        const v = s.view;
        const host = isHost();
        const out = !v.alive.includes(s.you);
        replace(
          top,
          h("p", { class: "imp-title" }, `Diskussion · Runde ${v.round}`),
          v.qa
            ? h(
                "div",
                { class: "card stack" },
                h("p", { class: "label" }, "Die Frage war"),
                h("p", { class: "h2" }, v.qa.question),
                h(
                  "div",
                  null,
                  v.qa.answers.map((a) =>
                    h(
                      "div",
                      { class: `imp-qa${v.out.some((o) => o.id === a.id) ? " gone" : ""}` },
                      h("b", null, nameOf(a.id)),
                      h("span", null, a.text || "–"),
                    ),
                  ),
                ),
              )
            : h(
                "div",
                { class: "card imp-starter" },
                h("span", { class: "label" }, "Beginnt"),
                h("b", null, v.starter === s.you ? "Du!" : nameOf(v.starter)),
                h("p", { class: "muted small" }, "Reihum nennt jeder einen Begriff dazu."),
              ),
          lineup(v),
          out ? h("p", { class: "center" }, "Du bist raus – schau zu und rätsel mit 👀") : null,
        );
        ring.hidden = !v.timer;
        replace(
          ctrl,
          !v.timer ? h("p", { class: "muted center small" }, "Kein Timer. Diskutiert, bis ihr abstimmen wollt.") : null,
          v.timer && host
            ? h(
                "button",
                { class: "btn btn-small", type: "button", onclick: () => send({ type: v.timer!.left !== null ? "resume" : "pause" }) },
                v.timer.left !== null ? "▶ Weiter" : "⏸ Pause",
              )
            : null,
          v.timer && host ? h("button", { class: "btn btn-small", type: "button", onclick: () => send({ type: "addTime" }) }, "+30 s") : null,
        );
        replace(
          bottom,
          host
            ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => send({ type: "toVote" }) }, "Zur Abstimmung")
            : h("p", { class: "muted center small" }, v.timer ? "Wenn die Zeit um ist, wird abgestimmt." : `${nameOf(v.hostId)} startet die Abstimmung.`),
          v.mode !== "undercover" && !out
            ? h(
                "button",
                {
                  class: "btn imp-claim",
                  type: "button",
                  onclick: () => {
                    const card = st?.view.card;
                    if (card?.kind !== "imposter") return send({ type: "claim" }); // Server sagt höflich nein
                    const close = modal(
                      h(
                        "div",
                        { class: "card stack" },
                        h("p", { class: "h2" }, "Wirklich raten?"),
                        h("p", null, "Du gibst dich als Imposter zu erkennen. Richtig geraten: Sieg. Falsch: Du bist raus."),
                        h(
                          "div",
                          { class: "btn-row" },
                          h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
                          h(
                            "button",
                            {
                              class: "btn btn-primary",
                              type: "button",
                              onclick: () => {
                                close();
                                send({ type: "claim" });
                              },
                            },
                            "Ich rate!",
                          ),
                        ),
                      ),
                    );
                  },
                },
                "🕵️ Ich bin Imposter und will raten",
              )
            : null,
        );
        tick();
      },
      destroy() {
        clearInterval(int);
      },
    };
  }

  // ================================================================ Abstimmung

  function voteScreen(): Screen {
    const el = h("div", { class: "imp" });
    return {
      el,
      update(s) {
        const v = s.view;
        const vote = v.vote!;
        const out = !v.alive.includes(s.you);
        const host = isHost();
        const mine = vote.mine;
        const btn = (target: string | null, label: string, extra = "") =>
          h(
            "button",
            {
              type: "button",
              class: `imp-vote${extra}`,
              "aria-pressed": String(mine !== undefined && mine === target),
              disabled: out || target === s.you,
              onclick: () => send({ type: "vote", target }),
            },
            label,
          );
        replace(
          el,
          h(
            "div",
            { class: "center stack" },
            h("p", { class: "imp-title" }, vote.runoff ? "Stichwahl!" : "Wer fliegt raus?"),
            h(
              "p",
              { class: "muted" },
              out
                ? "Du bist raus und schaust zu."
                : vote.runoff
                  ? "Gleichstand – wählt nochmal zwischen diesen."
                  : "Geheime Abstimmung: Tippe an, wen du für den Imposter hältst. Du kannst bis zum Schluss umentscheiden.",
            ),
          ),
          vote.runoff && v.lastVote ? h("div", { class: "card stack" }, h("p", { class: "label" }, "Erste Runde"), tallyEl(v.lastVote)) : null,
          h(
            "div",
            { class: "imp-votes" },
            vote.candidates.map((id) => btn(id, id === s.you ? `${nameOf(id)} (du)` : nameOf(id))),
            vote.nobody ? btn(null, "Niemand – es gibt keinen Imposter", " nobody") : null,
          ),
          h(
            "div",
            { class: "card stack" },
            h("p", { class: "center" }, `${vote.voted.length} von ${v.alive.length} haben abgestimmt`),
            h(
              "div",
              { class: "imp-dots" },
              v.alive.map((id) => h("i", { class: vote.voted.includes(id) ? "on" : "", title: nameOf(id) })),
            ),
            host
              ? h(
                  "button",
                  { class: "btn btn-ghost btn-small", type: "button", disabled: vote.voted.length === 0, onclick: () => send({ type: "endVote" }) },
                  "Abstimmung jetzt auswerten",
                )
              : null,
          ),
          peek(),
        );
      },
    };
  }

  // ================================================================ Raten

  function guessScreen(s0: GameUIState<View>): Screen {
    const input = h("input", {
      class: "input",
      maxlength: String(MAX_GUESS_LEN),
      placeholder: s0.view.mode === "fragen" ? "Die Frage der anderen …" : "Das geheime Wort …",
      autocomplete: "off",
      "aria-label": "Dein Tipp",
    });
    const go = () => {
      const text = input.value.trim();
      if (text) send({ type: "guess", text });
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && go());
    const guessBtn = h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: go }, "Raten");
    const myInput = h("div", { class: "card stack" }, h("p", { class: "label" }, "Dein Tipp"), input, guessBtn);
    const box = h("div", { class: "stack" });
    const el = h("div", { class: "imp" }, box);
    let focused = false;
    return {
      el,
      update(s) {
        const v = s.view;
        const g = v.guess!;
        const me = g.by === s.you;
        const target = v.mode === "fragen" ? "die Frage der anderen" : v.mode === "undercover" ? "das Wort der anderen" : "das geheime Wort";
        const name = me ? "Du" : nameOf(g.by);
        const verdict = h(
          "div",
          { class: "imp-verdict imposter" },
          h("small", null, g.claimed ? "Imposter meldet sich" : "Enttarnt"),
          h("h2", null, me ? "Du bist dran!" : nameOf(g.by)),
          h(
            "p",
            null,
            g.claimed
              ? `${name} ${me ? "bist" : "ist"} ein Imposter und ${me ? "willst" : "will"} ${target} raten. Richtig: Sieg für die Imposter. Falsch: raus.`
              : `${name} ${me ? "warst" : "war"} ein Imposter. Letzte Chance: Wird ${target} erraten, gewinnen die Imposter trotzdem.`,
          ),
        );
        let body: (Node | null)[];
        if (g.text === null) {
          body = me
            ? [myInput]
            : [
                h("p", { class: "center muted" }, `${nameOf(g.by)} überlegt …`),
                isHost()
                  ? h(
                      "button",
                      { class: "btn btn-ghost btn-small", type: "button", onclick: () => send({ type: "skipGuess" }) },
                      "Überspringen (zählt als falsch)",
                    )
                  : null,
              ];
        } else {
          body = [
            h(
              "div",
              { class: "card stack" },
              h("p", { class: "label center" }, me ? "Dein Tipp" : `Tipp von ${nameOf(g.by)}`),
              h("p", { class: "imp-quote" }, `„${g.text}“`),
              g.canJudge
                ? h("p", { class: "muted small center" }, `Stimmt das mit ${target === "das geheime Wort" ? "eurem Wort" : target} überein? Einer von euch entscheidet.`)
                : h("p", { class: "muted small center" }, "Die anderen entscheiden, ob das stimmt …"),
              g.canJudge
                ? h(
                    "div",
                    { class: "btn-row" },
                    h("button", { class: "btn", type: "button", onclick: () => send({ type: "judge", correct: false }) }, "✗ Falsch"),
                    h("button", { class: "btn btn-primary", type: "button", onclick: () => send({ type: "judge", correct: true }) }, "✓ Richtig!"),
                  )
                : null,
            ),
          ];
        }
        replace(box, verdict, v.lastVote && !g.claimed ? h("div", { class: "card stack" }, h("p", { class: "label" }, "Abstimmung"), tallyEl(v.lastVote)) : null, ...body);
        if (me && g.text === null && !focused) {
          focused = true;
          setTimeout(() => input.focus(), 50);
        }
      },
    };
  }

  // ================================================================ Raus

  function outScreen(): Screen {
    const el = h("div", { class: "imp" });
    return {
      el,
      update(s) {
        const v = s.view;
        const e = v.elim!;
        const chaos = v.mode === "chaos";
        const ai = v.impAlive ?? 0;
        const txt = e.imposter
          ? `war ein Imposter${e.wrongGuess ? " und hat falsch geraten" : ""}. ${chaos ? "Ob noch weitere dabei sind, wisst ihr nicht." : `Noch ${ai} Imposter im Spiel.`}`
          : chaos
            ? "war kein Imposter. Ob überhaupt einer dabei ist, wisst ihr nicht."
            : `war unschuldig. ${ai === 1 ? "Der Imposter ist" : `${ai} Imposter sind`} noch unter euch.`;
        replace(
          el,
          h(
            "div",
            { class: `imp-verdict${e.imposter ? " imposter" : ""}` },
            h("small", null, `Runde ${v.round} · Rausgewählt`),
            h("h2", null, e.id === s.you ? "Du bist raus" : `${nameOf(e.id)} ist raus`),
            h("p", null, `${e.id === s.you ? "Du" : nameOf(e.id)} ${txt}`),
          ),
          v.lastVote ? h("div", { class: "card stack" }, h("p", { class: "label" }, "Abstimmung"), tallyEl(v.lastVote)) : null,
          h(
            "div",
            { class: "card stack" },
            h("p", { class: "label" }, `Noch im Spiel · ${v.alive.length}`),
            h("div", { class: "imp-chips" }, v.alive.map((id) => h("span", { class: "chip" }, nameOf(id)))),
          ),
          isHost()
            ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => send({ type: "next" }) }, `Weiter zu Runde ${v.round + 1}`)
            : h("p", { class: "muted center" }, `${nameOf(v.hostId)} startet die nächste Runde.`),
        );
      },
    };
  }

  // ================================================================ Auflösung

  function doneScreen(): Screen {
    const el = h("div", { class: "imp" });
    return {
      el,
      update(s) {
        const v = s.view;
        const f = v.final;
        if (!f) return;
        const small: Record<string, string> = {
          crew: "Sieg für die Crew",
          imposter: "Sieg für die Imposter",
          jester: "Solo-Sieg",
          none: "Unentschieden",
        };
        const sr = (label: string, val: string, q = false) =>
          h("div", { class: `imp-secret${q ? " q" : ""}` }, h("b", null, val), h("span", { class: "label" }, label));
        const secret =
          v.mode === "fragen"
            ? [sr("Crew", f.q, true), sr("Imposter", f.iq, true)]
            : v.mode === "undercover"
              ? [sr("Crew", f.word), sr("Imposter", f.iword)]
              : [sr(f.cat, f.word)];
        const outRound = (id: string) => v.out.find((o) => o.id === id)?.round;
        replace(
          el,
          h(
            "div",
            { class: `imp-verdict ${f.winner === "none" ? "" : f.winner}` },
            h("small", null, small[f.winner]),
            h("h2", null, f.title),
            h("p", null, f.text),
          ),
          h(
            "div",
            { class: "card stack" },
            h("p", { class: "label" }, v.mode === "fragen" ? "Die Fragen" : v.mode === "undercover" ? "Die Wörter" : "Das geheime Wort"),
            secret,
          ),
          h(
            "div",
            { class: "card stack" },
            h("p", { class: "label" }, "Rollen & Punkte"),
            h(
              "div",
              { class: "imp-roles" },
              f.roles.map(({ id, role }) => {
                const g = v.gained[id] ?? 0;
                const ans = f.answers.find((a) => a.id === id)?.text;
                const r = outRound(id);
                return h(
                  "div",
                  { class: "imp-rrow" },
                  h(
                    "span",
                    { class: "nm" },
                    nameOf(id) + (id === s.you ? " (du)" : ""),
                    r ? h("small", null, `raus in Runde ${r}`) : null,
                    v.mode === "fragen" && ans ? h("small", null, `„${ans}“`) : null,
                  ),
                  h("span", { class: `imp-pill ${role}` }, ROLE_LABEL[role]),
                  h("span", { class: "imp-pts" }, String(v.scores[id] ?? 0), g ? h("small", null, `+${g}`) : null),
                );
              }),
            ),
          ),
          v.lastVote ? h("div", { class: "card stack" }, h("p", { class: "label" }, "Letzte Abstimmung"), tallyEl(v.lastVote)) : null,
        );
      },
    };
  }

  // ================================================================ Rahmen

  return {
    update(s) {
      const prev = st?.view;
      st = s;
      const v = s.view;
      clockOffset = Math.max(clockOffset, v.serverNow - Date.now());
      const key = `${v.phase}:${v.round}:${v.vote?.runoff ?? ""}:${v.guess?.by ?? ""}`;
      if (key !== screenKey) {
        // Diskussionszeit abgelaufen → Signal
        const t = prev?.phase === "talk" ? prev.timer : null;
        if (t?.endsAt && v.phase === "vote" && t.endsAt <= v.serverNow + 1500) beep();
        screen?.destroy?.();
        screenKey = key;
        screen =
          v.phase === "setup"
            ? setupScreen()
            : v.phase === "reveal"
              ? revealScreen(s)
              : v.phase === "talk"
                ? talkScreen(s)
                : v.phase === "vote"
                  ? voteScreen()
                  : v.phase === "guess"
                    ? guessScreen(s)
                    : v.phase === "out"
                      ? outScreen()
                      : doneScreen();
        replace(container, screen.el);
        window.scrollTo({ top: 0 });
      }
      screen!.update(s);
    },
    destroy() {
      screen?.destroy?.();
    },
  };
});
