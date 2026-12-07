/**
 * „Strich-Imposter“ – Client-UI.
 *
 * Phasen (aus der View):
 *   prep   → Regeln, Einstellung „Hinweis für den Imposter“, Start (Host)
 *   reveal → verdeckte Karte antippen, ansehen, „Bereit“
 *   draw   → gemeinsames Bild (SVG); wer dran ist, zieht EINEN Strich, prüft ihn und schickt ihn ab
 *   vote   → Spieler antippen (seine Striche leuchten auf), Stimme abgeben
 *   guess  → der erwischte Imposter tippt den Begriff
 *   done   → Auflösung mit Stimmen und Punktestand
 *
 * Die Zeichenfläche ist ein SVG (viewBox 0..BOARD): Farben kommen direkt aus den
 * CSS-Variablen, dadurch passt alles automatisch zum Tag-/Nachtmodus.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import {
  BOARD,
  GUESS_MS,
  MAX_GUESS,
  POINTS_CREW,
  POINTS_IMPOSTER,
  REVEAL_MS,
  TURN_MS,
  VOTE_MS,
  simplifyStroke,
  strokeLength,
} from "./rules";
import type { Move, Stroke, View } from "./server";

const SVG_NS = "http://www.w3.org/2000/svg";
const STROKE_WIDTH = 12;

/** Spielerfarben (nur Design-Variablen; Gelb fehlt bewusst – auf hellem Papier kaum sichtbar) */
const COLORS = [
  "var(--fun-1)",
  "var(--fun-5)",
  "var(--fun-4)",
  "var(--fun-6)",
  "var(--fun-2)",
  "var(--text)",
  "color-mix(in srgb, var(--fun-1) 50%, var(--fun-6))",
  "color-mix(in srgb, var(--fun-5) 55%, var(--text))",
  "color-mix(in srgb, var(--fun-4) 55%, var(--text))",
  "color-mix(in srgb, var(--fun-2) 55%, var(--text))",
];

const CSS = `
.strich { display: grid; gap: var(--space-3); user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.strich button { touch-action: manipulation; }

/* ---------- Statuszeile */
.strich-status { position: relative; overflow: hidden; display: flex; align-items: center; gap: var(--space-3);
  min-height: 56px; padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4); }
.strich-status.mine { border-color: var(--success);
  background: color-mix(in srgb, var(--success) 16%, var(--surface)); }
.strich-status-text { flex: 1; min-width: 0; display: grid; line-height: 1.25; }
.strich-status-main { font-weight: 800; font-size: 1.05rem; }
.strich-status-sub { font-size: .85rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.strich-clock { font-weight: 800; font-variant-numeric: tabular-nums; min-width: 3.2ch; text-align: right; }
.strich-clock.low { color: var(--danger); }
.strich-bar { position: absolute; left: 0; bottom: 0; height: 4px; width: 100%; background: var(--success);
  transform-origin: left; transition: transform .25s linear; }
.strich-bar.low { background: var(--danger); }
.strich-peek { flex: none; min-height: var(--tap); padding: 0 var(--space-3); font-size: .9rem; }

/* ---------- Zeichenfläche */
.strich-board { position: relative; width: min(100%, calc(100dvh - 19rem)); min-width: min(100%, 280px);
  margin: 0 auto; aspect-ratio: 1; border-radius: var(--radius-lg); background: var(--surface);
  border: 3px solid var(--border); box-shadow: var(--shadow); overflow: hidden; touch-action: none; }
.strich-board.active { border-color: var(--success); cursor: crosshair; }
.strich-board svg { display: block; width: 100%; height: 100%; }
.strich-board path { fill: none; stroke-linecap: round; stroke-linejoin: round; transition: opacity .2s; }
.strich-board.focus path { opacity: .15; }
.strich-board.focus path.hl { opacity: 1; }
.strich-board path.new { stroke-dasharray: 1 1.02; animation: strich-draw var(--dur, .9s) ease-out forwards; }
.strich-board path.draft { opacity: .9; }
.strich-empty { position: absolute; inset: 0; display: grid; place-items: center; text-align: center;
  padding: var(--space-4); color: var(--muted); pointer-events: none; }
@keyframes strich-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }

.strich-actions { display: grid; grid-template-columns: 1fr 2fr; gap: var(--space-2); }

/* ---------- Karte */
.strich-card { position: relative; display: grid; place-items: center; text-align: center; gap: var(--space-2);
  min-height: 12rem; padding: var(--space-4); border-radius: var(--radius-lg); cursor: pointer;
  border: 3px dashed var(--border); background: var(--surface-2); }
.strich-card.open { border-style: solid; border-color: var(--accent); background: var(--surface); }
.strich-card.open.imp { border-color: var(--danger); }
.strich-card .cat { font-size: .9rem; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-weight: 700; }
.strich-card .word { font-size: 2.2rem; font-weight: 900; line-height: 1.1; word-break: break-word; }
.strich-card.imp .word { color: var(--danger); }
.strich-card .icon { font-size: 3rem; line-height: 1; }
.strich-card.flip { animation: strich-flip .35s ease-out; }
@keyframes strich-flip { from { transform: scale(.92) rotateY(60deg); opacity: .3; } to { transform: none; opacity: 1; } }

/* ---------- Spieler */
.strich-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.strich-chip { display: inline-flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-3);
  border-radius: 999px; background: var(--surface-2); border: 2px solid transparent; font-size: .9rem; max-width: 100%; }
.strich-chip .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 9rem; }
.strich-chip.now { border-color: var(--success); font-weight: 800; }
.strich-chip.done { opacity: .55; }
.strich-chip.off { opacity: .45; }
.strich-dot { flex: none; width: 14px; height: 14px; border-radius: 50%; background: var(--c); }
.strich-chip .pts { font-weight: 800; font-variant-numeric: tabular-nums; }

.strich-vote { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: var(--space-2); }
.strich-vote .btn { justify-content: flex-start; gap: var(--space-2); min-width: 0; }
.strich-vote .btn .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.strich-vote .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }

.strich-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.strich-toggle .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.strich-rules { margin: 0; padding-left: 1.3rem; display: grid; gap: var(--space-1); }

.strich-table { width: 100%; border-collapse: collapse; font-size: .92rem; }
.strich-table th, .strich-table td { padding: var(--space-1) 2px; text-align: left; }
.strich-table td:last-child, .strich-table th:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.strich-table thead th { color: var(--muted); font-weight: 600; }
.strich-table tr.imp td { color: var(--danger); font-weight: 800; }
.strich-table tr.me td:first-child { text-decoration: underline; }
.strich-table tbody tr { cursor: pointer; }
.strich-table tr.sel td { background: var(--surface-2); }
.strich-big { font-size: 1.6rem; font-weight: 900; text-align: center; line-height: 1.2; }
.strich-good { color: var(--success); }
.strich-bad { color: var(--danger); }

@media (prefers-reduced-motion: reduce) {
  .strich-board path.new { animation: none; stroke-dasharray: none; }
  .strich-card.flip { animation: none; }
  .strich-bar { transition: none; }
}
`;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Punkte → weicher SVG-Pfad (quadratische Kurven über die Mittelpunkte) */
function pathData(pts: number[]): string {
  const n = pts.length / 2;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0]} ${pts[1]}l0.01 0`;
  if (n === 2) return `M${pts[0]} ${pts[1]}L${pts[2]} ${pts[3]}`;
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 1; i < n - 1; i++) {
    const x = pts[2 * i];
    const y = pts[2 * i + 1];
    const mx = (x + pts[2 * i + 2]) / 2;
    const my = (y + pts[2 * i + 3]) / 2;
    d += `Q${x} ${y} ${mx} ${my}`;
  }
  return d + `L${pts[2 * n - 2]} ${pts[2 * n - 1]}`;
}

function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export default defineClient<View, Move>((root, api) => {
  injectStyle("strich", CSS);

  let state: GameUIState<View> | null = null;
  /** Serverzeit − lokale Zeit */
  let clockOffset = 0;

  // Zeichnen
  let raw: number[] | null = null; // Finger ist unten
  let draft: number[] | null = null; // fertiger, noch nicht abgeschickter Strich
  let draftTurn = -1;
  let pointerId: number | null = null;
  let rafPending = false;
  let sending = false;

  // Sonstiges
  let renderedStrokes = -1;
  let selected: string | null = null; // Abstimmung: angetippter Spieler
  let cardOpen = false;
  let cardFlip = false; // Umklapp-Animation nur direkt nach dem Antippen
  let peekTimer: number | undefined;
  let lastMyTurn = false;

  // ------------------------------------------------------------ DOM-Grundgerüst
  const statusMain = h("span", { class: "strich-status-main" });
  const statusSub = h("span", { class: "strich-status-sub" });
  const clock = h("span", { class: "strich-clock" });
  const bar = h("span", { class: "strich-bar" });
  const peekBtn = h("button", { class: "btn btn-ghost strich-peek", type: "button", onclick: () => peek() }, "🃏 Karte");
  const status = h(
    "div",
    { class: "card strich-status" },
    h("div", { class: "strich-status-text" }, statusMain, statusSub),
    clock,
    peekBtn,
    bar,
  );

  const svg = svgEl("svg", { viewBox: `0 0 ${BOARD} ${BOARD}`, "aria-label": "Gemeinsames Bild" });
  const strokesG = svgEl("g", {});
  const draftPath = svgEl("path", { class: "draft", "stroke-width": STROKE_WIDTH });
  svg.append(strokesG, draftPath);
  const emptyHint = h("div", { class: "strich-empty" });
  const board = h("div", { class: "strich-board" }, svg, emptyHint);

  const panel = h("div", { class: "stack" });

  const guessInput = h("input", {
    class: "input",
    type: "text",
    maxlength: MAX_GUESS,
    autocomplete: "off",
    autocapitalize: "sentences",
    enterkeyhint: "send",
    placeholder: "Dein Tipp …",
    onkeydown: (e: KeyboardEvent) => e.key === "Enter" && sendGuess(),
  });

  const wrap = h("div", { class: "strich" }, status, board, panel);
  root.append(wrap);

  // ------------------------------------------------------------ Hilfen
  const view = () => state!.view;
  const name = (id: string | null) => state?.players.find((p) => p.id === id)?.name ?? "?";
  const colorOf = (id: string) => COLORS[Math.max(0, view().order.indexOf(id)) % COLORS.length];
  const serverNow = () => Date.now() + clockOffset;
  const hasScores = () => Object.values(view().scores).some((n) => n > 0);
  const myTurn = () => !!state && state.phase === "playing" && view().phase === "draw" && view().current === state.you;

  function dot(id: string): HTMLElement {
    return h("span", { class: "strich-dot", style: `--c:${colorOf(id)}` });
  }

  function chip(id: string, extra = "", tail?: Node | string | null): HTMLElement {
    const p = state!.players.find((x) => x.id === id);
    const cls = ["strich-chip", extra, p && !p.connected ? "off" : ""].filter(Boolean).join(" ");
    return h("span", { class: cls }, dot(id), h("span", { class: "name" }, name(id)), tail ?? null);
  }

  // ------------------------------------------------------------ Karte
  function roleCard(clickable: boolean): HTMLElement {
    const v = view();
    const card = h("div", {
      class: `strich-card${cardOpen ? " open" : ""}${cardFlip ? " flip" : ""}${cardOpen && v.you.imposter ? " imp" : ""}`,
      role: "button",
      tabindex: "0",
      "aria-label": cardOpen ? "Karte verdecken" : "Karte aufdecken",
    });
    if (clickable) {
      card.addEventListener("click", () => {
        cardOpen = !cardOpen;
        cardFlip = cardOpen;
        render();
        cardFlip = false;
      });
    }
    if (!cardOpen) {
      replace(
        card,
        h("div", { class: "icon" }, "🂠"),
        h("strong", null, "Antippen zum Aufdecken"),
        h("span", { class: "small muted" }, "Niemand darf mitschauen!"),
      );
    } else if (v.you.imposter) {
      replace(
        card,
        h("div", { class: "icon" }, "🕵️"),
        h("div", { class: "word" }, "Du bist der Imposter"),
        v.category
          ? h("div", { class: "cat" }, `Hinweis – Kategorie: ${v.category}`)
          : h("span", { class: "small muted" }, "Kein Hinweis – mal einfach unauffällig mit!"),
      );
    } else {
      replace(card, h("div", { class: "cat" }, v.category ?? ""), h("div", { class: "word" }, v.word ?? "?"));
    }
    return card;
  }

  /** Karte kurz einblenden (während des Zeichnens / Abstimmens) */
  function peek(): void {
    clearTimeout(peekTimer);
    cardOpen = true;
    render();
    peekTimer = window.setTimeout(() => {
      cardOpen = false;
      render();
    }, 3000);
  }

  // ------------------------------------------------------------ Zeichnen (Eingabe)
  function toBoard(e: PointerEvent): [number, number] {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * BOARD, ((e.clientY - r.top) / r.height) * BOARD];
  }

  function showDraft(pts: number[] | null): void {
    if (!pts || pts.length === 0) {
      draftPath.setAttribute("d", "");
      return;
    }
    draftPath.setAttribute("d", pathData(pts));
    draftPath.style.stroke = colorOf(state!.you);
  }

  function scheduleDraft(): void {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      showDraft(raw);
    });
  }

  svg.addEventListener("pointerdown", (e) => {
    if (!myTurn() || draft || raw || sending) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    pointerId = e.pointerId;
    svg.setPointerCapture(e.pointerId);
    raw = toBoard(e);
    scheduleDraft();
  });

  svg.addEventListener("pointermove", (e) => {
    if (!raw || e.pointerId !== pointerId) return;
    const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    for (const ev of events.length ? events : [e]) raw.push(...toBoard(ev));
    scheduleDraft();
  });

  const endStroke = (e: PointerEvent) => {
    if (!raw || e.pointerId !== pointerId) return;
    draft = simplifyStroke(raw);
    draftTurn = view().turn;
    raw = null;
    pointerId = null;
    showDraft(draft);
    render();
  };
  svg.addEventListener("pointerup", endStroke);
  svg.addEventListener("pointercancel", endStroke);

  function redo(): void {
    draft = null;
    showDraft(null);
    render();
  }

  function submit(): void {
    if (!draft || sending) return;
    sending = true;
    api.sendMove({ type: "stroke", pts: draft });
    render();
    // Falls der Server ablehnt (z. B. Zeit abgelaufen), wieder freigeben
    setTimeout(() => {
      if (sending) {
        sending = false;
        render();
      }
    }, 4000);
  }

  // ------------------------------------------------------------ Aktionen
  function sendGuess(): void {
    const text = guessInput.value.trim();
    if (!text) return api.toast("Bitte einen Begriff eingeben");
    api.sendMove({ type: "guess", text });
  }

  // ------------------------------------------------------------ Zeichnen (Anzeige)
  function renderStrokes(): void {
    const v = view();
    const real = v.strokes.filter((s) => s.pts.length > 0);
    if (real.length !== renderedStrokes) {
      const fresh = renderedStrokes >= 0 ? real.slice(renderedStrokes) : [];
      strokesG.replaceChildren();
      for (const s of real) {
        const p = svgEl("path", { d: pathData(s.pts), "stroke-width": STROKE_WIDTH, "data-by": s.by });
        p.style.stroke = colorOf(s.by);
        if (fresh.includes(s) && s.by !== state!.you && s.pts.length > 2 && !reducedMotion()) {
          p.setAttribute("pathLength", "1");
          p.classList.add("new");
          const dur = Math.min(1.6, Math.max(0.4, strokeLength(s.pts) / 900));
          p.style.setProperty("--dur", `${dur}s`);
        }
        strokesG.append(p);
      }
      renderedStrokes = real.length;
    }
    // Abstimmung: Striche des angetippten Spielers hervorheben
    const focus = (v.phase === "vote" || v.phase === "guess" || v.phase === "done") && selected;
    board.classList.toggle("focus", !!focus);
    for (const p of strokesG.children) p.classList.toggle("hl", !!focus && p.getAttribute("data-by") === selected);
  }

  // ------------------------------------------------------------ Panels pro Phase
  function prepPanel(): HTMLElement[] {
    const v = view();
    const host = v.hostId === state!.you;
    const rules = h(
      "ol",
      { class: "strich-rules" },
      h("li", null, "Alle sehen denselben Begriff – nur der Imposter nicht."),
      h("li", null, `Reihum malt jeder einen Strich, ohne abzusetzen – ${v.rounds} Runden.`),
      h("li", null, "Deutlich genug für die anderen, aber nicht so deutlich, dass der Imposter es errät."),
      h("li", null, "Dann stimmen alle gleichzeitig ab: Wer ist der Imposter?"),
      h("li", null, "Erwischt? Dann darf er den Begriff raten – liegt er richtig, gewinnt er trotzdem."),
    );
    const hintRow = host
      ? h(
          "div",
          { class: "stack" },
          h("span", { class: "label" }, "Hinweis für den Imposter"),
          h(
            "div",
            { class: "strich-toggle" },
            h(
              "button",
              { class: "btn", type: "button", "aria-pressed": String(v.hint), onclick: () => api.sendMove({ type: "hint", on: true }) },
              "💡 Kategorie zeigen",
            ),
            h(
              "button",
              { class: "btn", type: "button", "aria-pressed": String(!v.hint), onclick: () => api.sendMove({ type: "hint", on: false }) },
              "🙈 Ohne Hinweis",
            ),
          ),
        )
      : h(
          "p",
          { class: "muted" },
          v.hint ? "💡 Der Imposter bekommt die Kategorie als Hinweis." : "🙈 Der Imposter bekommt keinen Hinweis.",
        );
    return [
      h(
        "div",
        { class: "card stack" },
        h("h2", { class: "h2" }, "So geht’s"),
        rules,
        hintRow,
        host
          ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "go" }) }, "Karten verteilen")
          : h("p", { class: "center muted" }, `Warte auf ${name(v.hostId)} …`),
      ),
    ];
  }

  function revealPanel(): HTMLElement[] {
    const v = view();
    const iAmReady = v.ready.includes(state!.you);
    return [
      h(
        "div",
        { class: "card stack" },
        roleCard(true),
        h(
          "button",
          {
            class: "btn btn-primary btn-lg",
            type: "button",
            disabled: iAmReady,
            onclick: () => {
              cardOpen = false;
              api.sendMove({ type: "ready" });
            },
          },
          iAmReady ? "✓ Bereit – warte auf die anderen" : "Gesehen – bereit!",
        ),
        h(
          "div",
          { class: "strich-chips" },
          v.order.map((id) => chip(id, v.ready.includes(id) ? "now" : "", v.ready.includes(id) ? "✓" : "⏳")),
        ),
      ),
    ];
  }

  function drawPanel(): HTMLElement[] {
    const v = view();
    const out: HTMLElement[] = [];
    if (cardOpen) out.push(roleCard(false));
    if (myTurn() && draft) {
      out.push(
        h(
          "div",
          { class: "strich-actions" },
          h("button", { class: "btn btn-ghost", type: "button", disabled: sending, onclick: redo }, "↺ Neu"),
          h(
            "button",
            { class: "btn btn-primary btn-lg", type: "button", disabled: sending, onclick: submit },
            sending ? "Wird gesendet …" : "✓ Strich abschicken",
          ),
        ),
      );
    }
    const n = v.order.length;
    const inRound = v.turn % n;
    out.push(
      h(
        "div",
        { class: "card stack" },
        h("span", { class: "label" }, `Reihenfolge · Runde ${v.round} von ${v.rounds}`),
        h(
          "div",
          { class: "strich-chips" },
          v.order.map((id, i) =>
            chip(id, i === inRound ? "now" : i < inRound ? "done" : "", hasScores() ? h("span", { class: "pts" }, String(v.scores[id] ?? 0)) : null),
          ),
        ),
      ),
    );
    return out;
  }

  function votePanel(): HTMLElement[] {
    const v = view();
    const me = state!.you;
    const out: HTMLElement[] = [];
    if (cardOpen) out.push(roleCard(false));
    if (v.myVote) {
      out.push(
        h(
          "div",
          { class: "card stack center" },
          h("p", null, "Deine Stimme: ", h("strong", null, name(v.myVote))),
          h("p", { class: "muted small" }, `${v.voted.length} von ${v.order.length} haben abgestimmt – gleich wird aufgedeckt.`),
        ),
      );
    } else {
      out.push(
        h(
          "div",
          { class: "card stack" },
          h("span", { class: "label" }, "Wer ist der Imposter? Tippe jemanden an – seine Striche leuchten auf."),
          h(
            "div",
            { class: "strich-vote" },
            v.order
              .filter((id) => id !== me)
              .map((id) =>
                h(
                  "button",
                  {
                    class: "btn",
                    type: "button",
                    "aria-pressed": String(selected === id),
                    onclick: () => {
                      selected = selected === id ? null : id;
                      render();
                    },
                  },
                  dot(id),
                  h("span", { class: "name" }, name(id)),
                ),
              ),
          ),
          h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              type: "button",
              disabled: !selected,
              onclick: () => selected && api.sendMove({ type: "vote", target: selected }),
            },
            selected ? `Stimme für ${name(selected)} abgeben` : "Erst jemanden auswählen",
          ),
          h("p", { class: "muted small" }, `${v.voted.length} von ${v.order.length} haben abgestimmt.`),
        ),
      );
    }
    out.push(
      h("div", { class: "card stack" }, h("span", { class: "label" }, "Schon abgestimmt"), h("div", { class: "strich-chips" },
        v.order.map((id) => chip(id, v.voted.includes(id) ? "now" : "", v.voted.includes(id) ? "✓" : "⏳")))),
    );
    return out;
  }

  function voteTable(): HTMLElement {
    const v = view();
    const votes = v.votes ?? {};
    const tally: Record<string, number> = {};
    for (const t of Object.values(votes)) tally[t] = (tally[t] ?? 0) + 1;
    return h(
      "table",
      { class: "strich-table" },
      h("thead", null, h("tr", null, h("th", null, "Spieler"), h("th", null, "wählte"), h("th", null, "erhielt"))),
      h(
        "tbody",
        null,
        v.order.map((id) =>
          h(
            "tr",
            {
              class: [id === v.imposter ? "imp" : "", id === state!.you ? "me" : "", id === selected ? "sel" : ""].join(" "),
              onclick: () => {
                selected = id;
                render();
              },
            },
            h("td", null, `${name(id)}${id === v.imposter ? " 🕵️" : ""}`),
            h("td", null, votes[id] ? name(votes[id]) : "–"),
            h("td", null, String(tally[id] ?? 0)),
          ),
        ),
      ),
    );
  }

  function voteCard(): HTMLElement {
    return h(
      "div",
      { class: "card stack" },
      h("span", { class: "label" }, "Abstimmung"),
      voteTable(),
      h("p", { class: "muted small" }, `Im Bild leuchten die Striche von ${name(selected)} – tippe auf einen Namen.`),
    );
  }

  function guessPanel(): HTMLElement[] {
    const v = view();
    const me = state!.you;
    const head = h(
      "div",
      { class: "card stack center" },
      h("div", { class: "strich-big" }, me === v.imposter ? "Erwischt! 😱" : `${name(v.imposter)} ist der Imposter! 🕵️`),
      me === v.imposter
        ? h("p", null, "Rate den Begriff – liegst du richtig, gewinnst du trotzdem.")
        : h("p", { class: "muted" }, `${name(v.imposter)} rät jetzt den Begriff …`),
    );
    if (me === v.imposter) {
      if (v.category) head.append(h("p", { class: "small muted" }, `Kategorie: ${v.category}`));
      head.append(
        guessInput,
        h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: sendGuess }, "Raten!"),
      );
      queueMicrotask(() => document.activeElement !== guessInput && guessInput.focus({ preventScroll: true }));
    }
    return [head, voteCard()];
  }

  function donePanel(): HTMLElement[] {
    const v = view();
    const caught = v.accused === v.imposter;
    let line: HTMLElement;
    if (!caught) {
      line = h(
        "p",
        null,
        v.accused ? `Ihr habt ${name(v.accused)} verdächtigt – falsch! ` : "Keine klare Mehrheit – ",
        h("strong", null, name(v.imposter)),
        " war der Imposter.",
      );
    } else if (v.guessCorrect) {
      line = h("p", null, h("strong", null, name(v.imposter)), ` wurde erwischt, riet aber „${v.guess}“ – richtig!`);
    } else {
      line = h(
        "p",
        null,
        h("strong", null, name(v.imposter)),
        v.guess ? ` wurde erwischt und riet „${v.guess}“ – daneben!` : " wurde erwischt und hat nichts geraten.",
      );
    }
    const gained = v.gained ?? {};
    const ranking = [...v.order].sort((a, b) => (v.scores[b] ?? 0) - (v.scores[a] ?? 0));
    return [
      h(
        "div",
        { class: "card stack center" },
        h("span", { class: "label" }, `Der Begriff war (${v.category ?? ""})`),
        h("div", { class: "strich-big" }, v.word ?? "?"),
        h("div", { class: `strich-big ${v.winner === "imposter" ? "strich-bad" : "strich-good"}` },
          v.winner === "imposter" ? "🕵️ Der Imposter gewinnt!" : "🎨 Die Maler gewinnen!"),
        line,
      ),
      voteCard(),
      h(
        "div",
        { class: "card stack" },
        h("span", { class: "label" }, "Punktestand"),
        h(
          "table",
          { class: "strich-table" },
          h(
            "tbody",
            null,
            ranking.map((id) =>
              h(
                "tr",
                { class: id === state!.you ? "me" : "" },
                h("td", null, name(id)),
                h("td", null, gained[id] ? `+${gained[id]}` : ""),
                h("td", null, h("strong", null, String(v.scores[id] ?? 0))),
              ),
            ),
          ),
        ),
        h("p", { class: "muted small" }, `Imposter gewinnt: +${POINTS_IMPOSTER} · Maler gewinnen: je +${POINTS_CREW}. „Nochmal spielen“ zählt weiter.`),
      ),
    ];
  }

  // ------------------------------------------------------------ Statuszeile
  function statusText(): { main: string; sub: string; mine: boolean } {
    const v = view();
    switch (v.phase) {
      case "prep":
        return { main: "Strich-Imposter", sub: v.hint ? "Mit Hinweis für den Imposter" : "Ohne Hinweis", mine: false };
      case "reveal":
        return { main: "Schau dir deine Karte an", sub: `${v.ready.length} von ${v.order.length} bereit`, mine: false };
      case "draw":
        if (myTurn()) {
          return {
            main: draft ? "Passt der Strich?" : "Du bist dran! ✏️",
            sub: draft ? "Abschicken oder nochmal zeichnen" : "Ein Strich, ohne abzusetzen",
            mine: true,
          };
        }
        return { main: `${name(v.current)} zeichnet …`, sub: `Runde ${v.round} von ${v.rounds} · Strich ${v.turn + 1}/${v.turns}`, mine: false };
      case "vote":
        return { main: "Abstimmung! 🗳️", sub: "Wer ist der Imposter?", mine: !v.myVote };
      case "guess":
        return { main: `${name(v.imposter)} rät …`, sub: "Kennt der Imposter den Begriff?", mine: v.imposter === state!.you };
      case "done":
        return { main: v.winner === "imposter" ? "Imposter gewinnt" : "Maler gewinnen", sub: `Begriff: ${v.word ?? "?"}`, mine: false };
    }
  }

  function tickClock(): void {
    if (!state) return;
    const v = view();
    const timed = state.phase === "playing" && v.deadline > 0 && v.phase !== "prep" && v.phase !== "done";
    clock.hidden = bar.hidden = !timed;
    if (!timed) return;
    const left = v.deadline - serverNow();
    const totals: Record<string, number> = { reveal: REVEAL_MS, draw: TURN_MS, vote: VOTE_MS, guess: GUESS_MS };
    const total = totals[v.phase] ?? TURN_MS;
    const low = left < 10_000;
    clock.textContent = fmtTime(left);
    clock.classList.toggle("low", low);
    bar.classList.toggle("low", low);
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left / total))})`;
  }
  const clockTimer = window.setInterval(tickClock, 250);

  // ------------------------------------------------------------ Gesamt-Rendering
  function render(): void {
    if (!state) return;
    const v = view();
    const finished = state.phase === "finished";

    const st = statusText();
    statusMain.textContent = st.main;
    statusSub.textContent = st.sub;
    status.classList.toggle("mine", st.mine && !finished);
    status.hidden = v.phase === "prep" || v.phase === "done";
    peekBtn.hidden = !(v.phase === "draw" || v.phase === "vote");

    const showBoard = v.phase !== "prep" && v.phase !== "reveal";
    board.hidden = !showBoard;
    board.classList.toggle("active", myTurn() && !draft);
    const anyStroke = v.strokes.some((s) => s.pts.length > 0);
    emptyHint.hidden = anyStroke || !!raw || !!draft;
    emptyHint.textContent = myTurn() ? "Zieh hier deinen ersten Strich!" : "Noch leer – gleich geht’s los.";
    renderStrokes();

    let parts: HTMLElement[];
    switch (v.phase) {
      case "prep":
        parts = prepPanel();
        break;
      case "reveal":
        parts = revealPanel();
        break;
      case "draw":
        parts = drawPanel();
        break;
      case "vote":
        parts = votePanel();
        break;
      case "guess":
        parts = guessPanel();
        break;
      case "done":
        parts = donePanel();
        break;
    }
    replace(panel, parts);

    tickClock();
  }

  return {
    update(next) {
      const prevPhase = state?.view.phase;
      state = next;
      const v = next.view;
      clockOffset = v.serverNow - Date.now();

      // Neue Phase → lokale Auswahl zurücksetzen
      if (prevPhase !== v.phase) {
        if (v.phase !== "vote" && v.phase !== "guess" && v.phase !== "done") selected = null;
        if (v.phase === "guess" || v.phase === "done") selected = v.imposter;
        if (v.phase !== "reveal") cardOpen = false;
        if (v.phase === "guess") guessInput.value = "";
      }
      // Zug vorbei (abgeschickt oder Zeit abgelaufen) → Entwurf weg
      if (draft && (v.phase !== "draw" || v.turn !== draftTurn)) {
        draft = null;
        showDraft(null);
      }
      if (sending && (v.phase !== "draw" || v.turn !== draftTurn || v.current !== next.you)) sending = false;
      if (!myTurn()) {
        raw = null;
        if (!draft) showDraft(null);
      }
      // Hinweis, wenn man dran ist
      const mine = myTurn();
      if (mine && !lastMyTurn) navigator.vibrate?.(80);
      lastMyTurn = mine;

      render();
    },
    destroy() {
      clearInterval(clockTimer);
      clearTimeout(peekTimer);
    },
  };
});
