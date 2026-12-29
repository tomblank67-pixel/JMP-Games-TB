/**
 * „StöffStöff“ – Seite im Raum: Vorbereitung (Modus, Karte, Plätze, Waffe, Frisur) und
 * bildschirmfüllender Kampf (client-kampf.ts). Verbindet den Netz-Teil (client-netz.ts) mit
 * Relay und Server-Zügen: Der Taktgeber meldet Punkte bzw. Ziel, der Server entscheidet den Sieg.
 */
import { defineClient } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import type { Match, Move, View } from "./server";
import { FIGUR } from "./client-figur";
import { starteKampf } from "./client-kampf";
import { Netz, type World } from "./client-netz";
import { TON } from "./client-sound";
import { SIM } from "./logic";
import {
  BOT_NAME,
  DEFAULT_LOOK,
  FARBNAME,
  HAARE,
  KARTEN,
  PUNKTE,
  WAFFEN,
  WER_KURZ,
  WER_NAME,
  farbe,
  ohneBots,
  plaetze,
  pointsOf,
  teamOf,
  werOf,
  type Bots,
  type Config,
  type Look,
  type Wer,
} from "./rules";

/** Farben, die zum gezeichneten Bild gehören (Tusche-Kontur und Bedienfeld) – Bildinhalt, daher fest */
const BILD = { ink: "#17353d", feld: "#0a606c", hell: "#d9f8f0", schild: "#5ec8ff", muede: "#ff8a6a", leer: "#a9c3cc", dash: "#8ff6ff" };

const CSS = `
@font-face { font-family: "Wurm Lilita"; src: url("/wurmfutter/lilita-one.woff2") format("woff2"); font-display: swap; }
.wurmfutter { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
.wurmfutter .card { min-width: 0; }
.wurmfutter .stack { grid-template-columns: minmax(0, 1fr); }
.wurmfutter .segmented button { padding: 2px; min-width: 0; }
.wurmfutter .segmented button:disabled { opacity: .4; cursor: default; }
.wurmfutter-los { position: sticky; bottom: calc(10px + env(safe-area-inset-bottom)); z-index: 2; }
.wurmfutter h3, .wurmfutter .h2 { margin: 0; }
.wurmfutter-karten { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-2); }
.wurmfutter-karte { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 4px 4px 8px; border-radius: var(--radius); border: 3px solid transparent; background: var(--surface-2); color: var(--text); font: inherit; font-weight: 700; font-size: clamp(.72rem, 3.4vw, .85rem); cursor: pointer; touch-action: manipulation; text-align: center; min-width: 0; }
.wurmfutter-karte img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: calc(var(--radius) - 6px); display: block; }
.wurmfutter-karte[aria-pressed="true"] { border-color: var(--accent); background: var(--surface); }
.wurmfutter-karte:disabled { cursor: default; opacity: 1; }
.wurmfutter-plaetze { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.wurmfutter-platz { display: flex; align-items: center; gap: var(--space-2); min-height: 60px; padding: 4px 10px 4px 4px; border: 0; border-radius: var(--radius); background: color-mix(in srgb, var(--f) 32%, var(--surface)); color: var(--text); font: inherit; font-weight: 700; text-align: left; min-width: 0; touch-action: manipulation; }
button.wurmfutter-platz { cursor: pointer; }
.wurmfutter-platz.frei { background: var(--surface-2); color: var(--muted); }
.wurmfutter-platz.ich { box-shadow: inset 0 0 0 3px var(--f); }
.wurmfutter-platz span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wurmfutter-platz small { display: block; font-weight: 500; }
.wurmfutter-platz canvas { width: 50px; height: 50px; flex: none; }
.wurmfutter-team { grid-column: 1 / -1; font-weight: 700; }
.wurmfutter-haare { display: flex; gap: var(--space-1); overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; padding: 2px; }
.wurmfutter-haare::-webkit-scrollbar { display: none; }
.wurmfutter-haare button { flex: 0 0 56px; height: 56px; padding: 0; display: grid; place-items: center; border: 3px solid transparent; border-radius: var(--radius); background: var(--surface-2); color: var(--text); font: inherit; font-weight: 700; cursor: pointer; }
.wurmfutter-haare button[aria-pressed="true"] { border-color: var(--accent); background: var(--surface); }
.wurmfutter-haare canvas { width: 48px; height: 48px; display: block; }
.wurmfutter-hilfe summary { min-height: var(--tap); display: flex; align-items: center; font-weight: 700; cursor: pointer; }
.wurmfutter-hilfe summary::after { content: "+"; margin-left: auto; font-size: 1.4rem; } .wurmfutter-hilfe[open] summary::after { content: "–"; }
.wurmfutter-hilfe-titel { margin: var(--space-3) 0 var(--space-1); font-size: .85rem; font-weight: 700; opacity: .7; }
.wurmfutter-hilfe dl { display: grid; grid-template-columns: 6.2rem 1fr; gap: 8px 14px; margin: 0; font-size: .95rem; }
.wurmfutter-hilfe dt { font-weight: 700; } .wurmfutter-hilfe dd { margin: 0; }
.wurmfutter-stand { display: grid; gap: var(--space-2); }
.wurmfutter-stand div { display: flex; justify-content: space-between; padding: 8px 12px; border-radius: var(--radius); background: color-mix(in srgb, var(--f) 32%, var(--surface)); font-weight: 700; }

/* ---------- Kampf (bildschirmfüllend) ---------- */
.wurmfutter-spiel { position: fixed; inset: 0; z-index: 40; display: flex; flex-direction: column; overflow: hidden; background: var(--w-feld); color: var(--w-ink); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; overscroll-behavior: none; }
.wurmfutter-spiel[hidden], .wurmfutter-spiel [hidden] { display: none !important; }
.wurmfutter-spiel button:not(.btn) { font: inherit; color: inherit; border: 0; cursor: pointer; touch-action: manipulation; }
.wurmfutter-buehne { position: relative; flex: 1; min-height: 0; overflow: hidden; }
.wurmfutter-buehne canvas { display: block; width: 100%; height: 100%; }
.wurmfutter-hud { position: absolute; z-index: 2; inset: calc(8px + env(safe-area-inset-top)) calc(10px + env(safe-area-inset-right)) auto calc(10px + env(safe-area-inset-left)); display: flex; gap: 8px; align-items: flex-start; pointer-events: none; }
.wurmfutter-punkte { flex: 1; display: flex; gap: 6px; min-width: 0; }
.wurmfutter-punkte b { font: 400 34px/1 "Wurm Lilita", Impact, sans-serif; min-width: 62px; max-width: 120px; padding: 4px 9px 5px; text-align: center; border-radius: 16px 19px 14px 20px; background: var(--f); box-shadow: 0 4px 0 rgb(0 0 0 / .35); }
.wurmfutter-punkte b.ich { outline: 3px solid white; }
.wurmfutter-punkte small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 12px/1.25 system-ui, sans-serif; }
.wurmfutter-spiel.vier .wurmfutter-punkte b { font-size: 26px; min-width: 0; flex: 0 1 74px; padding: 4px 6px; }
.wurmfutter-spiel.team .wurmfutter-punkte b { flex: 0 1 130px; max-width: 150px; }
.wurmfutter-spiel.lauf .wurmfutter-punkte b span { display: none; }
.wurmfutter-punkte b.hit { animation: wurmfutter-hit .38s; }
@keyframes wurmfutter-hit { 30% { transform: scale(1.3) rotate(-5deg); } }
.wurmfutter-knopf { pointer-events: auto; flex: none; width: 48px; height: 48px; padding: 0; border-radius: 15px; background: white; box-shadow: 0 4px 0 rgb(0 0 0 / .35); display: grid; place-items: center; }
.wurmfutter-knopf svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
.wurmfutter-knopf .weg { display: none; } .wurmfutter-knopf.aus .weg { display: inline; } .wurmfutter-knopf.aus .an { display: none; }
.wurmfutter-pad { display: none; position: relative; touch-action: none; }
.wurmfutter-spiel.touch .wurmfutter-pad { display: block; height: min(41%, 300px); padding-bottom: env(safe-area-inset-bottom); }
.wurmfutter-feld { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
.wurmfutter-stick, .wurmfutter-daumen { position: absolute; left: 26%; top: 50%; border-radius: 50%; pointer-events: none; transform: translate(-50%, -50%); }
.wurmfutter-stick { width: 128px; height: 128px; border: 5px solid rgb(255 255 255 / .5); background: rgb(255 255 255 / .12); }
.wurmfutter-daumen { width: 58px; height: 58px; background: white; box-shadow: 0 5px 0 rgb(0 0 0 / .35); }
.wurmfutter-akt { position: absolute; display: grid; place-items: center; border-radius: 50%; pointer-events: none; font: 400 19px/1 "Wurm Lilita", Impact, sans-serif; box-shadow: 0 7px 0 rgb(0 0 0 / .4); }
.wurmfutter-akt.on { transform: translateY(5px); box-shadow: 0 2px 0 rgb(0 0 0 / .4); }
.wurmfutter-akt.a { --cd: 100%; width: 104px; height: 104px; right: 20px; bottom: calc(22px + env(safe-area-inset-bottom)); background: linear-gradient(0deg, var(--ich) var(--cd), color-mix(in srgb, var(--ich) 45%, gray) var(--cd)); }
.wurmfutter-akt.a.warte { color: color-mix(in srgb, var(--w-ink) 60%, transparent); }
.wurmfutter-akt.j { width: 84px; height: 84px; right: 30px; bottom: calc(142px + env(safe-area-inset-bottom)); background: white; }
.wurmfutter-akt.j.dash { background: var(--w-dash); }
.wurmfutter-akt.b { --sh: 100%; width: 80px; height: 80px; right: 132px; bottom: calc(62px + env(safe-area-inset-bottom)); background: linear-gradient(0deg, var(--w-schild) var(--sh), var(--w-leer) var(--sh)); }
.wurmfutter-akt.b.zu { background: var(--w-leer); color: color-mix(in srgb, var(--w-ink) 45%, transparent); }
.wurmfutter-akt.b.muede { background: linear-gradient(0deg, var(--w-muede) var(--sh), var(--w-leer) var(--sh)); }
.wurmfutter-spiel:is(.vorbei, .menue) .wurmfutter-pad > :not(.wurmfutter-feld) { visibility: hidden; }
@media (orientation: landscape) {
  .wurmfutter-spiel.touch .wurmfutter-pad { position: absolute; inset: 0; height: auto; padding: 0; }
  .wurmfutter-feld { display: none; }
  .wurmfutter-stick, .wurmfutter-daumen { left: calc(104px + env(safe-area-inset-left)); top: calc(100% - 96px); }
  .wurmfutter-stick { opacity: .75; }
  .wurmfutter-akt { opacity: .74; }
  .wurmfutter-akt.a { right: calc(18px + env(safe-area-inset-right)); bottom: 18px; }
  .wurmfutter-akt.j { right: calc(34px + env(safe-area-inset-right)); bottom: 136px; }
  .wurmfutter-akt.b { right: calc(132px + env(safe-area-inset-right)); bottom: 26px; }
}
.wurmfutter-lauf { display: none; position: absolute; z-index: 1; left: 0; right: 0; top: calc(68px + env(safe-area-inset-top)); justify-items: center; gap: 6px; pointer-events: none; }
.wurmfutter-spiel.lauf .wurmfutter-lauf { display: grid; }
.wurmfutter-weg { display: flex; gap: 5px; }
.wurmfutter-weg i { width: 26px; height: 10px; border-radius: 5px; background: rgb(255 255 255 / .55); box-shadow: 0 0 0 2.5px var(--w-ink); }
.wurmfutter-weg i.da { background: var(--f, white); transform: scaleY(1.5); }
.wurmfutter-lauftext { background: var(--w-ink); color: white; font: 400 16px/1 "Wurm Lilita", Impact, sans-serif; padding: 6px 12px; border-radius: 11px; }
.wurmfutter-lauftext.frei { background: var(--f); color: var(--w-ink); }
.wurmfutter-zahl { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; font: 400 min(38vw, 30vh)/1 "Wurm Lilita", Impact, sans-serif; color: white; -webkit-text-stroke: 14px var(--w-ink); paint-order: stroke fill; opacity: 0; }
.wurmfutter-zahl.an { animation: wurmfutter-zahl 1.05s ease-out; }
@keyframes wurmfutter-zahl { 0% { opacity: 0; transform: scale(1.7); } 18% { opacity: 1; transform: scale(1); } 75% { opacity: 1; } 100% { opacity: 0; transform: scale(.85); } }
.wurmfutter-warten { position: absolute; left: 50%; top: 32%; transform: translate(-50%, -50%); background: var(--w-ink); color: white; font-weight: 700; padding: 10px 16px; border-radius: 14px; }
.wurmfutter-ende, .wurmfutter-menue { display: none; position: absolute; inset: 0; z-index: 4; }
.wurmfutter-spiel.ende .wurmfutter-ende { display: grid; }
.wurmfutter-ende { place-content: center; justify-items: center; gap: 8px; padding: 16px; text-align: center; animation: wurmfutter-rein .3s; }
.wurmfutter-ende b { font: 400 clamp(40px, 12vw, 72px)/1 "Wurm Lilita", Impact, sans-serif; color: var(--f); -webkit-text-stroke: 10px var(--w-ink); paint-order: stroke fill; }
.wurmfutter-ende span { background: var(--w-ink); color: white; font-weight: 700; border-radius: 12px; padding: 6px 14px; }
.wurmfutter-spiel .wurmfutter-ende button { min-height: 56px; margin-top: 8px; padding: 0 28px; border-radius: 18px; background: white; font: 400 22px/1 "Wurm Lilita", Impact, sans-serif; box-shadow: 0 5px 0 rgb(0 0 0 / .4); }
@keyframes wurmfutter-rein { from { opacity: 0; transform: scale(.85); } }
.wurmfutter-spiel.menue .wurmfutter-menue { display: flex; }
.wurmfutter-menue { overflow: auto; background: rgb(0 0 0 / .4); touch-action: pan-y; padding: calc(16px + env(safe-area-inset-top)) 14px calc(16px + env(safe-area-inset-bottom)); }
.wurmfutter-blatt { width: min(100%, 440px); margin: auto; display: grid; gap: 10px; background: var(--surface); color: var(--text); border-radius: var(--radius-lg); padding: var(--space-4); touch-action: pan-y; }
.wurmfutter-blatt .btn { width: 100%; }
@media (prefers-reduced-motion: reduce) { .wurmfutter-punkte b.hit, .wurmfutter-ende { animation: none; } }
`;

const MENU_SVG = '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
const TON_SVG = '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10z"/><path class="an" d="M17 9q2 3 0 6"/><path class="weg" d="M17 10l4 4m0-4l-4 4"/></svg>';

const STORE = "jmp.wurmfutter";
/** So lange auf die Welt der anderen warten, wenn die Seite neu geladen wurde (ms) */
const WAIT_WORLD_MS = 2000;
/** Taktgeber: höchstens so oft melden, wenn der Server noch nicht geantwortet hat (ms) */
const RESEND_MS = 1500;

export default defineClient<View, Move>((root, api) => {
  injectStyle("wurmfutter", CSS);
  void document.fonts?.load('20px "Wurm Lilita"');
  const touch = matchMedia("(pointer: coarse)").matches;
  try {
    TON.set((JSON.parse(localStorage.getItem(STORE) ?? "{}") as { ton?: boolean }).ton !== false);
  } catch {
    /* ohne Speicher */
  }

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  let roomPhase = "playing";
  let offset = 0;
  /** Kampf kurz verkleinert, um an die Raum-Ansicht (Spieler entfernen, verlassen) zu kommen */
  let small = false;
  let hairScroll = 0;

  const page = h("div", { class: "wurmfutter" });
  root.append(page);

  const serverNow = () => Date.now() + offset;
  const isHost = () => view?.hostId === you;
  const nameOf = (id: string | null | undefined) => (id ? (players.find((p) => p.id === id)?.name ?? "?") : "Bot");

  // ------------------------------------------------------------------ Kampf

  interface Fight {
    el: HTMLElement;
    netz: Netz;
    kampf: ReturnType<typeof starteKampf>;
    match: Match;
    me: number;
    over: boolean;
    lostAt: number;
    doneAt: number;
    sent: string;
    sentAt: number;
  }
  let fight: Fight | null = null;

  function newWorld(v: View): World {
    const m = v.match!;
    const c = v.config;
    const w = SIM.create({
      seed: m.seed,
      stop: 8,
      map: c.karte,
      mode: c.modus,
      goal: c.modus === "arena" ? c.punkte : 0,
      team: m.team,
      extra: c.extra,
      wpn: m.figs.map((f) => f.waffe),
    }) as unknown as World & { score: number[] };
    w.score = [...v.score];
    return w;
  }

  /** Wer ist ein verbundener Mensch? */
  const humans = (v: View) =>
    v.match!.figs.map((f) => f.id !== null && (f.id === you || !!players.find((p) => p.id === f.id)?.connected));

  function startFight(v: View): void {
    const m = v.match!;
    const me = m.figs.findIndex((f) => f.id === you);
    if (me < 0) return;
    const who = humans(v);
    const others = who.some((x, i) => x && i !== me);
    const late = serverNow() > m.startAt + 1500 || v.epoch > 1;
    const colors = m.figs.map((f) => farbe(f.platz, !!m.team));
    const leader = Math.max(0, m.figs.findIndex((f) => f.id === v.leader));

    const netz = new Netz(
      newWorld(v),
      {
        me,
        step: (w, inputs) => void SIM.step(w, inputs),
        bot: (slot) => SIM.bot(v.config.bots === "leer" ? "leicht" : v.config.bots, slot, m.seed + slot + 1) as unknown as (w: World) => number,
        send: (msg, to) => {
          const id = to === undefined ? undefined : view?.match?.figs[to]?.id;
          if (id !== null) api.relay(msg, id);
        },
        claim: (epoch) => api.sendMove({ type: "lead", epoch, to: you }),
      },
      leader,
      who,
      !(late && others),
    );
    netz.epoch = v.epoch;

    const w = (n: string, cls: string, tag: "div" | "span" = "div", ...kids: (Node | string)[]) => h(tag, { "data-w": n, class: cls }, ...kids);
    const icon = (n: string, label: string, svg: string) => {
      const b = h("button", { "data-w": n, class: "wurmfutter-knopf", type: "button", "aria-label": label });
      b.innerHTML = svg;
      return b;
    };
    const el = h(
      "div",
      { class: "wurmfutter-spiel" },
      h(
        "div",
        { class: "wurmfutter-buehne" },
        h("canvas", { "data-w": "bild", "aria-label": "Spielfeld mit fechtenden Knetmännchen" }),
        h("div", { class: "wurmfutter-hud" }, w("punkte", "wurmfutter-punkte"), icon("ton", "Ton an oder aus", TON_SVG), icon("menu", "Menü", MENU_SVG)),
        h("div", { class: "wurmfutter-lauf" }, w("weg", "wurmfutter-weg"), w("lauftext", "wurmfutter-lauftext", "span")),
        w("zahl", "wurmfutter-zahl"),
        h("div", { "data-w": "warten", class: "wurmfutter-warten", hidden: true, role: "status" }, "Verbindung wackelt …"),
      ),
      h(
        "div",
        { "data-w": "pad", class: "wurmfutter-pad" },
        h("canvas", { "data-w": "feld", class: "wurmfutter-feld", "aria-hidden": "true" }),
        w("stick", "wurmfutter-stick"),
        w("knob", "wurmfutter-daumen"),
        w("bJ", "wurmfutter-akt j", "div", "Sprung"),
        w("bB", "wurmfutter-akt b", "div", "Block"),
        w("bA", "wurmfutter-akt a", "div", "Stechen"),
      ),
      h("div", { class: "wurmfutter-ende" }, w("sieger", "", "span"), w("wie", "", "span"), h("button", { type: "button", onclick: closeFight }, "Weiter")),
      h("div", { class: "wurmfutter-menue" }, w("blatt", "wurmfutter-blatt")),
    );
    // Überschrift ist ein <b> (eigene Schrift), siehe CSS
    el.querySelector('[data-w="sieger"]')!.replaceWith(h("b", { "data-w": "sieger" }));
    for (const [k, c] of Object.entries(BILD)) el.style.setProperty(`--w-${k}`, c);
    el.style.setProperty("--ich", FIGUR.COL[colors[me]].base);
    fillMenu(el);
    document.body.append(el);

    const kampf = starteKampf(el, netz, {
      me,
      farben: colors,
      haare: m.figs.map((f) => f.haar),
      name: (i: number) => (i === me ? "Du" : nameOf(view?.match?.figs[i]?.id)),
      seed: m.seed,
      startAt: m.startAt,
      uhr: serverNow,
      onEnde: showWinner,
      onMenu: (open: boolean) => open && fillMenu(el),
      onTon: (on: boolean) => {
        try {
          localStorage.setItem(STORE, JSON.stringify({ ton: on }));
        } catch {
          /* egal */
        }
      },
    });
    fight = { el, netz, kampf, match: m, me, over: false, lostAt: netz.ready ? 0 : Date.now(), doneAt: 0, sent: "", sentAt: 0 };
    small = false;
    showFight();
  }

  function fillMenu(el: HTMLElement): void {
    const sheet = el.querySelector<HTMLElement>('[data-w="blatt"]')!;
    const alone = !humans(view!).some((x, i) => x && view!.match!.figs[i].id !== you);
    replace(
      sheet,
      h("div", { class: "h2" }, alone ? "Pause" : "Menü"),
      alone ? null : h("p", { class: "muted small" }, "Die anderen kämpfen weiter – deine Figur steht so lange still."),
      h("button", { type: "button", "data-w": "weiter", class: "btn btn-primary btn-lg" }, "Weiterkämpfen"),
      h(
        "button",
        {
          type: "button",
          class: "btn",
          onclick: () => {
            small = true;
            showFight();
          },
        },
        "Raum zeigen (Spieler, Verlassen)",
      ),
      isHost()
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-ghost",
              onclick: () => {
                if (confirm("Partie jetzt beenden? Wer vorne liegt, gewinnt.")) api.sendMove({ type: "end" });
              },
            },
            "Partie beenden",
          )
        : null,
      help(true),
    );
  }

  function showWinner(win: number | null): void {
    const f = fight;
    if (!f) return;
    const m = f.match;
    const score = (f.netz.P as World & { score: number[] }).score;
    const $ = (n: string) => f.el.querySelector<HTMLElement>(`[data-w="${n}"]`)!;
    const mine = win !== null && (win === f.me || (!!m.team && m.team[win] === m.team[f.me]));
    $("sieger").textContent =
      win === null ? "Unentschieden!" : m.team ? (mine ? "Dein Team gewinnt!" : `Team ${FARBNAME[farbe(m.figs[win].platz, true)]} gewinnt!`) : mine ? "Du gewinnst!" : `${nameOf(m.figs[win].id)} gewinnt!`;
    f.el.style.setProperty("--f", FIGUR.COL[farbe(m.figs[win ?? f.me].platz, !!m.team)].base);
    $("wie").textContent =
      view?.config.modus === "rennen"
        ? win === null
          ? "Niemand war beim Wurm."
          : "Und ist jetzt Wurmfutter. Glückwunsch."
        : m.team
          ? `${pointsOf(score, m.team, 0)} zu ${pointsOf(score, m.team, 2)}`
          : score
              .map((_, i) => i)
              .sort((a, b) => score[b] - score[a])
              .map((i) => `${i === f.me ? "Du" : nameOf(m.figs[i].id)} ${score[i]}`)
              .join(" · ");
    f.over = true;
    small = false;
    showFight();
  }

  function showFight(): void {
    const on = !!fight && !small;
    if (fight) fight.el.hidden = !on;
    document.documentElement.style.overflow = on ? "hidden" : "";
    render();
  }

  function closeFight(): void {
    if (!fight) return;
    fight.kampf.destroy();
    fight.el.remove();
    fight = null;
    showFight();
  }

  /** Läuft 5× pro Sekunde: Punkte melden, verlorene Welt wiederfinden, Partie abschließen */
  const ticker = window.setInterval(() => {
    const f = fight;
    const v = view;
    if (!f || !v) return;
    const now = Date.now();
    if (v.phase !== "play") {
      // Der Sieg steht auf dem Server fest; der Kampf zeigt ihn normalerweise selbst (letzter Treffer, Jubel)
      if (!f.over && f.doneAt && now - f.doneAt > 3500) f.kampf.schluss(v.winners[0] ?? null);
      return;
    }
    if (!f.netz.ready) {
      if (now - f.lostAt < WAIT_WORLD_MS) return;
      f.lostAt = now;
      if (f.netz.leading) f.netz.adoptFresh(newWorld(v)); // niemand hat sie mehr → mit dem Punktestand vom Server neu
      else api.sendMove({ type: "lead", epoch: v.epoch, to: you });
      return;
    }
    if (!f.netz.leading) return;
    const c = f.netz.C as World & { score: number[]; over: { win: number } | null };
    const msg: Move | null =
      v.config.modus === "rennen"
        ? c.over
          ? { type: "ziel", epoch: v.epoch, win: c.over.win }
          : null
        : c.score.some((s, i) => s !== v.score[i])
          ? { type: "score", epoch: v.epoch, score: [...c.score] }
          : null;
    if (!msg) return;
    const key = JSON.stringify(msg);
    if (key === f.sent && now - f.sentAt < RESEND_MS) return;
    f.sent = key;
    f.sentAt = now;
    api.sendMove(msg);
  }, 200);

  // Handy weggelegt → Takt an jemanden abgeben, der noch hinschaut
  const onHide = () => {
    const f = fight;
    if (!document.hidden || !f || !view || view.phase !== "play" || !f.netz.leading) return;
    const who = humans(view);
    const next = who.findIndex((x, i) => x && i !== f.me);
    if (next >= 0) api.sendMove({ type: "lead", epoch: view.epoch, to: view.match!.figs[next].id! });
  };
  document.addEventListener("visibilitychange", onHide);

  // ------------------------------------------------------------------ Vorbereitung

  const faces = new Map<string, HTMLCanvasElement>();
  function face(color: number, hair: string): HTMLCanvasElement {
    const key = `${color}|${hair}`;
    let c = faces.get(key);
    if (!c) {
      c = h("canvas", { "aria-hidden": "true" });
      c.width = c.height = 104;
      const g = c.getContext("2d")!;
      g.scale(2, 2);
      FIGUR.face(g, color, 26, 34, 0.96, hair);
      faces.set(key, c);
    }
    // Ein Element kann nur an einer Stelle stehen → Kopie
    const copy = h("canvas", { "aria-hidden": "true" });
    copy.width = copy.height = 104;
    copy.getContext("2d")!.drawImage(c, 0, 0);
    return copy;
  }

  function seg<T>(label: string, items: { v: T; text: string; off?: boolean }[], current: T, pick: (v: T) => void) {
    return [
      h("div", { class: "label" }, label),
      h(
        "div",
        { class: "segmented", role: "group", "aria-label": label, style: `grid-template-columns: repeat(${items.length}, minmax(0, 1fr))` },
        items.map((i) => h("button", { type: "button", "aria-pressed": String(i.v === current), disabled: !!i.off, onclick: () => pick(i.v) }, i.text)),
      ),
    ];
  }

  const setConfig = (config: Partial<Config>) => api.sendMove({ type: "config", config });

  function renderConfig(v: View): HTMLElement {
    const c = v.config;
    const n = v.seats.filter((s) => s !== null).length;
    const map = KARTEN.find((k) => k.id === c.karte)!;
    const race = c.modus === "rennen";
    const punkte = (p: number) => (p ? `Bis ${p}` : "Endlos");
    if (!isHost()) {
      return h(
        "div",
        { class: "card stack" },
        h("div", { class: "h2" }, "🤺 StöffStöff"),
        h("p", null, race ? "Rennen · 1 gegen 1" : [WER_NAME[c.wer], map.name + (map.extra && !c.extra ? ` (ohne ${map.extra})` : ""), punkte(c.punkte)].join(" · ")),
        h("p", { class: "muted small" }, `${nameOf(v.hostId)} stellt die Partie ein. Such dir unten Platz, Waffe und Frisur aus.`),
      );
    }
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, "🤺 StöffStöff"),
      seg("Modus", [{ v: "arena", text: "Arena" }, { v: "rennen", text: "Rennen", off: n > 2 }], c.modus, (modus) => setConfig({ modus: modus as Config["modus"] })),
      ...(race
        ? [h("p", { class: "muted small" }, "1 gegen 1 durch fünf Räume: Wer trifft, hat Vorfahrt und rennt zum Wurm.")]
        : [
            ...seg("Spieler", (["duell", "drei", "alle", "team"] as Wer[]).map((w) => ({ v: w, text: WER_KURZ[w], off: n > plaetze({ ...c, wer: w }) })), c.wer, (wer) => setConfig({ wer })),
            h("p", { class: "muted small" }, WER_NAME[c.wer] + (n < plaetze(c) && !ohneBots(c, n) ? " – Bots füllen auf" : "")),
            h("div", { class: "label" }, "Karte"),
            h(
              "div",
              { class: "wurmfutter-karten" },
              KARTEN.map((k) =>
                h(
                  "button",
                  { type: "button", class: "wurmfutter-karte", "aria-pressed": String(k.id === c.karte), onclick: () => setConfig({ karte: k.id }) },
                  h("img", { src: `/wurmfutter/${k.id}.webp`, alt: "", loading: "lazy" }),
                  k.name,
                ),
              ),
            ),
            h("p", { class: "muted small" }, map.info),
            ...(map.extra ? seg(map.extra, [{ v: true, text: "An" }, { v: false, text: "Aus" }], c.extra, (extra) => setConfig({ extra })) : []),
            ...seg("Punkte", PUNKTE.map((p) => ({ v: p, text: punkte(p) })), c.punkte, (p) => setConfig({ punkte: p })),
          ]),
      ...(n < plaetze(c) || c.bots !== "leicht"
        ? [
            ...seg("Bots auf freien Plätzen", (Object.keys(BOT_NAME) as Bots[]).map((b) => ({ v: b, text: BOT_NAME[b] })), c.bots, (bots) => setConfig({ bots })),
            c.bots === "leer" && !ohneBots(c, n)
              ? h("p", { class: "muted small" }, werOf(c) === "team" ? "2 gegen 2 braucht vier Figuren – freie Plätze bekommen leichte Bots." : "Allein geht es nur mit Bots – freie Plätze bekommen leichte.")
              : null,
          ]
        : []),
    );
  }

  function renderSeats(v: View): HTMLElement {
    const c = v.config;
    const team = werOf(c) === "team";
    const n = plaetze(c);
    const empty = ohneBots(c, v.seats.filter((s) => s !== null).length);
    const seat = (i: number) => {
      const id = v.seats[i];
      const color = farbe(i, team);
      const style = `--f: ${FIGUR.COL[color].base}`;
      if (id !== null) {
        const look = v.looks[id] ?? DEFAULT_LOOK;
        return h(
          "div",
          { class: "wurmfutter-platz" + (id === you ? " ich" : ""), style },
          face(color, look.haar === "mix" ? "glatze" : look.haar),
          h("span", null, id === you ? `${nameOf(id)} (du)` : nameOf(id), h("small", null, WAFFEN.find((w) => w.id === look.waffe)!.name)),
        );
      }
      return h(
        "button",
        { type: "button", class: "wurmfutter-platz frei", style, onclick: () => api.sendMove({ type: "seat", seat: i }), "aria-label": `Auf Platz ${i + 1} wechseln` },
        face(color, "glatze"),
        h("span", null, empty ? "Frei" : "Bot", h("small", null, "Hierher?")),
      );
    };
    const teamName = (i: number) => `Team ${FARBNAME[farbe(i, true)]}`;
    const list = team
      ? [h("div", { class: "wurmfutter-team" }, teamName(0)), seat(0), seat(1), h("div", { class: "wurmfutter-team" }, teamName(2)), seat(2), seat(3)]
      : Array.from({ length: n }, (_, i) => seat(i));
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, team ? "Teams" : "Plätze"),
      h("div", { class: "wurmfutter-plaetze" }, list),
      isHost() && team ? h("button", { type: "button", class: "btn", onclick: () => api.sendMove({ type: "mix" }) }, "🔀 Teams mischen") : null,
    );
  }

  function renderLook(v: View): HTMLElement {
    const look = v.looks[you] ?? DEFAULT_LOOK;
    const set = (l: Partial<Look>) => api.sendMove({ type: "look", look: { ...look, ...l } });
    const color = farbe(Math.max(0, v.seats.indexOf(you)), werOf(v.config) === "team");
    const strip = h(
      "div",
      { class: "wurmfutter-haare", role: "group", "aria-label": "Frisur", onscroll: () => (hairScroll = strip.scrollLeft) },
      HAARE.map((x) =>
        h("button", { type: "button", "aria-pressed": String(x.id === look.haar), "aria-label": x.name, title: x.name, onclick: () => set({ haar: x.id }) }, x.id === "mix" ? "Mix" : face(color, x.id)),
      ),
    );
    const at = hairScroll;
    requestAnimationFrame(() => (strip.scrollLeft = at));
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, "Deine Figur"),
      seg("Waffe", WAFFEN.map((w) => ({ v: w.id, text: w.name })), look.waffe, (waffe) => set({ waffe })),
      look.waffe === "wechsel" ? h("p", { class: "muted small" }, "Mix: bei jedem Leben eine andere Waffe.") : null,
      h("div", { class: "label" }, "Frisur"),
      strip,
    );
  }

  function help(dark = false): HTMLDetailsElement {
    const gruppen: [string, [string, string][]][] = [
      ["Knöpfe", [
        ["Laufen", touch ? "linker Daumen" : "A D oder ← →"],
        ["Angriff", touch ? "großer Knopf" : "F, J oder X"],
        ["Sprung", touch ? "weißer Knopf" : "G, K oder Leertaste"],
        ["Block", `${touch ? "blauer Knopf" : "H, L oder Umschalt"}, nur kurz halten`],
      ]],
      ["Tricks", [
        ["Flugkick", "In der Luft nochmal springen. Haut um und bricht jedes Schild."],
        ["Entwaffnen", "Block genau in dem Moment, in dem der andere zusticht."],
        ["Rolle", "Beim Laufen nach unten. So kommst du unter Stichen durch."],
        ["Aufstehen", "Liegst du am Boden, drück Sprung und roll dich weg."],
        ["Runter", "Nach unten und Sprung: Du fällst durch die Etage."],
      ]],
      ["Waffen", [
        ["Degen", "Tippen sticht. Halten und loslassen wirft ihn."],
        ["Bogen", "Tippen schießt sofort. Halten zielt genauer."],
        ["Lasso", "Fängt nur ganz am Ende, im hellen Streifen."],
        ["Stoß", "Schubst weg. Tödlich an Wänden, Kisten und Löchern. In der Luft: erst Dash, dann Flugkick."],
      ]],
      ["Gut zu wissen", [
        ["2 gegen 2", "Deinen Partner kannst du umhauen, aber nicht töten."],
        ["Schloss", "Triff die Kette, dann fällt der Kronleuchter. Auch auf dich!"],
        ["Hexenwald", "Leuchtet der Pilz, spring drauf. Er macht dich langsamer, dein Schild stärker oder dich zum Gnom."],
        ["Geisterschiff", "Läutet die Glocke, kommt gleich eine Riesenwelle. Rette dich nach oben, sonst reißt sie dich mit."],
        ["Drachenhöhle", "Jeder Kill macht den Drachen unruhiger. Glüht eine Etage, brennt sie gleich ab. Schnell weg da!"],
        ["Samurai-Tempel", "Hinter Papierwänden sieht man nur Schatten, und Pfeile bleiben stecken. Stiche und Kicks reißen sie auf."],
        ["El Dorado", "Wo es blubbert, schießt gleich eine Fontäne hoch. Stell dich drauf, sie trägt dich auf den Balkon."],
        ["Gnom", "Bohrt sich durch alle durch. Nur ein Block stoppt ihn."],
      ]],
    ];
    return h("details", { class: dark ? "wurmfutter-hilfe" : "card wurmfutter-hilfe" }, h("summary", null, "Steuerung & Tipps"),
      gruppen.map(([titel, rows]) => [h("div", { class: "wurmfutter-hilfe-titel" }, titel), h("dl", null, rows.flatMap(([a, b]) => [h("dt", null, a), h("dd", null, b)]))]).flat());
  }

  function renderScore(v: View): HTMLElement {
    const m = v.match!;
    const list = m.team ? [0, 2] : m.figs.map((_, i) => i);
    list.sort((a, b) => pointsOf(v.score, m.team, b) - pointsOf(v.score, m.team, a));
    const label = (i: number) => (m.team ? m.figs.filter((_, k) => m.team![k] === m.team![i]).map((f) => nameOf(f.id)).join(" + ") : nameOf(m.figs[i].id));
    return h(
      "div",
      { class: "card stack" },
      h("div", { class: "h2" }, "🤺 StöffStöff"),
      v.config.modus === "rennen"
        ? h("p", { class: "muted" }, "Rennen zum Wurm")
        : h("div", { class: "wurmfutter-stand" }, list.map((i) => h("div", { style: `--f: ${FIGUR.COL[farbe(m.figs[i].platz, !!m.team)].base}` }, h("span", null, label(i)), h("span", null, String(pointsOf(v.score, m.team, i)))))),
      fight && small
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-primary btn-lg",
              onclick: () => {
                small = false;
                showFight();
                fight?.el.querySelector<HTMLElement>('[data-w="weiter"]')?.click();
              },
            },
            "Zurück in den Kampf",
          )
        : null,
    );
  }

  let openHelp = false;
  function render(): void {
    const v = view;
    if (!v) return;
    openHelp = page.querySelector("details")?.open ?? openHelp;
    if (v.phase !== "prep" && v.match) return replace(page, renderScore(v));
    const tips = help();
    tips.open = openHelp;
    replace(
      page,
      renderConfig(v),
      renderSeats(v),
      renderLook(v),
      isHost()
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-primary btn-lg wurmfutter-los",
              onclick: () => {
                TON.unlock();
                api.sendMove({ type: "go" });
              },
            },
            "Los!",
          )
        : h("p", { class: "center muted" }, `${nameOf(v.hostId)} startet die Partie.`),
      tips,
    );
  }
  // Töne dürfen erst nach einer Berührung spielen → schon in der Vorbereitung freischalten
  root.addEventListener("pointerdown", () => TON.unlock());

  return {
    update(state) {
      const before = view;
      view = state.view;
      you = state.you;
      players = state.players;
      roomPhase = state.phase;
      offset = view.now - Date.now();
      const v = view;
      if (v.phase === "play" && roomPhase === "playing" && v.match) {
        if (!fight) startFight(v);
        else {
          fight.netz.setHumans(humans(v));
          const leader = v.match.figs.findIndex((f) => f.id === v.leader);
          if (leader >= 0) fight.netz.setLeader(leader, v.epoch);
          fight.kampf.namen();
        }
        // Nur der Punktestand hat sich geändert und der Kampf ist im Vordergrund → Seite dahinter in Ruhe lassen
        if (before?.phase === "play" && !small) return;
      } else if (fight && !fight.doneAt) {
        fight.doneAt = Date.now();
        fight.netz.detach();
        if (!fight.netz.P.over && !fight.netz.C.over && before?.phase === "play" && v.config.punkte === 0) fight.kampf.schluss(v.winners[0] ?? null);
      }
      render();
    },
    relay(from, data) {
      const slot = view?.match?.figs.findIndex((f) => f.id === from) ?? -1;
      if (slot >= 0) fight?.netz.receive(slot, data);
    },
    destroy() {
      window.clearInterval(ticker);
      document.removeEventListener("visibilitychange", onHide);
      fight?.kampf.destroy();
      fight?.el.remove();
      fight = null;
      document.documentElement.style.overflow = "";
    },
  };
});
