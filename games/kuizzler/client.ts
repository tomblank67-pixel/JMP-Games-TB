/**
 * „Kuizzler“ – Client-UI.
 *
 * Bekommt nur die eigene Sicht (View) und schickt Züge. Keine Regeln hier –
 * der Server prüft alles und kennt als Einziger die Lösungen.
 *
 * Bildschirme: Vorbereitung → (Übergabe →) Fragen → Warten → Auswertung (Balken) → Endstand
 */
import { defineClient } from "../client-types";
import { confetti, h, injectStyle, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import type { Contestant, ContestantInfo, Move, RevealRound, View } from "./server";
import {
  CATEGORIES,
  MAX_CONTESTANTS,
  MAX_NAME_LENGTH,
  MAX_PER_DEVICE,
  TIME_OPTIONS,
  snapEstimate,
  type Answer,
  type PublicQuestion,
  type SolvedQuestion,
} from "./rules";
import { MASCOT_CSS, mascot, setMood, type Mood } from "./client-mascot";

const CSS = `
.kuizzler { display: grid; gap: var(--space-4); }
.kuizzler-hero { display: flex; align-items: center; gap: var(--space-3); }
.kuizzler-bubble {
  flex: 1; background: var(--surface); color: var(--text); border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-4); font-weight: 700; box-shadow: var(--shadow); position: relative; line-height: 1.35;
}
.kuizzler-bubble::before {
  content: ""; position: absolute; left: -7px; top: 50%; width: 14px; height: 14px; background: var(--surface);
  transform: translateY(-50%) rotate(45deg); border-radius: 3px;
}
.kuizzler-row { display: flex; gap: var(--space-2); align-items: center; }
.kuizzler-row .input { flex: 1; min-width: 0; }
.kuizzler-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.kuizzler-chip {
  min-height: 40px; padding: 0 var(--space-3); border-radius: 999px; border: 2px solid var(--border);
  background: var(--surface-2); color: var(--text); font: inherit; font-weight: 700; font-size: .9rem;
  touch-action: manipulation; cursor: pointer;
}
.kuizzler-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.kuizzler-chip:disabled { cursor: default; opacity: .9; }
.kuizzler-who { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.kuizzler-tag {
  --kz-c: var(--fun-5);
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: color-mix(in srgb, var(--kz-c) 22%, var(--surface)); color: var(--text); font-weight: 700; font-size: .9rem;
}
.kuizzler-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--kz-c); flex-shrink: 0; }
.kuizzler-dots { display: flex; gap: 5px; justify-content: center; }
.kuizzler-dots i { width: 20px; height: 8px; border-radius: 8px; background: var(--surface-2); }
.kuizzler-dots i.done { background: var(--accent); }
.kuizzler-dots i.now { background: var(--fun-3); }
.kuizzler-qhead { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.kuizzler-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.kuizzler-q { font-size: 1.25rem; font-weight: 800; line-height: 1.3; margin: 0; }
.kuizzler-options { display: grid; gap: var(--space-2); }
.kuizzler-option {
  display: flex; align-items: center; gap: var(--space-3); min-height: 56px; padding: var(--space-2) var(--space-3);
  border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface); color: var(--text);
  font: inherit; font-weight: 700; font-size: 1.05rem; text-align: left; touch-action: manipulation; cursor: pointer;
  transition: transform .1s;
}
.kuizzler-option:active { transform: scale(.98); }
.kuizzler-option b {
  width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
  background: var(--surface-2); color: var(--accent);
}
.kuizzler-option.locked { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.kuizzler-option.locked b { background: var(--surface); }
.kuizzler-option.dim { opacity: .45; }
.kuizzler-option:disabled { cursor: default; }
.kuizzler-est { display: grid; gap: var(--space-3); }
.kuizzler-est-value { display: flex; align-items: baseline; justify-content: center; gap: var(--space-2); }
.kuizzler-est-value input {
  width: 9ch; max-width: 100%; text-align: center; font: inherit; font-size: 2rem; font-weight: 900; color: var(--accent);
  border: none; border-bottom: 3px dashed var(--border); background: transparent; padding: 2px;
}
.kuizzler-est-value span { font-weight: 800; color: var(--muted); }
.kuizzler-slider-row { display: grid; grid-template-columns: var(--tap) 1fr var(--tap); gap: var(--space-2); align-items: center; }
.kuizzler-round {
  width: var(--tap); height: var(--tap); border-radius: 50%; border: none; background: var(--surface-2); color: var(--accent);
  font-size: 1.5rem; font-weight: 900; touch-action: manipulation; cursor: pointer;
}
.kuizzler-slider { width: 100%; accent-color: var(--accent); height: 32px; }
.kuizzler-range { display: flex; justify-content: space-between; font-size: .8rem; color: var(--muted); font-weight: 700; margin-top: -8px; }
.kuizzler-timer { position: relative; width: 52px; height: 52px; flex-shrink: 0; }
.kuizzler-timer svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.kuizzler-timer circle { fill: none; stroke-width: 5; }
.kuizzler-timer .bg { stroke: var(--surface-2); fill: var(--surface); }
.kuizzler-timer .fg { stroke: var(--success); stroke-linecap: round; transition: stroke-dashoffset .2s linear; }
.kuizzler-timer[data-u="warn"] .fg { stroke: var(--warning); }
.kuizzler-timer[data-u="crit"] .fg { stroke: var(--danger); }
.kuizzler-timer span { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 900; }
.kuizzler-timer[data-u="crit"] { animation: kuizzler-pulse .5s ease-in-out infinite; }
.kuizzler-progress { display: grid; gap: var(--space-2); }
.kuizzler-prow { display: grid; grid-template-columns: minmax(0, 7rem) 1fr auto; gap: var(--space-2); align-items: center; font-size: .9rem; }
.kuizzler-prow > span:first-child { display: flex; align-items: center; gap: 6px; font-weight: 700; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.kuizzler-pbar { height: 8px; border-radius: 8px; background: var(--surface-2); overflow: hidden; }
.kuizzler-pbar > span { display: block; height: 100%; background: var(--kz-c); border-radius: 8px; transition: width .4s; }
.kuizzler-handoff { text-align: center; display: grid; gap: var(--space-3); justify-items: center; }
.kuizzler-handoff h2 { font-size: 2rem; margin: 0; }
.kuizzler-phone { font-size: 3rem; animation: kuizzler-pass 1.6s ease-in-out infinite; }
.kuizzler-order { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }
.kuizzler-stage { padding: var(--space-3); }
.kuizzler-cols { display: flex; gap: 6px; align-items: flex-end; justify-content: space-around; }
.kuizzler-col { flex: 1; min-width: 0; display: grid; justify-items: center; gap: 4px; }
.kuizzler-crown { font-size: 1.2rem; height: 1.4rem; opacity: 0; transform: scale(.5); transition: opacity .3s, transform .4s; }
.kuizzler-col.lead .kuizzler-crown { opacity: 1; transform: none; }
.kuizzler-score { font-weight: 900; font-variant-numeric: tabular-nums; font-size: 1.1rem; }
.kuizzler-track {
  width: 100%; max-width: 56px; height: clamp(110px, 24dvh, 200px); border-radius: 14px; background: var(--surface-2);
  display: flex; align-items: flex-end; overflow: hidden;
}
.kuizzler-fill {
  width: 100%; height: 100%; border-radius: 14px; background: var(--kz-c); transform-origin: bottom;
  transform: scaleY(0); transition: transform .9s cubic-bezier(.34,1.3,.64,1);
}
.kuizzler-name { font-size: .75rem; font-weight: 800; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kuizzler-solution { background: color-mix(in srgb, var(--success) 18%, var(--surface)); border-radius: var(--radius); padding: var(--space-2) var(--space-3); }
.kuizzler-answers { display: grid; gap: 6px; }
.kuizzler-ans {
  display: grid; grid-template-columns: auto 1fr auto; gap: 2px var(--space-2); align-items: center;
  padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); border: 2px solid transparent;
}
.kuizzler-ans.best { border-color: var(--success); }
.kuizzler-ans small { grid-column: 2; color: var(--muted); }
.kuizzler-ans strong { grid-row: span 2; font-variant-numeric: tabular-nums; }
.kuizzler-verdict { text-align: center; font-weight: 900; font-size: 1.05rem; min-height: 1.4em; margin: 0; }
.kuizzler-rank { display: grid; grid-template-columns: 2rem 1fr auto; gap: var(--space-2); align-items: center; padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); }
.kuizzler-rank.first { background: color-mix(in srgb, var(--fun-3) 30%, var(--surface)); }
.kuizzler-rank strong { font-size: 1.15rem; font-variant-numeric: tabular-nums; }
.kuizzler-medal { font-size: 1.3rem; text-align: center; }
.kuizzler-pop { animation: kuizzler-pop .35s cubic-bezier(.3,1.5,.5,1); }
@keyframes kuizzler-pop { from { opacity: 0; transform: scale(.9); } }
@keyframes kuizzler-pulse { 50% { transform: scale(1.1); } }
@keyframes kuizzler-pass { 0%, 100% { transform: translateX(-20px) rotate(-10deg); } 50% { transform: translateX(20px) rotate(10deg); } }
@media (prefers-reduced-motion: reduce) {
  .kuizzler *, .kuizzler *::before { animation: none !important; transition: none !important; }
}
` + MASCOT_CSS;

const nf = new Intl.NumberFormat("de-DE");
const fmt = (n: number) => nf.format(n);
const shownValue = (q: PublicQuestion, v: number) => (q.isYear ? String(v) : fmt(v));
const withUnit = (q: PublicQuestion, v: number) => `${shownValue(q, v)}${q.unit ? ` ${q.unit}` : ""}`;
const colorVar = (n: number) => `--kz-c: var(--fun-${n})`;
const MEDALS = ["🥇", "🥈", "🥉"];

function vibrate(ms: number) {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  if (ua && !ua.hasBeenActive) return;
  navigator.vibrate?.(ms);
}

function answerText(q: SolvedQuestion, a: Answer): string {
  if (a.value === null) return a.timedOut ? "⏰ keine Antwort" : "–";
  if (q.type === "mc") return q.options?.[a.value] ?? "?";
  return withUnit(q, a.value);
}

function solutionText(q: SolvedQuestion): string {
  return q.type === "mc" ? (q.options?.[q.correctIndex ?? 0] ?? "?") : withUnit(q, q.answer ?? 0);
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("kuizzler", CSS);

  const wrap = h("div", { class: "kuizzler" });
  root.append(wrap);

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  /** Serverzeit ≈ Date.now() + offset */
  let offset = 0;
  let screenKey = "";
  let tick: number | undefined;
  let lockedAt = 0;
  let pendingRender: number | undefined;

  // Zustand der aktuell offenen Frage
  let estimate = 0;
  let touched = false;
  let locked = false;

  // Vorbereitung: eigene Mitspieler-Namen (lokaler Entwurf, damit Tippen nicht überschrieben wird)
  let draft: string[] | null = null;

  // Auswertung
  let shownStep = -2;
  let finalShown = false;
  let shownTotals: Record<string, number> = {};

  const isHost = () => view?.hostId === you;
  const playerName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const serverNow = () => Date.now() + offset;

  // ------------------------------------------------------------------ Vorbereitung

  function renderPrep(v: View) {
    const mine = draft ?? v.locals[you] ?? [];
    const total = players.reduce((n, p) => n + 1 + (v.locals[p.id]?.length ?? 0), 0);

    const sendLocals = () => {
      const names = (draft ?? []).map((n) => n.trim()).filter(Boolean);
      api.sendMove({ type: "locals", names });
    };
    const nameRows = mine.map((name, i) =>
      h(
        "div",
        { class: "kuizzler-row" },
        h("input", {
          class: "input",
          value: name,
          maxlength: String(MAX_NAME_LENGTH),
          placeholder: `Mitspieler ${i + 2}`,
          "aria-label": `Name Mitspieler ${i + 2}`,
          oninput: (e: Event) => {
            draft = [...(draft ?? mine)];
            draft[i] = (e.target as HTMLInputElement).value;
          },
          onchange: sendLocals,
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          },
        }),
        h(
          "button",
          {
            class: "btn btn-ghost",
            type: "button",
            "aria-label": "Mitspieler entfernen",
            onclick: () => {
              draft = (draft ?? mine).filter((_, j) => j !== i);
              sendLocals();
              renderPrep(v);
            },
          },
          "✕",
        ),
      ),
    );

    const canAdd = mine.length < MAX_PER_DEVICE - 1 && total < MAX_CONTESTANTS;
    const devices = players.map((p) =>
      h(
        "div",
        { class: "stack" },
        h("span", { class: "small muted" }, `📱 ${p.name}${p.id === you ? " (du)" : ""}`),
        h(
          "div",
          { class: "kuizzler-who" },
          [p.name, ...(v.locals[p.id] ?? [])].map((n) => h("span", { class: "kuizzler-tag" }, n)),
        ),
      ),
    );

    const cats = v.settings.categories;
    const host = isHost();
    const catChips = h(
      "div",
      { class: "kuizzler-chips" },
      h(
        "button",
        {
          class: "kuizzler-chip",
          type: "button",
          "aria-pressed": String(cats.length === 0),
          disabled: !host,
          onclick: () => api.sendMove({ type: "settings", categories: [], seconds: v.settings.seconds }),
        },
        "🎲 Komplett zufällig",
      ),
      CATEGORIES.map((c) =>
        h(
          "button",
          {
            class: "kuizzler-chip",
            type: "button",
            "aria-pressed": String(cats.includes(c.id)),
            disabled: !host,
            onclick: () => {
              const next = cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id];
              api.sendMove({ type: "settings", categories: next, seconds: v.settings.seconds });
            },
          },
          `${c.icon} ${c.label}`,
        ),
      ),
    );
    const timeChips = h(
      "div",
      { class: "kuizzler-chips" },
      TIME_OPTIONS.map((s) =>
        h(
          "button",
          {
            class: "kuizzler-chip",
            type: "button",
            "aria-pressed": String(v.settings.seconds === s),
            disabled: !host,
            onclick: () => api.sendMove({ type: "settings", categories: [...cats], seconds: s }),
          },
          s === 0 ? "😌 Entspannt" : `${s} s`,
        ),
      ),
    );

    replace(
      wrap,
      h(
        "div",
        { class: "kuizzler-hero" },
        mascot("happy", 84),
        h(
          "div",
          { class: "kuizzler-bubble" },
          "10 Fragen, Wissen & Schätzen! Spielt ihr an einem Handy? Dann trag hier alle ein, die daran mitspielen – das Handy wird weitergereicht. 📱",
        ),
      ),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "label" }, "Wer spielt an diesem Handy?"),
        h("div", { class: "kuizzler-row" }, h("span", { class: "kuizzler-tag" }, `${playerName(you)} (du)`)),
        nameRows,
        canAdd
          ? h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: () => {
                  draft = [...(draft ?? mine), ""];
                  renderPrep(v);
                  const inputs = wrap.querySelectorAll<HTMLInputElement>(".kuizzler-row .input");
                  inputs[inputs.length - 1]?.focus();
                },
              },
              "＋ Mitspieler an diesem Handy",
            )
          : null,
      ),
      h("section", { class: "card stack" }, h("p", { class: "label" }, `Alle Spieler (${total})`), devices),
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "label" }, "Kategorien"),
        catChips,
        h("p", { class: "label" }, "Zeit pro Frage"),
        timeChips,
        host ? null : h("p", { class: "small muted" }, "Nur der Host kann das ändern."),
      ),
      host
        ? h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              type: "button",
              onclick: () => {
                if (draft) sendLocals();
                api.sendMove({ type: "go" });
              },
            },
            `Quiz starten (${total} ${total === 1 ? "Spieler" : "Spieler"})`,
          )
        : h("p", { class: "center muted" }, `Warte, bis ${playerName(v.hostId ?? "")} startet …`),
    );
  }

  // ------------------------------------------------------------------ Fortschritt aller

  function progressList(v: View, withDrop = false) {
    const rows = v.contestants.map((c: ContestantInfo) =>
      h(
        "div",
        { class: "kuizzler-prow", style: colorVar(c.color) },
        h("span", null, h("span", { class: "kuizzler-dot" }), c.name),
        h("div", { class: "kuizzler-pbar" }, h("span", { style: `width:${(c.answered / v.total) * 100}%` })),
        h("span", { class: "small" }, c.finished ? "✅" : `${c.answered}/${v.total}`),
      ),
    );
    const drops =
      withDrop && isHost()
        ? players
            .filter((p) => p.id !== you && !p.connected && v.contestants.some((c) => c.device === p.id && !c.finished))
            .map((p) =>
              h(
                "button",
                {
                  class: "btn btn-ghost",
                  type: "button",
                  onclick: () => api.sendMove({ type: "drop", device: p.id }),
                },
                `Ohne ${p.name}s Handy weiter`,
              ),
            )
        : [];
    return h("div", { class: "kuizzler-progress" }, rows, drops);
  }

  // ------------------------------------------------------------------ Übergabe

  function renderHandoff(v: View) {
    const me = v.me!;
    const who = me.queue[me.idx];
    const prev = me.idx > 0 ? me.queue[me.idx - 1] : null;
    const shared = me.queue.length > 1;
    replace(
      wrap,
      prev ? h("div", { class: "card center kuizzler-pop" }, `✅ ${prev.name} ist fertig – Antworten versiegelt!`) : null,
      h(
        "section",
        { class: "card kuizzler-handoff kuizzler-pop" },
        shared ? h("div", { class: "kuizzler-phone", "aria-hidden": "true" }, "📱") : mascot("happy", 90),
        h("p", { class: "muted" }, shared ? (prev ? "Handy weitergeben an" : "Los geht's mit") : "Bereit?"),
        h("h2", { style: colorVar(who.color) }, who.name),
        shared ? h("p", { class: "small" }, "🙈 Alle anderen: nicht aufs Display schauen!") : null,
        shared
          ? h(
              "div",
              { class: "kuizzler-order" },
              me.queue.map((c: Contestant, i: number) =>
                h("span", { class: "kuizzler-tag", style: colorVar(c.color) }, `${i < me.idx ? "✓" : i === me.idx ? "▶" : "…"} ${c.name}`),
              ),
            )
          : null,
        h(
          "p",
          { class: "small muted" },
          `${v.total} Fragen · ${v.settings.seconds ? `${v.settings.seconds} s pro Frage` : "ohne Zeitdruck"} · Punkte bleiben bis zur Auswertung geheim 🤫`,
        ),
        h(
          "button",
          { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "begin" }) },
          shared ? `Ich bin ${who.name} – los!` : "Los geht's!",
        ),
      ),
      h("section", { class: "card stack" }, h("p", { class: "label" }, "Fortschritt"), progressList(v, true)),
    );
  }

  // ------------------------------------------------------------------ Frage

  let mascotEl: HTMLElement | null = null;
  let bubbleEl: HTMLElement | null = null;
  let timerEl: HTMLElement | null = null;
  let questionEl: HTMLElement | null = null;
  const RING = 2 * Math.PI * 22;

  function lock(value: number | null, timedOut: boolean) {
    if (locked || !view?.me) return;
    locked = true;
    lockedAt = Date.now();
    api.sendMove({ type: "answer", q: view.me.q, value, timedOut });
    vibrate(timedOut ? 60 : 20);
    setMood(mascotEl, timedOut ? "sad" : "happy");
    if (bubbleEl) bubbleEl.textContent = timedOut ? "⏰ Zeit abgelaufen!" : ["Eingeloggt! 🔒", "Psst – bleibt geheim 🤫", "Gespeichert! Weiter geht's!"][view.me.q % 3];
    questionEl?.querySelectorAll("button, input").forEach((el) => ((el as HTMLButtonElement).disabled = true));
    questionEl?.querySelectorAll<HTMLElement>(".kuizzler-option").forEach((o) => {
      const mine = value !== null && Number(o.dataset.i) === value;
      o.classList.toggle("locked", mine);
      o.classList.toggle("dim", !mine);
    });
  }

  function renderQuestion(v: View) {
    const me = v.me!;
    const q = me.question!;
    const who = me.queue[me.idx];
    locked = false;
    touched = false;
    estimate = q.type === "est" ? snapEstimate(q, ((q.min ?? 0) + (q.max ?? 0)) / 2) : 0;
    const timed = v.settings.seconds > 0;

    mascotEl = mascot("thinking", 64);
    bubbleEl = h("div", { class: "kuizzler-bubble small" }, me.q === v.total - 1 ? "Letzte Frage! 🏁" : `Frage ${me.q + 1} von ${v.total}`);
    timerEl = timed
      ? h("div", { class: "kuizzler-timer", "data-u": "ok" })
      : h("span", { class: "chip" }, "😌 entspannt");
    if (timed) {
      timerEl.innerHTML = `<svg viewBox="0 0 52 52"><circle class="bg" cx="26" cy="26" r="22"/><circle class="fg" cx="26" cy="26" r="22" stroke-dasharray="${RING}" stroke-dashoffset="0"/></svg><span>${v.settings.seconds}</span>`;
    }

    let body: HTMLElement;
    if (q.type === "mc") {
      body = h(
        "div",
        { class: "kuizzler-options" },
        (q.options ?? []).map((o, i) =>
          h(
            "button",
            { class: "kuizzler-option", type: "button", "data-i": String(i), onclick: () => lock(i, false) },
            h("b", null, "ABCD"[i]),
            h("span", null, o),
          ),
        ),
      );
    } else {
      const input = h("input", {
        type: "text",
        inputmode: "decimal",
        value: shownValue(q, estimate),
        "aria-label": "Deine Schätzung",
      }) as HTMLInputElement;
      const slider = h("input", {
        class: "kuizzler-slider",
        type: "range",
        min: String(q.min),
        max: String(q.max),
        step: String(q.step),
        value: String(estimate),
        "aria-label": "Schätzung",
      }) as HTMLInputElement;
      const set = (n: number) => {
        estimate = snapEstimate(q, n);
        touched = true;
        slider.value = String(estimate);
        if (document.activeElement !== input) input.value = shownValue(q, estimate);
      };
      slider.addEventListener("input", () => set(Number(slider.value)));
      const commit = () => {
        const n = Number(input.value.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""));
        if (input.value.trim() !== "" && Number.isFinite(n)) set(n);
        input.value = shownValue(q, estimate);
      };
      input.addEventListener("focus", () => input.select());
      input.addEventListener("change", commit);
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (e) => e.key === "Enter" && input.blur());
      const range = ((q.max ?? 0) - (q.min ?? 0)) / (q.step ?? 1);
      const big = range > 400 ? (q.step ?? 1) * 10 ** Math.floor(Math.log10(range / 100)) : (q.step ?? 1);
      body = h(
        "div",
        { class: "kuizzler-est" },
        h("div", { class: "kuizzler-est-value" }, input, q.unit ? h("span", null, q.unit) : null),
        h(
          "div",
          { class: "kuizzler-slider-row" },
          h("button", { class: "kuizzler-round", type: "button", "aria-label": "Weniger", onclick: () => set(estimate - big) }, "−"),
          slider,
          h("button", { class: "kuizzler-round", type: "button", "aria-label": "Mehr", onclick: () => set(estimate + big) }, "+"),
        ),
        h("div", { class: "kuizzler-range" }, h("span", null, shownValue(q, q.min ?? 0)), h("span", null, shownValue(q, q.max ?? 0))),
        h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => lock(estimate, false) }, "Schätzung einloggen 🔒"),
      );
    }

    questionEl = h(
      "div",
      { class: "stack kuizzler-pop" },
      h(
        "section",
        { class: "card stack" },
        h(
          "div",
          { class: "kuizzler-qhead" },
          h(
            "div",
            { class: "kuizzler-badges" },
            h("span", { class: "badge" }, q.category),
            h("span", { class: "badge" }, q.type === "mc" ? "🧠 Wissen" : "🎯 Schätzen"),
          ),
          me.queue.length > 1 ? h("span", { class: "kuizzler-tag", style: colorVar(who.color) }, who.name) : null,
        ),
        h("p", { class: "kuizzler-q" }, q.text),
      ),
      q.type === "mc" ? body : h("section", { class: "card" }, body),
    );

    replace(
      wrap,
      h("div", { class: "kuizzler-dots", "aria-hidden": "true" }, Array.from({ length: v.total }, (_, i) => h("i", { class: i < me.q ? "done" : i === me.q ? "now" : "" }))),
      h("div", { class: "kuizzler-hero" }, mascotEl, bubbleEl, timerEl),
      questionEl,
      h("p", { class: "center small muted" }, "🤫 Punkte bleiben bis zur Auswertung geheim"),
    );
    updateTimer();
  }

  function updateTimer() {
    const v = view;
    if (!v?.me?.question || !v.settings.seconds || !timerEl || locked) return;
    const limit = v.settings.seconds * 1000;
    const left = Math.max(0, (v.me.startedAt ?? 0) + limit - serverNow());
    const frac = Math.min(1, left / limit);
    const secs = Math.ceil(left / 1000);
    const u = left <= 3500 || frac <= 0.2 ? "crit" : frac <= 0.45 ? "warn" : "ok";
    timerEl.dataset.u = u;
    timerEl.querySelector(".fg")?.setAttribute("stroke-dashoffset", String(RING * (1 - frac)));
    const label = timerEl.querySelector("span");
    if (label) label.textContent = String(secs);
    if (u === "crit") {
      setMood(mascotEl, "nervous");
      if (bubbleEl) bubbleEl.textContent = secs <= 3 ? `Schnell!! ${secs} …` : "Die Zeit wird knapp! 😰";
    }
    if (left <= 0) {
      const q = v.me.question;
      lock(q.type === "est" && touched ? estimate : null, true);
    }
  }

  // ------------------------------------------------------------------ Warten

  function renderWaiting(v: View) {
    replace(
      wrap,
      h(
        "div",
        { class: "kuizzler-hero" },
        mascot("thinking", 84),
        h("div", { class: "kuizzler-bubble" }, "Antworten versiegelt 🔐 Gleich geht's mit der Auswertung los – sobald alle fertig sind!"),
      ),
      h("section", { class: "card stack" }, h("p", { class: "label" }, "Fortschritt"), progressList(v, true)),
    );
  }

  // ------------------------------------------------------------------ Auswertung

  let stageCols: Record<string, { col: HTMLElement; fill: HTMLElement; score: HTMLElement }> = {};
  let roundCard: HTMLElement | null = null;
  let actions: HTMLElement | null = null;
  let revealMascot: HTMLElement | null = null;
  let stepLabel: HTMLElement | null = null;

  function totalsAt(rounds: RevealRound[], upTo: number): Record<string, number> {
    const t: Record<string, number> = {};
    for (const c of view!.contestants) t[c.id] = 0;
    rounds.slice(0, upTo + 1).forEach((r) => {
      for (const [id, a] of Object.entries(r.answers)) t[id] = (t[id] ?? 0) + a.points;
    });
    return t;
  }

  function buildStage(v: View) {
    stageCols = {};
    const n = v.contestants.length;
    revealMascot = mascot("wow", 52);
    stepLabel = h("span", { class: "badge" }, "Start");
    const cols = v.contestants.map((c) => {
      const fill = h("div", { class: "kuizzler-fill" });
      const score = h("span", { class: "kuizzler-score" }, "0");
      const col = h(
        "div",
        { class: "kuizzler-col", style: colorVar(c.color) },
        h("span", { class: "kuizzler-crown", "aria-hidden": "true" }, "👑"),
        score,
        h("div", { class: "kuizzler-track" }, fill),
        h("span", { class: "kuizzler-name" }, c.device === you && n > 1 ? `${c.name} ●` : c.name),
      );
      stageCols[c.id] = { col, fill, score };
      return col;
    });
    roundCard = h("section", { class: "card stack" });
    actions = h("div", { class: "stack" });
    replace(
      wrap,
      h(
        "section",
        { class: "card kuizzler-stage stack" },
        h("div", { class: "kuizzler-row", style: "justify-content:center" }, stepLabel, revealMascot),
        h("div", { class: "kuizzler-cols" }, cols),
      ),
      roundCard,
      actions,
    );
    shownTotals = {};
  }

  function animateNumber(el: HTMLElement, from: number, to: number) {
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = fmt(to);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 800);
      el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function setBars(totals: Record<string, number>) {
    // Feste Skala (verrät nichts über spätere Fragen); nur wer sehr viel holt, streckt sie
    const max = Math.max(600, ...Object.values(totals));
    const best = Math.max(...Object.values(totals));
    for (const [id, c] of Object.entries(stageCols)) {
      const val = totals[id] ?? 0;
      c.fill.style.transform = `scaleY(${val / max})`;
      animateNumber(c.score, shownTotals[id] ?? 0, val);
      c.col.classList.toggle("lead", best > 0 && val === best);
    }
    shownTotals = totals;
  }

  function renderReveal(v: View) {
    const r = v.reveal!;
    if (screenKey !== "reveal") {
      buildStage(v);
      shownStep = -2;
      finalShown = false;
    }
    if (r.step === shownStep) return;
    shownStep = r.step;
    const host = isHost();

    if (r.step < 0) {
      stepLabel!.textContent = "Start";
      replace(
        roundCard!,
        h("p", { class: "h2" }, "🥁 Wer hat am meisten gewusst?"),
        h("p", { class: "muted" }, `${v.contestants.length} Spieler, ${v.total} Fragen. Frage für Frage wachsen die Balken – fiebert mit!`),
      );
      replace(actions!, h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "next", step: r.step }) }, "Los geht's! 🥁"));
      return;
    }

    const upTo = Math.min(r.step, r.rounds.length - 1);
    const totals = totalsAt(r.rounds, upTo);
    const prevTotals = totalsAt(r.rounds, upTo - 1);
    const round = r.rounds[upTo];

    if (v.phase === "done") {
      renderFinal(v, totals);
      return;
    }

    stepLabel!.textContent = `${upTo + 1}/${v.total}`;
    const q = round.question;
    const pts = v.contestants.map((c) => round.answers[c.id]?.points ?? 0);
    const best = Math.max(...pts);
    const ranked = [...v.contestants].sort((a, b) => totals[b.id] - totals[a.id]);
    const leaderNow = ranked[0] && totals[ranked[0].id] > 0 && (ranked.length < 2 || totals[ranked[0].id] > totals[ranked[1].id]) ? ranked[0] : null;
    const prevRanked = [...v.contestants].sort((a, b) => prevTotals[b.id] - prevTotals[a.id]);
    const leaderBefore =
      prevRanked[0] && prevTotals[prevRanked[0].id] > 0 && (prevRanked.length < 2 || prevTotals[prevRanked[0].id] > prevTotals[prevRanked[1].id]) ? prevRanked[0] : null;
    let verdict = best === 0 ? "😅 Niemand hat gepunktet!" : "⭐ Rundensieg: " + v.contestants.filter((c) => (round.answers[c.id]?.points ?? 0) === best).map((c) => c.name).join(" & ");
    let mood: Mood = best === 0 ? "sad" : "happy";
    if (v.contestants.length > 1 && leaderNow && leaderNow.id !== leaderBefore?.id) {
      verdict = leaderBefore ? `🚀 ${leaderNow.name} übernimmt die Führung!` : `💪 ${leaderNow.name} geht in Führung!`;
      mood = "celebrate";
    }

    replace(
      roundCard!,
      h(
        "div",
        { class: "kuizzler-qhead" },
        h("div", { class: "kuizzler-badges" }, h("span", { class: "badge" }, `Frage ${upTo + 1} · ${q.category}`)),
      ),
      h("p", { class: "kuizzler-q" }, q.text),
      h("div", { class: "kuizzler-solution" }, "✅ Lösung: ", h("strong", null, solutionText(q))),
      h(
        "div",
        { class: "kuizzler-answers" },
        v.contestants.map((c) => {
          const a = round.answers[c.id];
          const dev = q.type === "est" && a.value !== null ? a.value - (q.answer ?? 0) : null;
          return h(
            "div",
            { class: `kuizzler-ans${best > 0 && a.points === best ? " best" : ""}`, style: colorVar(c.color) },
            h("span", { class: "kuizzler-dot" }),
            h("span", null, h("b", null, c.name), " · ", answerText(q, a)),
            h("strong", null, `+${a.points}`),
            dev !== null ? h("small", null, dev === 0 ? "Exakt! 🎯" : `${dev > 0 ? "+" : "−"}${withUnit(q, Math.abs(dev))} daneben`) : null,
          );
        }),
      ),
      h("p", { class: "kuizzler-verdict kuizzler-pop" }, verdict),
      q.fact ? h("p", { class: "small muted" }, `💡 ${q.fact}`) : null,
    );

    setMood(revealMascot, "thinking");
    window.setTimeout(() => {
      setBars(totals);
      setMood(revealMascot, mood);
      vibrate(25);
    }, 250);

    const last = upTo === v.total - 1;
    replace(
      actions!,
      h(
        "button",
        { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "next", step: r.step }) },
        last ? "Zum Endstand 🏁" : "Weiter ▶",
      ),
      host && !last ? h("button", { class: "btn btn-ghost", type: "button", onclick: () => api.sendMove({ type: "skip" }) }, "Alles zeigen ⏩") : null,
    );
  }

  function renderFinal(v: View, totals: Record<string, number>) {
    if (finalShown) return;
    finalShown = true;
    stepLabel!.textContent = "Ende";
    setBars(totals);
    const rows = v.ranking ?? [];
    const myBest = rows.some((r) => r.rank === 1 && v.contestants.find((c) => c.id === r.id)?.device === you);
    setMood(revealMascot, myBest ? "celebrate" : "sad");
    replace(
      roundCard!,
      h("p", { class: "h2 center" }, rows.filter((r) => r.rank === 1).length > 1 ? "🤝 Gleichstand!" : `🏆 ${rows[0]?.name ?? ""} gewinnt!`),
      rows.map((r) =>
        h(
          "div",
          { class: `kuizzler-rank${r.rank === 1 ? " first" : ""}`, style: colorVar(r.color) },
          h("span", { class: "kuizzler-medal" }, MEDALS[r.rank - 1] ?? String(r.rank)),
          h("span", null, h("b", null, r.name), h("br"), h("span", { class: "small muted" }, `${r.hits}/${v.total} Treffer · ${Math.round((r.hits / v.total) * 100)} %`)),
          h("strong", null, fmt(r.points)),
        ),
      ),
    );
    replace(actions!);
    // Konfetti zündet der Rahmen beim Sieg; an geteilten Handys hier für die Runde selbst
    if (v.contestants.filter((c) => c.device === you).length > 1) confetti();
  }

  // ------------------------------------------------------------------ Steuerung

  function render() {
    const v = view;
    if (!v) return;
    let key: string;
    if (v.phase === "prep") key = "prep";
    else if (v.phase === "play") {
      const me = v.me;
      if (!me || me.done) key = "wait";
      else if (me.startedAt === null) key = `handoff:${me.idx}`;
      else key = `q:${me.idx}:${me.q}`;
    } else key = "reveal";

    if (key === "prep") {
      // Nicht neu zeichnen, während jemand tippt
      if (wrap.contains(document.activeElement) && document.activeElement?.tagName === "INPUT") return;
      if (screenKey !== "prep") draft = null;
      screenKey = key;
      renderPrep(v);
      return;
    }
    if (key === "reveal") {
      renderReveal(v);
      screenKey = key;
      return;
    }
    if (key === screenKey) {
      // Gleicher Bildschirm: nur Fortschrittslisten auffrischen
      if (key === "wait" || key.startsWith("handoff")) {
        const list = wrap.querySelector(".kuizzler-progress");
        list?.replaceWith(progressList(v, true));
      }
      return;
    }
    // Nach dem Einloggen kurz die Bestätigung zeigen, dann erst weiter
    const wait = locked ? Math.max(0, 750 - (Date.now() - lockedAt)) : 0;
    window.clearTimeout(pendingRender);
    const go = () => {
      const cur = view!;
      screenKey = key;
      if (key === "wait") renderWaiting(cur);
      else if (key.startsWith("handoff")) renderHandoff(cur);
      else renderQuestion(cur);
      scrollToTop();
    };
    if (wait > 0) pendingRender = window.setTimeout(go, wait);
    else go();
  }

  /** Neue Frage / Übergabe: Spielanfang in Sicht holen (unter der festen Kopfzeile) */
  function scrollToTop() {
    const top = wrap.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight / 2) {
      const bar = document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 64;
      window.scrollTo({ top: Math.max(0, top + window.scrollY - bar - 8), behavior: "smooth" });
    }
  }

  tick = window.setInterval(updateTimer, 200);

  return {
    update(state) {
      view = state.view;
      you = state.you;
      players = state.players;
      offset = state.view.serverNow - Date.now();
      render();
    },
    destroy() {
      window.clearInterval(tick);
      window.clearTimeout(pendingRender);
    },
  };
});
