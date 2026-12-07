/**
 * „TomTelefono“ – Client-UI.
 *
 * Phasen (aus der View):
 *   prep → Host wählt Modus + Zeiten (alle anderen sehen die Einstellungen live)
 *   play → Satz schreiben / Bild malen / Bild beschreiben; „Fertig“ (wieder abwählbar),
 *          läuft die Zeit ab, wird der aktuelle Stand automatisch abgegeben
 *   show → gemeinsame Auflösung im Gruppenchat-Look, Live-Reaktionen per Relay
 *   done → Galerie: alle Alben durchblättern, Bilder und ganze Verläufe speichern
 *
 * Der Aufgabenbereich wird nur neu gebaut, wenn sich der Schritt ändert – sonst würde
 * jede „X ist fertig“-Meldung die Zeichnung bzw. den Text wegwerfen.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, modal, replace } from "../../client/dom";
import { PAD_CSS, createPad, type DrawPad } from "./client-canvas";
import {
  SHOW_CSS,
  albumImage,
  createFlipbook,
  flyEmoji,
  removeFlyLayer,
  renderChat,
  saveFile,
  type ChatOptions,
  type Flipbook,
} from "./client-show";
import {
  AVATARS,
  CHAOS_DRAW_SEC,
  CHAOS_WRITE_SEC,
  DRAW_TIMES,
  MAX_TEXT,
  MODES,
  REACTIONS,
  WRITE_TIMES,
  kindAt,
  stepCount,
  type Mode,
} from "./rules";
import type { Move, PubAlbum, Task, View } from "./server";
import { PROMPTS } from "./words";

const css = (s: string) => s.replace(/\.T-/g, ".tomtelefono-");
/** Klasse mit Spiel-Präfix; weitere Wörter sind Zustands-Modifier (z. B. "msg me" → "tomtelefono-msg me") */
const cls = (s: string) => `tomtelefono-${s}`;

const CSS = css(`
.tomtelefono { display: grid; gap: var(--space-3); -webkit-tap-highlight-color: transparent; }
.tomtelefono button { touch-action: manipulation; }

/* ---------- Statuszeile */
.T-status { scroll-margin-top: calc(72px + env(safe-area-inset-top)); position: relative; overflow: hidden; display: flex; align-items: center; gap: var(--space-3);
  min-height: 58px; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-3); }
.T-status-icon { flex: none; width: 42px; height: 42px; border-radius: 14px; display: grid; place-items: center;
  font-size: 1.4rem; background: linear-gradient(135deg, color-mix(in srgb, var(--fun-5) 35%, var(--surface)), color-mix(in srgb, var(--fun-6) 35%, var(--surface))); }
.T-status-text { flex: 1; min-width: 0; display: grid; line-height: 1.25; }
.T-status-main { font-weight: 800; font-size: 1.05rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.T-status-sub { font-size: .85rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.T-clock { font-weight: 900; font-size: 1.25rem; font-variant-numeric: tabular-nums; min-width: 3.2ch; text-align: right; }
.T-clock.low { color: var(--danger); animation: tomtelefono-pulse 1s infinite; }
.T-bar { position: absolute; left: 0; bottom: 0; height: 5px; width: 100%;
  background: linear-gradient(90deg, var(--fun-4), var(--fun-5)); transform-origin: left; transition: transform .25s linear; }
.T-bar.low { background: var(--danger); }
@keyframes tomtelefono-pulse { 50% { transform: scale(1.12); } }

/* ---------- Vorbereitung */
.T-hero { position: relative; overflow: hidden; text-align: center; padding: var(--space-5) var(--space-4);
  background: linear-gradient(135deg, color-mix(in srgb, var(--fun-5) 28%, var(--surface)), color-mix(in srgb, var(--fun-6) 28%, var(--surface))); }
.T-hero-deco { position: absolute; font-size: 1.5rem; opacity: .55; pointer-events: none; }
.T-hero-deco.a { left: 8%; top: 14%; transform: rotate(-14deg); }
.T-hero-deco.b { right: 9%; top: 20%; transform: rotate(12deg); }
.T-hero-deco.c { left: 25%; top: 9%; transform: rotate(8deg); }
.T-hero-deco.d { right: 25%; top: 7%; transform: rotate(-10deg); }
.T-hero-phone { font-size: 3.2rem; line-height: 1; display: inline-block; animation: tomtelefono-ring 2.4s ease-in-out infinite; }
.T-hero h2 { margin: var(--space-2) 0 0; font-size: 1.9rem; font-weight: 900; letter-spacing: -.02em; }
.T-hero p { margin: var(--space-1) 0 0; color: var(--muted); }
@keyframes tomtelefono-ring { 0%, 50%, 100% { transform: rotate(0); } 5%, 15%, 25% { transform: rotate(-14deg); } 10%, 20%, 30% { transform: rotate(14deg); } }

.T-modes { display: grid; gap: var(--space-2); }
.T-mode { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: var(--space-1) var(--space-3);
  text-align: left; padding: var(--space-3); border-radius: var(--radius-lg); border: 3px solid var(--border);
  background: var(--surface); color: var(--text); cursor: pointer; font: inherit; transition: transform .12s, border-color .12s; }
.T-mode:active { transform: scale(.98); }
.T-mode .ic { grid-row: span 2; font-size: 2rem; width: 52px; height: 52px; display: grid; place-items: center;
  border-radius: 16px; background: color-mix(in srgb, var(--c) 28%, var(--surface)); }
.T-mode strong { font-size: 1.05rem; }
.T-mode span.t { font-size: .85rem; color: var(--muted); }
.T-mode[aria-pressed="true"] { border-color: var(--c); background: color-mix(in srgb, var(--c) 12%, var(--surface)); }
.T-mode:disabled { cursor: default; opacity: 1; }
.T-mode:disabled:not([aria-pressed="true"]) { opacity: .55; }

.T-times { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.T-times .btn { flex: 1; min-width: 0; padding: 0 var(--space-2); white-space: nowrap; }
.T-times .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.T-rules { margin: 0; padding-left: 1.3rem; display: grid; gap: var(--space-1); }
.T-summary { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }

/* ---------- Aufgabe */
.T-task { display: grid; gap: var(--space-3); }
.T-incoming { display: flex; align-items: flex-end; gap: var(--space-2); }
.T-incoming .T-ava { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center;
  font-size: 1.3rem; background: color-mix(in srgb, var(--fun-2) 35%, var(--surface)); }
.T-incoming .bubble { flex: 1; min-width: 0; padding: var(--space-2) var(--space-3); border-radius: 18px 18px 18px 6px;
  background: var(--surface); box-shadow: var(--shadow); animation: tomtelefono-in .45s cubic-bezier(.2, 1.4, .4, 1) both; }
.T-incoming small { display: block; font-size: .75rem; font-weight: 800; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
.T-incoming .say { font-size: 1.25rem; font-weight: 800; line-height: 1.25; overflow-wrap: anywhere; }
.T-incoming .pic { margin-top: 4px; border-radius: 14px; overflow: hidden; aspect-ratio: 4 / 3; background: #fff; }
.T-incoming .pic img { display: block; width: 100%; height: 100%; object-fit: contain; }
.T-incoming .nopic { margin-top: 4px; display: grid; place-items: center; aspect-ratio: 4 / 3; border-radius: 14px;
  background: var(--surface-2); color: var(--muted); font-weight: 700; text-align: center; padding: var(--space-3); }
@keyframes tomtelefono-in { from { opacity: 0; transform: translateY(14px) scale(.94); } to { opacity: 1; transform: none; } }

.T-drawwrap { width: min(100%, max(250px, calc((100dvh - 480px) * 4 / 3))); margin: 0 auto; }
.T-write { display: grid; gap: var(--space-2); }
.T-write textarea { resize: none; min-height: 5.2rem; font-size: 1.15rem; font-weight: 600; line-height: 1.35; }
.T-write-row { display: flex; gap: var(--space-2); align-items: center; }
.T-write-row .count { margin-left: auto; font-size: .8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.T-dice { min-height: 44px; }
.T-dice.roll { animation: tomtelefono-roll .45s ease-out; }
@keyframes tomtelefono-roll { from { transform: rotate(-200deg) scale(.7); } to { transform: none; } }

.T-actions { display: grid; grid-template-columns: 1fr; gap: var(--space-2); }
.T-done-btn { font-size: 1.15rem; }
.T-done-btn.is-ready { background: var(--success); border-color: var(--success); color: var(--on-accent); }

.T-people { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.T-person { position: relative; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center;
  font-size: 1.25rem; background: color-mix(in srgb, var(--c) 30%, var(--surface)); opacity: .5;
  transition: opacity .2s, transform .2s; }
.T-person.ok { opacity: 1; transform: scale(1.06); }
.T-person.ok::after { content: "✓"; position: absolute; right: -3px; bottom: -3px; width: 18px; height: 18px;
  border-radius: 50%; display: grid; place-items: center; font-size: .7rem; font-weight: 900;
  background: var(--success); color: var(--on-accent); }

/* ---------- Show */
.T-showrow { display: flex; gap: var(--space-2); }
.T-showrow .btn { flex: 1; }
.T-dock { position: sticky; bottom: calc(var(--space-2) + env(safe-area-inset-bottom)); z-index: 5;
  display: grid; gap: var(--space-2); padding: var(--space-2) var(--space-3) var(--space-3); }
.T-next { flex: 1; min-height: var(--tap); font-size: 1.05rem; margin: 0; display: grid; place-items: center; text-align: center; }
.T-showrow .T-side { flex: none; width: var(--tap); padding: 0; font-size: 1.1rem; }
.T-progress { display: flex; gap: 4px; }
.T-progress i { flex: 1; height: 5px; border-radius: 3px; background: var(--border); }
.T-progress i.on { background: var(--fun-4); }
.T-progress i.cur { background: var(--accent); }
.T-react { display: flex; justify-content: space-between; gap: 2px; }
.T-react button { flex: 1; height: 46px; border: 0; border-radius: 999px; background: transparent; font-size: 1.55rem;
  cursor: pointer; transition: transform .1s, background .1s; }
.T-react button:active { transform: scale(1.35); background: var(--surface-2); }

/* ---------- Galerie */
.T-albums { display: flex; gap: var(--space-2); overflow-x: auto; padding-bottom: 4px; scrollbar-width: thin; }
.T-albums .btn { flex: none; gap: var(--space-1); }
.T-albums .btn[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }

@media (prefers-reduced-motion: reduce) {
  .T-hero-phone, .T-clock.low, .T-dice.roll { animation: none; }
  .T-incoming .bubble { animation: none; }
  .T-bar, .T-person, .T-mode { transition: none; }
}
`);

const MODE_COLOR: Record<Mode, string> = { klassik: "var(--fun-5)", chaos: "var(--fun-1)", daumenkino: "var(--fun-6)" };

function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("tomtelefono", CSS + PAD_CSS + SHOW_CSS);

  let st: GameUIState<View> | null = null;
  let clockOffset = 0;
  let builtKey = "";

  // Aufgabe
  let pad: DrawPad | null = null;
  let input: HTMLTextAreaElement | null = null;
  let doneBtn: HTMLButtonElement | null = null;
  let people: HTMLElement | null = null;
  let autoSentStep = -1;
  let pendingStep = -1;

  // Show / Galerie
  let flip: Flipbook | null = null;
  let lastShow = { album: -1, shown: 0 };
  let gallery = 0;
  let lastReact = 0;

  // ------------------------------------------------------------ Grundgerüst
  const statusIcon = h("span", { class: cls("status-icon"), "aria-hidden": "true" }, "📞");
  const statusMain = h("span", { class: cls("status-main") });
  const statusSub = h("span", { class: cls("status-sub") });
  const clock = h("span", { class: cls("clock") });
  const bar = h("span", { class: cls("bar") });
  const status = h(
    "div",
    { class: `card ${cls("status")}` },
    statusIcon,
    h("div", { class: cls("status-text") }, statusMain, statusSub),
    clock,
    bar,
  );
  const main = h("div", { class: "stack" });
  const wrap = h("div", { class: "tomtelefono" }, status, main);
  root.append(wrap);

  // ------------------------------------------------------------ Hilfen
  const view = () => st!.view;
  const me = () => st!.you;
  const serverNow = () => Date.now() + clockOffset;
  const isHost = () => view().hostId === me();
  const name = (id: string) => st?.players.find((p) => p.id === id)?.name ?? "?";
  const seat = (id: string) => Math.max(0, view().order.indexOf(id));
  const avatar = (id: string) => AVATARS[seat(id) % AVATARS.length];
  const color = (id: string) => `var(--fun-${(seat(id) % 6) + 1})`;
  const iAmReady = () => view().ready.includes(me());

  function chatOptions(extra: Partial<ChatOptions>): ChatOptions {
    return {
      you: me(),
      mode: view().mode,
      name,
      avatar,
      color,
      assetUrl: api.assetUrl,
      animateFrom: 999,
      typing: null,
      steps: view().steps,
      ...extra,
    };
  }

  // ------------------------------------------------------------ Status + Uhr
  function taskTitle(t: Task): [string, string] {
    if (t.kind === "draw") return view().mode === "daumenkino" ? ["🎞️", "Mal das nächste Bild"] : ["🎨", "Mal das!"];
    return t.step === 0 ? ["✍️", "Schreib einen Satz"] : ["🔍", "Was siehst du?"];
  }

  function renderStatus() {
    const v = view();
    let icon = "📞";
    let mainText = "";
    let sub = "";
    if (v.phase === "prep") {
      mainText = "TomTelefono";
      sub = isHost() ? "Du stellst ein – dann geht’s los" : `${name(v.hostId ?? "")} stellt das Spiel ein …`;
    } else if (v.phase === "play" && v.task) {
      [icon, mainText] = taskTitle(v.task);
      if (iAmReady()) mainText = "✓ Fertig – warte kurz";
      sub = `Runde ${v.step + 1} von ${v.steps} · ${v.ready.length}/${v.order.length} fertig`;
    } else if (v.phase === "show") {
      icon = "🎬";
      mainText = "Die große Auflösung";
      sub = `Album ${(v.show?.album ?? 0) + 1} von ${v.order.length}`;
    } else {
      icon = "🖼️";
      mainText = "Galerie";
      sub = "Blättere durch alle Alben und speichere deine Lieblinge";
    }
    statusIcon.textContent = icon;
    statusMain.textContent = mainText;
    statusSub.textContent = sub;
    tick();
  }

  function tick() {
    if (!st) return;
    const v = view();
    const running = st.phase === "playing" && v.phase === "play";
    if (!running) {
      clock.hidden = true;
      bar.hidden = true;
      return;
    }
    clock.hidden = false;
    if (!v.endsAt) {
      clock.textContent = "∞";
      clock.classList.remove("low");
      bar.hidden = true;
      return;
    }
    const left = v.endsAt - serverNow();
    const kind = kindAt(v.mode, v.step);
    const total =
      (v.mode === "chaos" ? (kind === "draw" ? CHAOS_DRAW_SEC : CHAOS_WRITE_SEC) : kind === "draw" ? v.drawSec : v.writeSec) * 1000;
    const low = left < 10_000;
    clock.textContent = fmtTime(left);
    clock.classList.toggle("low", low && left > 0);
    bar.hidden = false;
    bar.classList.toggle("low", low);
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left / Math.max(1, total)))})`;
    // Zeit um → aktuellen Stand automatisch abgeben (der Server wartet noch kurz)
    if (left <= 400 && !iAmReady() && autoSentStep !== v.step && v.task) {
      autoSentStep = v.step;
      submit(true);
    }
  }
  const timer = window.setInterval(tick, 250);

  // ------------------------------------------------------------ Vorbereitung
  function prepView(): HTMLElement[] {
    const v = view();
    const host = isHost();
    const n = v.order.length;
    const steps = stepCount(v.mode, n);
    const set = (m: Move) => api.sendMove(m);

    const modes = h(
      "div",
      { class: cls("modes") },
      MODES.map((m) =>
        h(
          "button",
          {
            class: cls("mode"),
            type: "button",
            style: `--c:${MODE_COLOR[m.id]}`,
            "aria-pressed": String(v.mode === m.id),
            disabled: !host,
            onclick: () => set({ type: "settings", mode: m.id }),
          },
          h("span", { class: "ic" }, m.icon),
          h("strong", null, m.name),
          h("span", { class: "t" }, m.text),
        ),
      ),
    );

    const timeRow = (label: string, list: number[], cur: number, key: "drawSec" | "writeSec") =>
      h(
        "div",
        { class: "stack" },
        h("span", { class: "label" }, label),
        h(
          "div",
          { class: cls("times") },
          list.map((s) =>
            h(
              "button",
              {
                class: "btn",
                type: "button",
                "aria-pressed": String(cur === s),
                disabled: !host,
                onclick: () => set({ type: "settings", [key]: s }),
              },
              s === 0 ? "∞" : `${s} s`,
            ),
          ),
        ),
      );

    const times =
      v.mode === "chaos"
        ? h("p", { class: "muted center" }, `🌪️ Chaos: ${CHAOS_DRAW_SEC} s malen, ${CHAOS_WRITE_SEC} s schreiben – keine Gnade!`)
        : h(
            "div",
            { class: "stack" },
            timeRow("🎨 Zeichenzeit", DRAW_TIMES, v.drawSec, "drawSec"),
            v.mode === "daumenkino" ? null : timeRow("✍️ Schreibzeit", WRITE_TIMES, v.writeSec, "writeSec"),
          );

    const draws = Array.from({ length: steps }, (_, s) => kindAt(v.mode, s)).filter((k) => k === "draw").length;
    return [
      h(
        "div",
        { class: `card ${cls("hero")}` },
        ["a:💬", "b:🎨", "c:✏️", "d:😂"].map((d) => h("span", { class: `${cls("hero-deco")} ${d[0]}`, "aria-hidden": "true" }, d.slice(2))),
        h("span", { class: cls("hero-phone"), "aria-hidden": "true" }, "📞"),
        h("h2", null, "TomTelefono"),
        h("p", null, "Stille Post mit Stift: Was am Ende rauskommt, weiß keiner."),
      ),
      h(
        "div",
        { class: "card stack" },
        h("span", { class: "label" }, host ? "Spielmodus wählen" : "Spielmodus"),
        modes,
        times,
        h(
          "div",
          { class: cls("summary") },
          h("span", { class: "chip" }, `👥 ${n} Spieler`),
          h("span", { class: "chip" }, `📒 ${steps} Einträge pro Album`),
          h("span", { class: "chip" }, `🎨 ${draws}× malen`),
        ),
      ),
      h(
        "div",
        { class: "card stack" },
        h("h2", { class: "h2" }, "So geht’s"),
        h(
          "ol",
          { class: cls("rules") },
          v.mode === "daumenkino"
            ? [
                h("li", null, "Jeder denkt sich ein Thema für einen kleinen Trickfilm aus."),
                h("li", null, "Dann malt jeder ein Bild weiter – das vorige schimmert durch."),
                h("li", null, "Bei der Auflösung laufen alle Filme als Daumenkino ab. 🎞️"),
              ]
            : [
                h("li", null, "Schreib einen möglichst verrückten Satz."),
                h("li", null, "Du bekommst einen Satz? Mal ihn! Ein Bild? Beschreib, was du siehst."),
                h("li", null, "Du siehst immer nur den letzten Eintrag – Chaos garantiert."),
                h("li", null, "Am Ende deckt ihr alles gemeinsam im Gruppenchat auf. 😂"),
              ],
        ),
        host
          ? h(
              "button",
              { class: "btn btn-primary btn-lg", type: "button", onclick: () => api.sendMove({ type: "go" }) },
              "📞 Anrufen – los geht’s!",
            )
          : h("p", { class: "center muted" }, `Warte auf ${name(v.hostId ?? "")} …`),
      ),
    ];
  }

  // ------------------------------------------------------------ Spielen
  function incoming(label: string, content: HTMLElement | string, icon = "📩"): HTMLElement {
    return h(
      "div",
      { class: cls("incoming") },
      h("span", { class: cls("ava"), "aria-hidden": "true" }, icon),
      h("div", { class: "bubble" }, h("small", null, label), content),
    );
  }

  function prevPicture(t: Task): HTMLElement {
    return t.prev?.img
      ? h("div", { class: "pic" }, h("img", { src: api.assetUrl(t.prev.img), alt: "Bild zum Beschreiben" }))
      : h("div", { class: "nopic" }, "🫥 Hier wurde nichts gemalt – denk dir einfach was aus!");
  }

  function playView(t: Task): HTMLElement[] {
    const v = view();
    destroyPad();
    input = null;
    const parts: HTMLElement[] = [];

    if (t.kind === "draw") {
      pad = createPad();
      if (v.mode === "daumenkino") {
        const frame = t.step;
        const frames = v.steps - 1;
        parts.push(
          incoming(
            `🎞️ Bild ${frame} von ${frames}`,
            h("div", { class: "say" }, t.title ? `Thema: ${t.title}` : "Freies Thema"),
            "🎬",
          ),
        );
        if (t.prev?.img) pad.setOnion(api.assetUrl(t.prev.img));
        parts.push(
          h(
            "p",
            { class: "small muted center" },
            t.prev?.img ? "Das vorige Bild schimmert durch – mal es ein kleines Stück weiter!" : "Du malst das allererste Bild des Films.",
          ),
        );
      } else {
        parts.push(
          incoming(
            "📩 Neue Nachricht – mal das:",
            t.prev && !t.prev.missing
              ? h("div", { class: "say" }, `„${t.prev.text}“`)
              : h("div", { class: "say" }, "🤐 Hier fehlt der Satz – mal einfach was Verrücktes!"),
          ),
        );
      }
      if (t.mine?.img) pad.loadBase(api.assetUrl(t.mine.img));
      parts.push(h("div", { class: cls("drawwrap") }, pad.board), pad.tools);
    } else {
      const area = h("textarea", {
        class: "input",
        rows: 2,
        maxlength: MAX_TEXT,
        autocomplete: "off",
        autocapitalize: "sentences",
        enterkeyhint: "done",
        placeholder: t.step === 0 ? "z. B. Ein Pinguin verkauft Eis am Nordpol" : "Ich sehe …",
      }) as HTMLTextAreaElement;
      input = area;
      const count = h("span", { class: "count" });
      const updCount = () => (count.textContent = `${area.value.length}/${MAX_TEXT}`);
      area.addEventListener("input", updCount);
      area.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (!iAmReady()) submit(false);
        }
      });
      area.value = t.mine && !t.mine.missing ? t.mine.text : (t.suggest ?? "");
      updCount();

      if (t.step === 0) {
        const dice = h("button", { class: `btn btn-ghost ${cls("dice")}`, type: "button" }, "🎲 Zufalls-Idee");
        dice.addEventListener("click", () => {
          let p = area.value;
          for (let i = 0; i < 5 && p === area.value; i++) p = PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
          area.value = p;
          updCount();
          dice.classList.remove("roll");
          void dice.offsetWidth;
          dice.classList.add("roll");
        });
        parts.push(
          incoming(
            v.mode === "daumenkino" ? "🎬 Worum geht’s in deinem Trickfilm?" : "📞 Du startest die Kette!",
            h(
              "div",
              { class: "say" },
              v.mode === "daumenkino"
                ? "Denk dir ein Thema aus, das sich gut bewegt."
                : t.suggest
                  ? "Chaos-Idee ist schon drin – ändern erlaubt!"
                  : "Schreib einen möglichst absurden Satz.",
            ),
            "☎️",
          ),
          h("div", { class: cls("write") }, area, h("div", { class: cls("write-row") }, dice, count)),
        );
      } else {
        parts.push(
          incoming("📩 Neue Nachricht – was ist das?", prevPicture(t), "🖼️"),
          h("div", { class: cls("write") }, area, h("div", { class: cls("write-row") }, h("span", { class: "small muted" }, "Beschreib es in einem Satz."), count)),
        );
      }
    }

    doneBtn = h("button", { class: `btn btn-primary btn-lg ${cls("done-btn")}`, type: "button" }) as HTMLButtonElement;
    doneBtn.addEventListener("click", () => (iAmReady() ? unready() : submit(false)));
    people = h("div", { class: cls("people") });
    const actions = h("div", { class: cls("actions") }, doneBtn);
    const extra: HTMLElement[] = [];
    if (isHost()) {
      extra.push(
        h(
          "button",
          {
            class: "btn btn-ghost small",
            type: "button",
            onclick: () =>
              confirmBox(
                "Runde beenden? ⏭",
                "Wer noch nicht fertig ist, wird übersprungen – gut, wenn jemand weg ist.",
                "Runde beenden",
                () => api.sendMove({ type: "skip" }),
              ),
          },
          "⏭ Nicht mehr warten",
        ),
      );
    }
    return [h("div", { class: `card ${cls("task")}` }, ...parts), actions, h("div", { class: "card stack" }, people, ...extra)];
  }

  function refreshTask() {
    const v = view();
    const ready = iAmReady();
    const waiting = pendingStep === v.step && !ready;
    pad?.setLocked(ready || waiting);
    if (input) input.disabled = ready || waiting;
    if (doneBtn) {
      const timeUp = !!v.endsAt && serverNow() >= v.endsAt;
      doneBtn.classList.toggle("is-ready", ready);
      doneBtn.disabled = waiting || (ready && timeUp);
      doneBtn.textContent = waiting ? "Wird gesendet …" : ready ? "✓ Fertig – tippen zum Ändern" : "✓ Fertig!";
    }
    if (people) {
      replace(
        people,
        v.order.map((id) =>
          h(
            "span",
            { class: cls(`person${v.ready.includes(id) ? " ok" : ""}`), style: `--c:${color(id)}`, title: name(id) },
            avatar(id),
          ),
        ),
      );
    }
  }

  function submit(auto: boolean) {
    const v = view();
    const t = v.task;
    if (!t || pendingStep === v.step) return;
    if (t.kind === "text") {
      const text = (input?.value ?? "").trim();
      if (!text && !auto) {
        api.toast("Schreib erst etwas 🙂");
        input?.focus();
        return;
      }
      input?.blur();
      api.sendMove({ type: "submit", step: v.step, text });
    } else {
      const img = pad?.exportImage(v.maxChars) ?? null;
      if (img === null && !auto) {
        api.toast("Mal erst etwas 🎨");
        return;
      }
      if (img === "") {
        if (!auto) return api.toast("Das Bild ist zu detailreich – lösch ein paar Kleinigkeiten 🙈");
        api.sendMove({ type: "submit", step: v.step, img: null });
      } else api.sendMove({ type: "submit", step: v.step, img });
    }
    pendingStep = v.step;
    refreshTask();
    // Falls der Server ablehnt, wieder freigeben
    const step = v.step;
    setTimeout(() => {
      if (pendingStep === step) {
        pendingStep = -1;
        if (st) refreshTask();
      }
    }, 5000);
  }

  function unready() {
    api.sendMove({ type: "unready", step: view().step });
  }

  function destroyPad() {
    pad?.destroy();
    pad = null;
  }

  function confirmBox(title: string, text: string, ok: string, action: () => void) {
    const close = modal(
      h(
        "div",
        { class: "stack center" },
        h("h2", { class: "h2" }, title),
        h("p", { class: "muted" }, text),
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
                action();
              },
            },
            ok,
          ),
        ),
      ),
    );
  }

  // ------------------------------------------------------------ Show
  function react(emoji: string) {
    const now = Date.now();
    if (now - lastReact < 200) return;
    lastReact = now;
    flyEmoji(emoji);
    api.relay({ r: emoji });
  }

  function reactionRow(): HTMLElement {
    return h(
      "div",
      { class: cls("react"), role: "group", "aria-label": "Reaktionen" },
      REACTIONS.map((e) => h("button", { type: "button", "aria-label": `Reaktion ${e}`, onclick: () => react(e) }, e)),
    );
  }

  function showView(): HTMLElement[] {
    const v = view();
    const s = v.show!;
    const album = v.albums[s.album];
    const sameAlbum = lastShow.album === s.album;
    const animateFrom = sameAlbum ? lastShow.shown : 0;
    const forward = !sameAlbum || s.shown > lastShow.shown;
    lastShow = { album: s.album, shown: s.shown };
    if (s.nextImg) new Image().src = api.assetUrl(s.nextImg);

    flip?.stop();
    flip = createFlipbook({ assetUrl: api.assetUrl, name });
    const chat = renderChat(
      album,
      chatOptions({ animateFrom: forward ? animateFrom : 999, typing: s.nextBy && s.nextKind ? { by: s.nextBy, kind: s.nextKind } : null }),
      flip,
    );

    const owner = album.owner;
    const canNext = isHost() || owner === me();
    const lastAlbum = s.album >= v.order.length - 1;
    const albumDone = s.shown >= v.steps;
    const nextLabel = !albumDone
      ? v.mode === "daumenkino"
        ? "🎞️ Film ab!"
        : "👉 Weiter"
      : lastAlbum
        ? "🖼️ Galerie"
        : "📒 Nächstes Album";
    const progress = h(
      "div",
      { class: cls("progress"), "aria-hidden": "true" },
      v.order.map((_, i) => h("i", { class: i < s.album ? "on" : i === s.album ? "cur" : "" })),
    );
    const nextBtn = canNext
      ? h("button", { class: `btn btn-primary ${cls("next")}`, type: "button", onclick: () => api.sendMove({ type: "next" }) }, nextLabel)
      : h(
          "p",
          { class: `muted ${cls("next")}` },
          `👆 ${owner === v.hostId || !v.hostId ? name(owner) : `${name(owner)} oder ${name(v.hostId)}`} blättert weiter …`,
        );
    const row = isHost()
      ? h(
          "div",
          { class: cls("showrow") },
          h(
            "button",
            {
              class: `btn btn-ghost ${cls("side")}`,
              type: "button",
              "aria-label": "Zurück",
              title: "Zurück",
              disabled: s.album === 0 && s.shown <= 1,
              onclick: () => api.sendMove({ type: "back" }),
            },
            "◀",
          ),
          nextBtn,
          h(
            "button",
            {
              class: `btn btn-ghost ${cls("side")}`,
              type: "button",
              "aria-label": "Show beenden – zur Galerie",
              title: "Zur Galerie",
              onclick: () =>
                confirmBox("Show beenden?", "Ihr landet direkt in der Galerie.", "Zur Galerie", () => api.sendMove({ type: "finish" })),
            },
            "⏭",
          ),
        )
      : h("div", { class: cls("showrow") }, nextBtn);
    // Dock unten: Fortschritt, Reaktionen, Weiter – klebt am Bildschirmrand, der Chat läuft darunter durch
    const ctl = h("div", { class: `card ${cls("dock")}` }, progress, reactionRow(), row);
    return [chat, ctl];
  }

  // ------------------------------------------------------------ Galerie
  async function saveDrawing(key: string, by: string) {
    try {
      const res = await fetch(api.assetUrl(key));
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const ext = blob.type.includes("webp") ? "webp" : blob.type.includes("png") ? "png" : "jpg";
      await saveFile(blob, `tomtelefono-${name(by).replace(/[^\p{L}\p{N}]+/gu, "_")}.${ext}`);
    } catch {
      api.toast("Speichern hat nicht geklappt 😕");
    }
  }

  async function saveAlbum(album: PubAlbum, btn: HTMLButtonElement) {
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = "⏳ Wird gemalt …";
    try {
      const blob = await albumImage(album, chatOptions({}));
      if (!blob) throw new Error();
      await saveFile(blob, `tomtelefono-album-${name(album.owner).replace(/[^\p{L}\p{N}]+/gu, "_")}.png`);
    } catch {
      api.toast("Speichern hat nicht geklappt 😕");
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }

  function galleryView(): HTMLElement[] {
    const v = view();
    if (!v.albums.length) return [];
    gallery = Math.min(gallery, v.albums.length - 1);
    const album = v.albums[gallery];
    flip?.stop();
    flip = createFlipbook({ assetUrl: api.assetUrl, name });
    const pick = (i: number) => {
      gallery = (i + v.albums.length) % v.albums.length;
      builtKey = "";
      render();
      wrap.scrollIntoView({ behavior: "auto", block: "start" });
    };
    const tabs = h(
      "div",
      { class: cls("albums") },
      v.albums.map((a, i) =>
        h(
          "button",
          { class: "btn btn-ghost", type: "button", "aria-pressed": String(i === gallery), onclick: () => pick(i) },
          avatar(a.owner),
          a.owner === me() ? "Du" : name(a.owner),
        ),
      ),
    );
    const saveBtn = h("button", { class: "btn btn-primary", type: "button" }, "💾 Ganzes Album als Bild") as HTMLButtonElement;
    saveBtn.addEventListener("click", () => saveAlbum(album, saveBtn));
    return [
      h("div", { class: "card stack" }, h("span", { class: "label" }, "📒 Alben"), tabs),
      renderChat(album, chatOptions({ onSave: (key, by) => void saveDrawing(key, by) }), flip),
      h(
        "div",
        { class: "card stack" },
        saveBtn,
        h(
          "div",
          { class: cls("showrow") },
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => pick(gallery - 1) }, "◀ Voriges"),
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => pick(gallery + 1) }, "Nächstes ▶"),
        ),
        h("p", { class: "small muted center" }, "Tipp: 💾 an einem Bild speichert nur dieses Kunstwerk."),
      ),
    ];
  }

  // ------------------------------------------------------------ Rendern
  function render() {
    if (!st) return;
    const v = view();
    let key: string;
    if (v.phase === "prep") key = `prep:${v.mode}:${v.drawSec}:${v.writeSec}:${v.hostId}`;
    else if (v.phase === "play") key = `play:${v.step}`;
    else if (v.phase === "show") key = `show:${v.show?.album}:${v.show?.shown}`;
    else key = `done:${gallery}:${v.albums.length}`;

    if (key !== builtKey) {
      builtKey = key;
      if (v.phase !== "play") destroyPad();
      if (v.phase !== "show" && v.phase !== "done") {
        flip?.stop();
        flip = null;
      }
      if (v.phase === "prep") replace(main, prepView());
      else if (v.phase === "play" && v.task) {
        pendingStep = -1;
        replace(main, playView(v.task));
        // neue Aufgabe: nach oben holen (Statuszeile + Auftrag sichtbar)
        requestAnimationFrame(() => status.scrollIntoView({ block: "start", behavior: "auto" }));
      } else if (v.phase === "show" && v.show) replace(main, showView());
      else if (v.phase === "done") replace(main, galleryView());
      else replace(main);
    }
    if (v.phase === "play") refreshTask();
    renderStatus();
  }

  return {
    update(next) {
      const prevStep = st?.view.step;
      st = next;
      clockOffset = next.view.serverNow - Date.now();
      if (next.view.ready.includes(next.you) || prevStep !== next.view.step) pendingStep = -1;
      render();
    },
    relay(_from, data) {
      const r = (data as { r?: unknown } | null)?.r;
      if (typeof r === "string" && REACTIONS.includes(r)) flyEmoji(r);
    },
    destroy() {
      clearInterval(timer);
      destroyPad();
      flip?.stop();
      removeFlyLayer();
    },
  };
});
