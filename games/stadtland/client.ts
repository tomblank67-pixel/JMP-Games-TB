/**
 * „Stadt, Land, Fluss“ – Client-UI im Collegeblock-Look.
 *
 * Bildschirme (aus der View):
 *   prep                 → Kategorien-Manager + Einstellungen
 *   spin / write / collect → EIN Blatt (bleibt stehen, damit Eingaben/Fokus erhalten bleiben):
 *                          Buchstaben-Rad → Stempel → Schreiben → STOPP/Endspurt → „Stifte weg“
 *   review               → Kategorie für Kategorie: Zettel aller Spieler, Zweifel + ⭐
 *   board                → Zwischenstand
 *   done                 → Siegerpodest + beste Antworten
 *
 * Die UI entscheidet nichts selbst – Punkte, Gültigkeit, Mehrheit rechnet der Server.
 * Antworten werden während des Schreibens gedrosselt mitgeschickt und in der Nachfrist
 * („collect“) ein letztes Mal vollständig.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import {
  ALPHABET,
  ANSWER_MAX_LEN,
  CAT_MAX_LEN,
  ENDSPURT_OPTIONS,
  HARD_LETTERS,
  IDEAS,
  MAX_ACTIVE,
  MIN_ACTIVE,
  PRESETS,
  PRESET_IDS,
  ROUND_OPTIONS,
  TIMER_OPTIONS,
  cleanCatName,
  fmtSecs,
  letterPool,
  normalize,
  startsWithLetter,
  type Status,
} from "./rules";
import type { Best, Move, ReviewEntry, SettingsPatch, View } from "./server";
import { Sfx } from "./client-sound";

const CSS = `
.slf { display: grid; gap: var(--space-4); padding-bottom: var(--space-2);
  --slf-paper: color-mix(in srgb, var(--fun-3) 10%, var(--surface));
  --slf-paper-2: color-mix(in srgb, var(--fun-3) 18%, var(--surface-2));
  --slf-line: color-mix(in srgb, var(--fun-5) 24%, transparent);
  --slf-margin: color-mix(in srgb, var(--fun-1) 45%, transparent);
  --slf-ink: color-mix(in srgb, var(--fun-5) 60%, var(--text));
  --slf-red: var(--fun-1);
  --slf-mark: color-mix(in srgb, var(--fun-3) 70%, transparent);
  --slf-tape: color-mix(in srgb, var(--fun-3) 40%, color-mix(in srgb, var(--surface) 55%, transparent));
  --slf-hand: "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", "Comic Neue", cursive; }
.slf button { touch-action: manipulation; font: inherit; }
.slf-hand { font-family: var(--slf-hand); }
.slf-mark { background: linear-gradient(transparent 52%, var(--slf-mark) 52%, var(--slf-mark) 92%, transparent 92%);
  padding: 0 .15em; box-decoration-break: clone; -webkit-box-decoration-break: clone; }

/* ---------- Kopfzeile */
.slf-top { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.slf-top .chip { font-weight: 800; }
.slf-mute { width: var(--tap); height: var(--tap); border-radius: 50%; border: 1px solid var(--border);
  background: var(--glass); color: var(--text); font-size: 1.25rem; cursor: pointer; flex: none; }

/* ---------- Blatt (Papier) */
.slf-sheet { position: relative; filter: drop-shadow(0 6px 14px color-mix(in srgb, var(--text) 18%, transparent)); }
.slf-sheet::before { content: ""; position: absolute; z-index: 2; top: -12px; left: 50%; width: 112px; height: 28px;
  transform: translateX(-50%) rotate(-3deg); background: var(--slf-tape); border-radius: 2px;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--text) 12%, transparent);
  -webkit-mask: linear-gradient(90deg, transparent 0 2px, black 2px calc(100% - 2px), transparent 0) ; }
.slf-paper { position: relative; border-radius: 6px; padding: var(--space-5) var(--space-4) var(--space-4) calc(var(--space-4) + 30px);
  color: var(--text); background-color: var(--slf-paper);
  background-image:
    linear-gradient(90deg, transparent 34px, var(--slf-margin) 34px, var(--slf-margin) 36px, transparent 36px),
    repeating-linear-gradient(to bottom, transparent 0 35px, var(--slf-line) 35px 36px);
  background-position: 0 14px;
  clip-path: polygon(0 0, calc(100% - 30px) 0, 100% 30px, 100% 100%, 0 100%); }
.slf-paper::after { content: ""; position: absolute; top: 0; right: 0; width: 30px; height: 30px;
  background: linear-gradient(225deg, transparent 50%, var(--slf-paper-2) 50%);
  box-shadow: -2px 2px 3px color-mix(in srgb, var(--text) 12%, transparent); border-bottom-left-radius: 4px; }
.slf-paper.karo { padding-left: var(--space-4);
  background-image:
    repeating-linear-gradient(0deg, var(--slf-line) 0 1px, transparent 1px 22px),
    repeating-linear-gradient(90deg, var(--slf-line) 0 1px, transparent 1px 22px);
  background-position: 0 0; }
.slf-paper.shake { animation: slf-shake .35s ease-out; }
@keyframes slf-shake { 20% { transform: translate(-3px, 2px) rotate(-.4deg); } 45% { transform: translate(3px, -1px) rotate(.3deg); }
  70% { transform: translate(-1px, 1px); } }
.slf-paper h2, .slf-paper h3 { margin: 0; }
.slf-sec { display: grid; gap: var(--space-3); }
.slf-sec + .slf-sec { margin-top: var(--space-5); }
.slf-lbl { font-size: .78rem; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: var(--muted);
  display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); }
.slf-lbl .warn, .slf-lbl .good { text-transform: none; letter-spacing: 0; font-size: .78rem; white-space: nowrap; }
.slf-lbl .warn { color: var(--danger); }
.slf-lbl .good { color: var(--success); }

/* ---------- Titel / Hero */
.slf-hero { text-align: center; display: grid; gap: var(--space-1); }
.slf-hero h2 { font-family: var(--slf-hand); font-size: clamp(1.7rem, 8vw, 2.3rem); line-height: 1.15; color: var(--slf-ink); }
.slf-hero p { margin: 0; }

/* ---------- Kategorien-Manager */
.slf-presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
.slf-preset { display: grid; gap: 2px; justify-items: center; text-align: center; padding: var(--space-2) var(--space-1);
  min-height: 72px; border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface);
  color: var(--text); cursor: pointer; transition: transform .15s; }
.slf-preset span:first-child { font-size: 1.5rem; line-height: 1; }
.slf-preset b { font-size: .8rem; line-height: 1.15; }
.slf-preset small { font-size: .7rem; color: var(--muted); }
.slf-preset[aria-pressed="true"] { border-color: var(--fun-5); background: color-mix(in srgb, var(--fun-5) 14%, var(--surface)); }
.slf-preset:active { transform: scale(.97); }
.slf-preset:disabled { cursor: default; }
.slf-cats { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.slf-cat { display: inline-flex; align-items: stretch; max-width: 100%; border-radius: 999px; border: 2px dashed var(--border);
  background: var(--surface); transition: transform .15s; animation: slf-in .25s ease-out; }
.slf-cat.on { border-style: solid; border-color: var(--c, var(--fun-4)); background: color-mix(in srgb, var(--c, var(--fun-4)) 16%, var(--surface)); }
.slf-cat.sug { border-color: var(--warning); }
.slf-cat-t { border: 0; background: none; color: var(--text); padding: var(--space-2) var(--space-3); min-height: 40px;
  font-weight: 700; cursor: pointer; text-align: left; overflow-wrap: anywhere; min-width: 0; display: flex; align-items: center; gap: 6px; }
.slf-cat:not(.on) .slf-cat-t { color: var(--muted); font-weight: 600; }
.slf-cat-t:disabled { cursor: default; }
.slf-cat-t small { font-size: .68rem; font-weight: 700; color: var(--warning); white-space: nowrap; }
.slf-cat-x { border: 0; background: none; color: var(--muted); width: 36px; font-size: 1.1rem; cursor: pointer; flex: none;
  border-left: 1px solid var(--border); border-radius: 0 999px 999px 0; }
@keyframes slf-in { from { transform: scale(.85); opacity: 0; } }
.slf-add { display: flex; gap: var(--space-2); }
.slf-add .input { flex: 1; min-width: 0; font-size: 16px; }
.slf-add .btn { flex: none; min-width: var(--tap); font-size: 1.3rem; padding: 0 var(--space-3); }
.slf-ideas summary { cursor: pointer; font-weight: 700; color: var(--accent); padding: var(--space-1) 0; min-height: 32px; list-style: none; }
.slf-ideas summary::-webkit-details-marker { display: none; }
.slf-ideas .slf-cats { margin-top: var(--space-2); }
.slf-idea { border: 1px dashed var(--border); background: var(--surface); color: var(--text); border-radius: 999px;
  padding: var(--space-1) var(--space-3); min-height: 36px; cursor: pointer; font-size: .85rem; }
.slf-idea:active { transform: scale(.96); }

/* ---------- Einstellungen */
.slf-opt { display: grid; gap: var(--space-2); }
.slf-opt > b { font-size: .95rem; }
.slf-opt > small { color: var(--muted); font-size: .8rem; margin-top: -4px; }
.slf-seg { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; border-radius: var(--radius); background: var(--surface-2); border: 1px solid var(--border); }
.slf-seg button { flex: 1 1 0; min-width: 52px; min-height: 40px; border: 0; border-radius: calc(var(--radius) - 4px); background: none;
  color: var(--text); font-weight: 700; cursor: pointer; white-space: nowrap; padding: 0 var(--space-2); }
.slf-seg button[aria-pressed="true"] { background: var(--surface); box-shadow: var(--shadow); color: var(--accent); }
.slf-seg button:disabled { cursor: default; }
.slf-seg button:disabled:not([aria-pressed="true"]) { opacity: .55; }
.slf-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: var(--tap); }
.slf-row .lbl { display: grid; min-width: 0; }
.slf-row .lbl small { color: var(--muted); font-size: .8rem; }
.slf-switch { position: relative; width: 54px; height: 32px; flex: none; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface-2); padding: 0; cursor: pointer; }
.slf-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%;
  background: var(--muted); transition: transform .2s; }
.slf-switch[aria-checked="true"] { background: color-mix(in srgb, var(--success) 25%, var(--surface)); border-color: var(--success); }
.slf-switch[aria-checked="true"]::after { transform: translateX(22px); background: var(--success); }
.slf-switch:disabled { cursor: default; opacity: .7; }
.slf-sticky { position: sticky; bottom: calc(var(--space-2) + env(safe-area-inset-bottom)); z-index: 3; display: grid; gap: var(--space-2); }
.slf-sticky .btn { width: 100%; box-shadow: var(--shadow); }
.slf-wait { text-align: center; padding: var(--space-3); border-radius: var(--radius); background: var(--glass); box-shadow: var(--shadow);
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }

/* ---------- Stempel & Buchstaben-Rad */
.slf-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3); }
.slf-head .t { display: grid; gap: 2px; min-width: 0; }
.slf-head .t b { font-family: var(--slf-hand); font-size: 1.35rem; color: var(--slf-ink); line-height: 1.2; }
.slf-head .t small { color: var(--muted); }
.slf-stampbox { width: 88px; height: 88px; flex: none; display: grid; place-items: center; }
.slf-stamp, .slf-slot { width: 80px; height: 80px; display: grid; place-items: center; border-radius: 16px;
  font-weight: 900; font-size: 3.2rem; line-height: 1; font-family: var(--slf-hand); }
.slf-stamp { color: var(--slf-red); border: 4px solid var(--slf-red); transform: rotate(-8deg);
  outline: 2px dashed color-mix(in srgb, var(--slf-red) 70%, transparent); outline-offset: -10px;
  background: color-mix(in srgb, var(--slf-red) 8%, transparent); }
.slf-stamp.hit { animation: slf-stamp .45s cubic-bezier(.2,.9,.3,1.2) both; }
@keyframes slf-stamp { 0% { transform: scale(2.8) rotate(-24deg); opacity: 0; } 60% { transform: scale(.9) rotate(-6deg); opacity: 1; }
  100% { transform: scale(1) rotate(-8deg); } }
.slf-stamp.small { width: 46px; height: 46px; font-size: 1.7rem; border-width: 3px; border-radius: 10px; outline: 0; }
.slf-slot { position: relative; overflow: hidden; color: var(--slf-ink); background: var(--surface);
  border: 3px solid var(--border); box-shadow: inset 0 8px 10px -8px color-mix(in srgb, var(--text) 35%, transparent),
  inset 0 -8px 10px -8px color-mix(in srgb, var(--text) 35%, transparent); }
.slf-slot span { position: absolute; inset: 0; display: grid; place-items: center; animation: slf-roll .09s linear both; }
@keyframes slf-roll { from { transform: translateY(-70%); opacity: .2; } }
.slf-spinhint { text-align: center; font-family: var(--slf-hand); color: var(--muted); margin: 0 0 var(--space-2); }

/* ---------- Schreibblatt */
.slf-rows { display: grid; }
.slf-line { display: grid; grid-template-columns: 34px 1fr 30px; align-items: center; gap: var(--space-2);
  min-height: 72px; padding: 4px 0; }
.slf-badge { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 900;
  font-family: var(--slf-hand); color: var(--surface); background: var(--slf-red); font-size: 1.1rem;
  box-shadow: 0 2px 0 color-mix(in srgb, var(--slf-red) 50%, var(--text)); transition: transform .2s; }
.slf-badge.wait { background: var(--border); color: var(--muted); box-shadow: none; }
.slf-field { display: grid; gap: 0; min-width: 0; }
.slf-field small { font-size: .72rem; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--muted);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slf-input { width: 100%; min-width: 0; border: 0; border-bottom: 2px solid color-mix(in srgb, var(--slf-ink) 35%, transparent);
  background: transparent; color: var(--slf-ink); font-family: var(--slf-hand); font-size: 1.2rem; padding: 6px 2px;
  border-radius: 0; outline: none; transition: border-color .15s; }
.slf-input:focus { border-bottom-color: var(--fun-5); background: linear-gradient(transparent 60%, color-mix(in srgb, var(--fun-5) 10%, transparent) 60%); }
.slf-input::placeholder { color: color-mix(in srgb, var(--muted) 60%, transparent); }
.slf-input:disabled { opacity: 1; -webkit-text-fill-color: var(--slf-ink); }
.slf-check { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; border: 2px dashed var(--border);
  color: transparent; font-weight: 900; transition: background .2s, border-color .2s; }
.slf-line.ok .slf-check { background: var(--success); border: 2px solid var(--success); color: var(--surface); animation: slf-pop .3s ease-out; }
.slf-line.bad .slf-check { background: var(--warning); border: 2px solid var(--warning); color: var(--surface); }
.slf-line.ok .slf-check::before { content: "✓"; }
.slf-line.bad .slf-check::before { content: "!"; }
@keyframes slf-pop { 50% { transform: scale(1.3); } }
.slf-others { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.slf-others:empty { display: none; }
.slf-other { display: inline-flex; align-items: center; gap: 6px; font-size: .8rem; padding: 4px 10px; border-radius: 999px;
  background: var(--surface); border: 1px solid var(--border); max-width: 100%; }
.slf-other b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 9em; }
.slf-other i { display: block; width: 36px; height: 6px; border-radius: 3px; background: var(--surface-2); overflow: hidden; }
.slf-other i::after { content: ""; display: block; height: 100%; width: 100%; background: var(--fun-4);
  transform-origin: left; transform: scaleX(var(--p, 0)); transition: transform .3s; }
.slf-bar { display: grid; grid-template-columns: 1fr auto; gap: var(--space-2); align-items: stretch; padding: var(--space-2);
  border-radius: var(--radius-lg); background: var(--glass); box-shadow: var(--shadow);
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); border: 1px solid var(--glass-border); }
.slf-clock { display: grid; gap: 4px; align-content: center; padding: 0 var(--space-2); min-width: 0; }
.slf-clock b { white-space: nowrap; font-size: 1.35rem; font-variant-numeric: tabular-nums; font-weight: 900; line-height: 1; }
.slf-clock small { color: var(--muted); font-size: .75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.slf-clock i { display: block; height: 6px; border-radius: 3px; background: var(--surface-2); overflow: hidden; }
.slf-clock i::after { content: ""; display: block; height: 100%; background: var(--fun-4); transform-origin: left;
  transform: scaleX(var(--p, 1)); transition: transform .25s linear; }
.slf-clock.low b { color: var(--danger); }
.slf-clock.low i::after { background: var(--danger); }
.slf-stop { min-height: 56px; min-width: 128px; border: 0; border-radius: var(--radius); padding: 0 var(--space-4);
  font-weight: 900; font-size: 1.15rem; letter-spacing: .04em; cursor: pointer; color: var(--surface);
  background: var(--danger); box-shadow: 0 4px 0 color-mix(in srgb, var(--danger) 55%, var(--text)); transition: transform .1s, opacity .2s; }
.slf-stop:disabled { opacity: .35; cursor: default; box-shadow: none; }
.slf-stop.full:not(:disabled) { animation: slf-glow 1.2s ease-in-out infinite; }
.slf-stop:not(:disabled):active { transform: translateY(3px); box-shadow: 0 1px 0 color-mix(in srgb, var(--danger) 55%, var(--text)); }
@keyframes slf-glow { 50% { transform: scale(1.04); } }
.slf-rush { position: fixed; left: 50%; top: calc(env(safe-area-inset-top) + 72px); z-index: 50; transform: translateX(-50%);
  width: min(92vw, 420px); display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg); background: var(--danger); color: var(--surface); box-shadow: var(--shadow);
  animation: slf-drop .35s cubic-bezier(.2,.9,.3,1.3) both; pointer-events: none; }
.slf-rush b { font-size: 1.3rem; font-weight: 900; letter-spacing: .04em; }
.slf-rush span { display: block; font-size: .85rem; opacity: .9; }
.slf-rush .n { margin-left: auto; font-size: 2.4rem; font-weight: 900; font-variant-numeric: tabular-nums; line-height: 1; }
.slf-rush.calm { background: var(--fun-5); }
@keyframes slf-drop { from { transform: translate(-50%, -140%); } }

/* ---------- Auswertung */
.slf-legend { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; font-size: .72rem; }
.slf-legend span { padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-weight: 700; }
.slf-dots { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; }
.slf-dots i { width: 10px; height: 10px; border-radius: 50%; background: var(--border); }
.slf-dots i.done { background: var(--fun-4); }
.slf-dots i.cur { background: var(--slf-red); transform: scale(1.3); }
.slf-cattitle { font-family: var(--slf-hand); font-size: clamp(1.5rem, 7vw, 2rem); line-height: 1.2; color: var(--slf-ink); overflow-wrap: anywhere; }
.slf-notes { display: grid; gap: var(--space-3); }
.slf-note { position: relative; display: grid; gap: var(--space-2); padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
  border-radius: 4px; background: var(--slf-paper); box-shadow: 0 3px 8px color-mix(in srgb, var(--text) 14%, transparent);
  border-left: 5px solid var(--g, var(--border)); animation: slf-note .35s ease-out both; transform: rotate(var(--rot, 0deg)); }
.slf-note:nth-child(odd) { --rot: -.6deg; }
.slf-note:nth-child(3n) { --rot: .5deg; }
@keyframes slf-note { from { opacity: 0; transform: translateY(12px) rotate(var(--rot, 0deg)); } }
.slf-note.mine { box-shadow: 0 0 0 2px var(--fun-5), 0 3px 8px color-mix(in srgb, var(--text) 14%, transparent); }
.slf-note-top { display: flex; align-items: center; gap: var(--space-2); }
.slf-note-top .who { flex: 1; min-width: 0; font-weight: 800; font-size: .85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slf-pts { flex: none; min-width: 44px; height: 32px; padding: 0 8px; border-radius: 999px; display: grid; place-items: center;
  font-weight: 900; font-variant-numeric: tabular-nums; color: var(--surface); background: var(--muted); }
.slf-pts.p20 { background: var(--fun-6); }
.slf-pts.p10 { background: var(--success); }
.slf-pts.p5 { background: var(--fun-5); }
.slf-ans { font-family: var(--slf-hand); font-size: 1.35rem; color: var(--slf-ink); overflow-wrap: anywhere; line-height: 1.25; }
.slf-ans.dup { background: linear-gradient(transparent 50%, color-mix(in srgb, var(--g) 45%, transparent) 50%, color-mix(in srgb, var(--g) 45%, transparent) 90%, transparent 90%);
  justify-self: start; padding: 0 .15em; }
.slf-ans.empty { color: var(--muted); font-size: 1rem; }
.slf-note.bad .slf-ans { text-decoration: line-through; text-decoration-color: var(--slf-red); text-decoration-thickness: 3px; color: var(--muted); }
.slf-why { font-size: .8rem; color: var(--muted); }
.slf-why.star { color: var(--fun-6); font-weight: 700; }
.slf-acts { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.slf-act { min-height: 40px; padding: 0 var(--space-3); border-radius: 999px; border: 1px solid var(--border); background: var(--surface);
  color: var(--text); font-weight: 700; font-size: .85rem; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.slf-act[aria-pressed="true"].veto { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, var(--surface)); color: var(--danger); }
.slf-act[aria-pressed="true"].like { border-color: var(--warning); background: color-mix(in srgb, var(--warning) 18%, var(--surface)); }
.slf-act:disabled { opacity: .5; cursor: default; }
.slf-readybtn[aria-pressed="true"] { background: var(--success); border-color: var(--success); color: var(--surface); }
.slf-btns { display: grid; grid-template-columns: 1fr auto; gap: var(--space-2); }

/* ---------- Zwischenstand */
.slf-abc { display: flex; flex-wrap: wrap; gap: 4px; justify-content: center; font-family: var(--slf-hand); }
.slf-abc span { width: 24px; text-align: center; font-weight: 800; color: var(--muted); position: relative; }
.slf-abc span.used { color: var(--text); }
.slf-abc span.used::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 2px; background: var(--slf-red); transform: rotate(-20deg); }
.slf-abc span.off { opacity: .3; }
.slf-abc span.cur { color: var(--slf-red); }
.slf-abc span.cur::after { display: none; }
.slf-abc span.cur::before { content: ""; position: absolute; inset: -2px -1px; border: 2px solid var(--slf-red); border-radius: 50%; }
.slf-rank { display: grid; gap: var(--space-2); }
.slf-rrow { display: grid; grid-template-columns: 28px 1fr auto; gap: var(--space-2); align-items: center; animation: slf-note .4s ease-out both; }
.slf-rrow .pl { font-weight: 900; text-align: center; color: var(--muted); }
.slf-rrow .nm { min-width: 0; display: grid; gap: 4px; }
.slf-rrow .nm b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slf-rrow .nm i { display: block; height: 8px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
.slf-rrow .nm i::after { content: ""; display: block; height: 100%; background: var(--c, var(--fun-5)); transform-origin: left;
  transform: scaleX(var(--p, 0)); animation: slf-grow .8s ease-out both; }
@keyframes slf-grow { from { transform: scaleX(0); } }
.slf-rrow .sc { text-align: right; font-weight: 900; font-size: 1.2rem; font-variant-numeric: tabular-nums; }
.slf-rrow .sc small { display: block; font-size: .78rem; color: var(--success); font-weight: 800; }
.slf-rrow.me .nm b { color: var(--accent); }
.slf-detail { border-top: 1px dashed var(--border); padding-top: var(--space-2); }
.slf-detail summary { cursor: pointer; display: flex; justify-content: space-between; gap: var(--space-2); min-height: 40px; align-items: center;
  font-weight: 700; list-style: none; }
.slf-detail summary::-webkit-details-marker { display: none; }
.slf-detail summary::after { content: "▾"; color: var(--muted); }
.slf-detail[open] summary::after { content: "▴"; }
.slf-dl { display: grid; grid-template-columns: auto 1fr auto; gap: 4px var(--space-2); padding: var(--space-2) 0; font-size: .9rem; align-items: baseline; }
.slf-dl .c { color: var(--muted); font-size: .75rem; }
.slf-dl .a { font-family: var(--slf-hand); color: var(--slf-ink); overflow-wrap: anywhere; min-width: 0; }
.slf-dl .a.bad { text-decoration: line-through; color: var(--muted); }
.slf-dl .p { font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }

/* ---------- Podest */
.slf-podium { display: grid; grid-template-columns: repeat(3, 1fr); align-items: end; gap: var(--space-2); min-height: 220px; padding-top: var(--space-4); }
.slf-step { display: grid; justify-items: center; gap: var(--space-1); text-align: center; min-width: 0; }
.slf-step .nm { font-weight: 800; overflow-wrap: anywhere; font-size: .9rem; max-width: 100%; }
.slf-step .crown { font-size: 1.8rem; animation: slf-bob 1.6s ease-in-out infinite; }
@keyframes slf-bob { 50% { transform: translateY(-5px) rotate(6deg); } }
.slf-step .block { width: 100%; border-radius: 10px 10px 4px 4px; display: grid; place-items: start center; padding-top: var(--space-2);
  color: var(--surface); font-weight: 900; font-size: 1.6rem; background: var(--c); transform-origin: bottom;
  animation: slf-rise .8s cubic-bezier(.2,.9,.3,1.1) both; box-shadow: inset 0 -10px 0 color-mix(in srgb, var(--text) 12%, transparent); }
.slf-step .block small { display: block; font-size: .8rem; font-weight: 800; opacity: .9; }
.slf-step.s1 .block { height: 150px; --c: var(--fun-3); color: color-mix(in srgb, var(--fun-3) 22%, black); animation-delay: .5s; }
.slf-step.s2 .block { height: 110px; --c: var(--fun-5); animation-delay: .25s; }
.slf-step.s3 .block { height: 80px; --c: var(--fun-2); }
@keyframes slf-rise { from { transform: scaleY(0); } }
.slf-best { display: grid; gap: var(--space-2); }
.slf-bestrow { display: grid; gap: 2px; padding: var(--space-2) var(--space-3); border-radius: 4px; background: var(--slf-paper);
  box-shadow: 0 2px 6px color-mix(in srgb, var(--text) 12%, transparent); border-left: 4px solid var(--fun-3); }
.slf-bestrow .a { font-family: var(--slf-hand); font-size: 1.2rem; color: var(--slf-ink); overflow-wrap: anywhere; }
.slf-bestrow small { color: var(--muted); }

@media (prefers-reduced-motion: reduce) {
  .slf *, .slf *::before, .slf *::after, .slf-rush { animation: none !important; transition: none !important; }
}
`;

const COLORS = ["--fun-1", "--fun-2", "--fun-4", "--fun-5", "--fun-6", "--fun-3"];
const groupColor = (g: number) => `var(${COLORS[(g - 1) % COLORS.length]})`;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const STATUS_TEXT: Record<Status, string> = {
  ok: "",
  empty: "Nichts eingetragen",
  letter: "Falscher Anfangsbuchstabe",
  veto: "Von der Mehrheit gestrichen",
};

interface Screen {
  el: HTMLElement;
  update(s: GameUIState<View>): void;
  destroy?(): void;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("stadtland", CSS);
  const sfx = new Sfx();
  const top = h("div", { class: "slf-top" });
  const body = h("div", { class: "slf" });
  const container = h("div", { class: "slf" }, top, body);
  root.append(container);
  const unlock = () => sfx.unlock();
  root.addEventListener("pointerdown", unlock);

  let st: GameUIState<View> | null = null;
  let screen: Screen | null = null;
  let screenKey = "";
  let clockOffset = -Infinity;
  const now = () => Date.now() + (Number.isFinite(clockOffset) ? clockOffset : 0);

  const nameOf = (id: string | null | undefined, players: PublicPlayer[] = st?.players ?? []) =>
    players.find((p) => p.id === id)?.name ?? "?";
  const isHost = () => !!st && st.view.hostId === st.you;
  const send = (m: Move) => api.sendMove(m);
  const finished = () => st?.phase === "finished";

  function sheet(extra: string, ...children: (Node | null | false)[]) {
    return h("div", { class: "slf-sheet" }, h("div", { class: `slf-paper ${extra}` }, ...children));
  }

  function muteBtn() {
    const b = h("button", {
      class: "slf-mute",
      type: "button",
      "aria-label": "Ton an/aus",
      onclick: () => {
        const on = sfx.toggle();
        b.textContent = on ? "🔊" : "🔇";
        api.toast(on ? "Ton an" : "Ton aus");
      },
    });
    b.textContent = sfx.enabled ? "🔊" : "🔇";
    return b;
  }
  const mute = muteBtn();

  function renderTop(v: View) {
    const label =
      v.phase === "prep" ? "📝 Vorbereitung" : v.phase === "done" ? "🏆 Siegerehrung" : `Runde ${v.round} / ${v.rounds}`;
    replace(top, h("span", { class: "chip" }, label), mute);
  }

  function ranking(v: View, players: PublicPlayer[]) {
    return [...players].sort((a, b) => (v.scores[b.id] ?? 0) - (v.scores[a.id] ?? 0) || a.seat - b.seat);
  }

  function abcStrip(v: View) {
    const pool = letterPool(v.settings);
    return h(
      "div",
      { class: "slf-abc", "aria-label": "Gezogene Buchstaben" },
      ALPHABET.map((l) =>
        h(
          "span",
          {
            class: l === v.letter && v.phase !== "done" ? "cur" : v.used.includes(l) ? "used" : pool.includes(l) ? "" : "off",
          },
          l,
        ),
      ),
    );
  }

  // ================================================================ Vorbereitung

  function prepScreen(): Screen {
    const el = h("div", { class: "slf" });
    const catsBox = h("div", { class: "slf-sec" });
    const optsBox = h("div", { class: "slf-sec" });
    const footer = h("div", { class: "slf-sticky" });
    const input = h("input", {
      class: "input",
      maxlength: String(CAT_MAX_LEN),
      placeholder: "Eigene Kategorie, z. B. Döner-Zutat",
      enterkeyhint: "done",
      autocomplete: "off",
      "aria-label": "Neue Kategorie",
    });
    const add = (raw: string) => {
      const name = cleanCatName(raw);
      if (!normalize(name)) return;
      send({ type: "addCat", name });
      sfx.pop();
    };
    const addBtn = h("button", { class: "btn btn-primary", type: "submit", "aria-label": "Hinzufügen" }, "+");
    const form = h(
      "form",
      {
        class: "slf-add",
        onsubmit: (e: Event) => {
          e.preventDefault();
          add(input.value);
          input.value = "";
        },
      },
      input,
      addBtn,
    );
    let ideasOpen = false;

    el.append(
      sheet(
        "karo",
        h(
          "div",
          { class: "slf-hero" },
          h("h2", null, h("span", { class: "slf-mark" }, "Stadt, Land, Fluss")),
          h("p", { class: "muted small" }, "Stellt eure Kategorien zusammen – Klassiker, Party oder ganz eigene."),
        ),
      ),
      sheet("karo", catsBox),
      sheet("karo", optsBox),
      footer,
    );

    return {
      el,
      update(s) {
        const v = s.view;
        const host = isHost();
        const set = v.settings;
        const on = v.cats.filter((c) => c.on);
        const canAdd = host || set.suggest;
        const patch = (p: SettingsPatch) => send({ type: "settings", patch: p });
        const presetActive = (id: (typeof PRESET_IDS)[number]) => {
          const want = PRESETS[id].cats.map(normalize).sort().join("|");
          return on.map((c) => normalize(c.name)).sort().join("|") === want;
        };
        const known = new Set(v.cats.map((c) => normalize(c.name)));
        const ideas = IDEAS.filter((i) => !known.has(normalize(i)));
        const n = on.length;
        const countCls = n < 5 || n > 10 ? "warn" : "good";

        const focused = document.activeElement === input;
        replace(
          catsBox,
          h("div", { class: "slf-lbl" }, "Kategorien-Sets"),
          h(
            "div",
            { class: "slf-presets" },
            PRESET_IDS.map((id) =>
              h(
                "button",
                {
                  type: "button",
                  class: "slf-preset",
                  "aria-pressed": String(presetActive(id)),
                  disabled: !host,
                  onclick: () => {
                    send({ type: "preset", preset: id });
                    sfx.rustle();
                  },
                },
                h("span", null, PRESETS[id].icon),
                h("b", null, PRESETS[id].name),
                h("small", null, `${PRESETS[id].cats.length} Kategorien`),
              ),
            ),
          ),
          h(
            "div",
            { class: "slf-lbl" },
            h("span", null, "Eure Kategorien"),
            h("span", { class: countCls }, `${n} aktiv · ideal 5–10`),
          ),
          h(
            "div",
            { class: "slf-cats" },
            v.cats.map((c, i) => {
              const mineSug = c.by === s.you;
              const canDel = host || mineSug;
              return h(
                "span",
                { class: `slf-cat${c.on ? " on" : ""}${c.by ? " sug" : ""}`, style: `--c:${groupColor(i + 1)}` },
                h(
                  "button",
                  {
                    type: "button",
                    class: "slf-cat-t",
                    "aria-pressed": String(c.on),
                    disabled: !host,
                    title: host ? (c.on ? "Deaktivieren" : "Aktivieren") : undefined,
                    onclick: () => {
                      send({ type: "toggleCat", id: c.id });
                      sfx.pop();
                    },
                  },
                  c.on ? "✓ " : "",
                  c.name,
                  c.by ? h("small", null, `💡 ${nameOf(c.by)}`) : null,
                ),
                canDel
                  ? h(
                      "button",
                      {
                        type: "button",
                        class: "slf-cat-x",
                        "aria-label": `${c.name} löschen`,
                        onclick: () => send({ type: "delCat", id: c.id }),
                      },
                      "×",
                    )
                  : null,
              );
            }),
          ),
          canAdd ? form : h("p", { class: "muted small" }, "Nur der Host fügt Kategorien hinzu."),
          canAdd && !host ? h("p", { class: "muted small" }, "Deine Ideen landen als Vorschlag 💡 – der Host schaltet sie frei.") : null,
          host ? h("p", { class: "muted small" }, "Tippe eine Kategorie an, um sie an- oder auszuschalten.") : null,
          canAdd && ideas.length
            ? (() => {
                const d = h(
                  "details",
                  { class: "slf-ideas", ...(ideasOpen ? { open: true } : {}) },
                  h("summary", null, `💡 Ideen (${ideas.length})`),
                  h(
                    "div",
                    { class: "slf-cats" },
                    ideas.map((idea) => h("button", { type: "button", class: "slf-idea", onclick: () => add(idea) }, `+ ${idea}`)),
                  ),
                );
                d.addEventListener("toggle", () => (ideasOpen = d.open));
                return d;
              })()
            : null,
        );
        if (focused) input.focus();

        const seg = <T extends number>(options: T[], cur: T, label: (o: T) => string, pick: (o: T) => void) =>
          h(
            "div",
            { class: "slf-seg", role: "group" },
            options.map((o) =>
              h("button", { type: "button", "aria-pressed": String(o === cur), disabled: !host, onclick: () => pick(o) }, label(o)),
            ),
          );
        const sw = (onv: boolean, title: string, sub: string, flip: () => void) =>
          h(
            "div",
            { class: "slf-row" },
            h("div", { class: "lbl" }, h("b", null, title), h("small", null, sub)),
            h("button", {
              type: "button",
              class: "slf-switch",
              role: "switch",
              "aria-checked": String(onv),
              "aria-label": title,
              disabled: !host,
              onclick: flip,
            }),
          );

        replace(
          optsBox,
          h("div", { class: "slf-lbl" }, "Runden-Einstellungen"),
          h("div", { class: "slf-opt" }, h("b", null, "Runden"), seg(ROUND_OPTIONS, set.rounds, String, (o) => patch({ rounds: o }))),
          h(
            "div",
            { class: "slf-opt" },
            h("b", null, "Zeit pro Runde"),
            seg(TIMER_OPTIONS, set.timer, (o) => (o === 0 ? "✋ Stopp" : `${fmtSecs(o)}${o < 60 ? " s" : ""}`), (o) => patch({ timer: o })),
            h(
              "small",
              null,
              set.timer === 0
                ? "Stopp-Modus: kein Timer – wer fertig ist, ruft STOPP!"
                : "Wer vorher fertig ist, kann trotzdem STOPP! rufen.",
            ),
          ),
          h(
            "div",
            { class: "slf-opt" },
            h("b", null, "Endspurt nach STOPP!"),
            seg(ENDSPURT_OPTIONS, set.endspurt, (o) => `${o} s`, (o) => patch({ endspurt: o })),
          ),
          sw(set.noHard, "Schwere Buchstaben weglassen", `Ohne ${HARD_LETTERS.join(", ")}`, () => patch({ noHard: !set.noHard })),
          sw(
            set.stopAll,
            "STOPP erst mit allen Feldern",
            set.stopAll ? "Wer STOPP ruft, muss alles ausgefüllt haben" : "STOPP geht jederzeit",
            () => patch({ stopAll: !set.stopAll }),
          ),
          sw(set.suggest, "Mitspieler schlagen vor", "Alle dürfen Kategorien-Ideen einreichen", () => patch({ suggest: !set.suggest })),
        );

        replace(
          footer,
          host
            ? h(
                "button",
                {
                  class: "btn btn-primary btn-lg",
                  type: "button",
                  disabled: n < MIN_ACTIVE || n > MAX_ACTIVE,
                  onclick: () => {
                    sfx.rustle();
                    send({ type: "start" });
                  },
                },
                n < MIN_ACTIVE ? `Mindestens ${MIN_ACTIVE} Kategorien wählen` : `✏️ Los geht's · ${n} Kategorien, ${set.rounds} Runden`,
              )
            : h("div", { class: "slf-wait muted" }, `✏️ ${nameOf(v.hostId)} stellt gerade alles ein …`),
        );
      },
    };
  }

  // ================================================================ Schreibblatt

  function sheetScreen(s0: GameUIState<View>): Screen {
    const v0 = s0.view;
    const letter = v0.letter ?? "?";
    const cats = v0.active;
    const el = h("div", { class: "slf" });
    const stampBox = h("div", { class: "slf-stampbox" });
    const hint = h("p", { class: "slf-spinhint" }, "Der Buchstabe wird gezogen …");
    const others = h("div", { class: "slf-others" });
    const clockNum = h("b", null, "");
    const clockSub = h("small", null, "");
    const clockBar = h("i");
    const clock = h("div", { class: "slf-clock" }, clockNum, clockBar, clockSub);
    const stopBtn = h("button", { class: "slf-stop", type: "button", disabled: true }, "STOPP!");
    const bar = h("div", { class: "slf-sticky" }, h("div", { class: "slf-bar" }, clock, stopBtn));
    let rush: HTMLElement | null = null;

    const inputs: HTMLInputElement[] = [];
    const lines: HTMLElement[] = [];
    const badges: HTMLElement[] = [];
    const mine = v0.write?.mine ?? cats.map(() => "");
    const rows = cats.map((cat, i) => {
      const inp = h("input", {
        class: "slf-input",
        maxlength: String(ANSWER_MAX_LEN),
        autocomplete: "off",
        autocapitalize: "sentences",
        spellcheck: "false",
        enterkeyhint: i === cats.length - 1 ? "done" : "next",
        "aria-label": cat,
        disabled: true,
        value: mine[i] ?? "",
      });
      const badge = h("span", { class: "slf-badge wait", "aria-hidden": "true" }, "?");
      const line = h(
        "label",
        { class: "slf-line" },
        badge,
        h("span", { class: "slf-field" }, h("small", null, cat), inp),
        h("span", { class: "slf-check", "aria-hidden": "true" }),
      );
      inputs.push(inp);
      lines.push(line);
      badges.push(badge);
      inp.addEventListener("input", () => {
        const was = line.classList.contains("ok");
        markLine(i);
        if (!was && line.classList.contains("ok")) sfx.pop();
        refreshStop();
        schedule();
      });
      inp.addEventListener("blur", () => flush());
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const next = inputs[i + 1];
        if (next) next.focus();
        else inp.blur();
      });
      return line;
    });
    const paper = h(
      "div",
      { class: "slf-paper" },
      h(
        "div",
        { class: "slf-head" },
        h(
          "div",
          { class: "t" },
          h("b", null, "Dein Zettel"),
          h("small", null, `${cats.length} Kategorien · ${v0.settings.timer ? `${fmtSecs(v0.settings.timer)}${v0.settings.timer < 60 ? " s" : " min"}` : "Stopp-Modus"}`),
        ),
        stampBox,
      ),
      hint,
      h("div", { class: "slf-rows" }, rows),
    );
    el.append(others, h("div", { class: "slf-sheet" }, paper), bar);

    const values = () => inputs.map((x) => x.value.replace(/\s+/g, " ").trim().slice(0, ANSWER_MAX_LEN));
    let lastSent = JSON.stringify(mine.map((x) => x.trim()));
    let timer: number | undefined;
    let revealed = false;
    let spinTimer: number | undefined;
    let sentFinal = false;
    let lastTick = -1;
    let stopSeen = !!v0.write?.stopBy;
    let collectSeen = false;

    function markLine(i: number) {
      const val = inputs[i].value.trim();
      const right = !revealed || startsWithLetter(val, letter);
      lines[i].classList.toggle("ok", !!val && right);
      lines[i].classList.toggle("bad", !!val && !right);
    }
    function sendNow(force = false) {
      clearTimeout(timer);
      const vals = values();
      const json = JSON.stringify(vals);
      if (!force && json === lastSent) return;
      lastSent = json;
      send({ type: "answers", answers: vals });
    }
    function schedule() {
      clearTimeout(timer);
      timer = window.setTimeout(() => flush(), 900);
    }
    function flush() {
      if (st?.view.phase === "write") sendNow();
    }
    function canStop(): boolean {
      const v = st?.view;
      if (!v || v.phase !== "write" || !revealed || v.write?.stopBy || finished()) return false;
      const vals = values();
      if (isHost()) return vals.some(Boolean);
      return v.settings.stopAll ? vals.every(Boolean) : vals.some(Boolean);
    }
    function refreshStop() {
      stopBtn.disabled = !canStop();
      stopBtn.classList.toggle("full", values().every(Boolean));
    }
    stopBtn.addEventListener("click", () => {
      if (!canStop()) return;
      clearTimeout(timer);
      lastSent = JSON.stringify(values());
      send({ type: "stop", answers: values() });
    });

    function reveal(animated: boolean) {
      if (revealed) return;
      revealed = true;
      clearTimeout(spinTimer);
      const stamp = h("div", { class: `slf-stamp${animated ? " hit" : ""}`, "aria-label": `Buchstabe ${letter}` }, letter);
      replace(stampBox, stamp);
      hint.remove();
      badges.forEach((b) => {
        b.textContent = letter;
        b.classList.remove("wait");
      });
      if (animated) {
        sfx.stamp();
        setTimeout(() => sfx.rustle(), 250);
        paper.classList.remove("shake");
        void paper.offsetWidth;
        paper.classList.add("shake");
      }
      inputs.forEach((_, i) => markLine(i));
      applyDisabled();
      if (animated && matchMedia("(pointer: fine)").matches) inputs.find((x) => !x.value)?.focus();
    }

    function spin() {
      const end = (v0.spinEnds ?? 0) - 120;
      const startAt = now();
      const total = Math.max(1, end - startAt);
      if (total < 400 || reduced()) {
        if (reduced() && total > 400) {
          spinTimer = window.setTimeout(() => reveal(true), total);
          replace(stampBox, h("div", { class: "slf-slot" }, h("span", null, "?")));
        } else reveal(false);
        return;
      }
      const pool = letterPool(v0.settings);
      const slot = h("div", { class: "slf-slot", "aria-hidden": "true" });
      replace(stampBox, slot);
      let prev = "";
      const step = () => {
        const t = now();
        if (t >= end) {
          reveal(true);
          return;
        }
        let l = pool[Math.floor(Math.random() * pool.length)];
        if (l === prev) l = pool[(pool.indexOf(l) + 1) % pool.length];
        prev = l;
        replace(slot, h("span", null, l));
        sfx.clack();
        const p = (t - startAt) / total;
        spinTimer = window.setTimeout(step, 45 + 320 * p * p);
      };
      step();
    }

    function applyDisabled() {
      const v = st?.view;
      const off = !revealed || !v || v.phase !== "write" || finished();
      for (const inp of inputs) inp.disabled = off;
      refreshStop();
    }

    function showRush(stopBy: string | null, collect: boolean) {
      if (!rush) {
        rush = h("div", { class: "slf-rush", role: "status", "aria-live": "assertive" });
        document.body.append(rush);
      }
      rush.classList.toggle("calm", collect && !stopBy);
      const who = stopBy ? (stopBy === st?.you ? "Du hast STOPP gerufen" : `${nameOf(stopBy)} ist fertig`) : "";
      replace(
        rush,
        h("div", null, h("b", null, collect ? "✋ Stifte weg!" : "STOPP!"), h("span", null, collect ? "Antworten werden eingesammelt …" : who)),
        collect ? null : h("div", { class: "n" }),
      );
    }

    function tickLoop() {
      const v = st?.view;
      if (!v) return;
      const w = v.write;
      const endsAt = w?.endsAt ?? null;
      if (v.phase === "write" && revealed && endsAt !== null) {
        const leftMs = Math.max(0, endsAt - now());
        const left = Math.ceil(leftMs / 1000);
        const total = w?.stopBy ? v.settings.endspurt * 1000 : v.settings.timer * 1000;
        clockNum.textContent = fmtSecs(left) + (left < 60 ? " s" : "");
        clock.classList.toggle("low", left <= 10);
        clockBar.style.setProperty("--p", String(Math.min(1, leftMs / Math.max(1, total))));
        const n = rush?.querySelector(".n");
        if (n) n.textContent = String(left);
        if (left <= 5 && left > 0 && left !== lastTick) {
          lastTick = left;
          sfx.tick(left === 1);
        }
      } else if (v.phase === "write" && revealed) {
        clockNum.textContent = "Ohne Timer";
        clock.classList.remove("low");
        clockBar.style.setProperty("--p", "1");
      } else if (v.phase === "spin" || !revealed) {
        clockNum.textContent = "Gleich geht's los";
        clockBar.style.setProperty("--p", "1");
      } else {
        clockNum.textContent = "Zeit um!";
        clockBar.style.setProperty("--p", "0");
      }
    }
    const loop = window.setInterval(tickLoop, 200);

    if (v0.phase === "spin") spin();
    else reveal(false);

    return {
      el,
      update(s) {
        const v = s.view;
        const w = v.write;
        if (v.phase !== "spin" && !revealed) reveal(true);
        applyDisabled();
        // Fortschritt der anderen
        replace(
          others,
          s.players
            .filter((p) => p.id !== s.you && w && p.id in w.filled)
            .map((p) =>
              h(
                "span",
                { class: "slf-other" },
                "✏️",
                h("b", null, p.name),
                h("i", { style: `--p:${(w!.filled[p.id] ?? 0) / Math.max(1, cats.length)}` }),
                `${w!.filled[p.id] ?? 0}/${cats.length}`,
              ),
            ),
        );
        const filledMine = values().filter(Boolean).length;
        clockSub.textContent =
          v.phase === "write" && w?.stopBy ? `Endspurt! · ${filledMine}/${cats.length} ausgefüllt` : `${filledMine}/${cats.length} ausgefüllt`;
        if (w?.stopBy && !stopSeen) {
          stopSeen = true;
          sfx.buzzer();
          paper.classList.remove("shake");
          void paper.offsetWidth;
          paper.classList.add("shake");
          showRush(w.stopBy, false);
        } else if (w?.stopBy && !rush && v.phase === "write") showRush(w.stopBy, false);
        if (v.phase === "collect" && !collectSeen) {
          collectSeen = true;
          if (!w?.stopBy) sfx.time();
          showRush(w?.stopBy ?? null, true);
        }
        if (v.phase === "collect" && !sentFinal) {
          sentFinal = true;
          sendNow(true);
        }
        tickLoop();
      },
      destroy() {
        clearTimeout(timer);
        clearTimeout(spinTimer);
        clearInterval(loop);
        rush?.remove();
      },
    };
  }

  // ================================================================ Auswertung

  function reviewScreen(s0: GameUIState<View>): Screen {
    const v0 = s0.view;
    const r0 = v0.review!;
    const cat = v0.active[r0.idx];
    const last = r0.idx === v0.active.length - 1;
    const el = h("div", { class: "slf" });
    const notes = h("div", { class: "slf-notes" });
    const footer = h("div", { class: "slf-sticky" });
    const seenBad = new Set<string>(r0.entries.filter((e) => e.status === "veto").map((e) => e.id));
    sfx.rustle();

    el.append(
      sheet(
        "",
        h(
          "div",
          { class: "slf-head" },
          h(
            "div",
            { class: "t" },
            h("small", null, `Kategorie ${r0.idx + 1} von ${v0.active.length}`),
            h("div", { class: "slf-cattitle" }, h("span", { class: "slf-mark" }, cat)),
          ),
          h("div", { class: "slf-stamp small", "aria-label": `Buchstabe ${v0.letter}` }, v0.letter ?? ""),
        ),
        h(
          "div",
          { class: "slf-dots", "aria-hidden": "true" },
          v0.active.map((_, i) => h("i", { class: i < r0.idx ? "done" : i === r0.idx ? "cur" : "" })),
        ),
      ),
      h(
        "div",
        { class: "slf-legend" },
        h("span", null, "20 · einzige Antwort"),
        h("span", null, "10 · eigene"),
        h("span", null, "5 · doppelt"),
        h("span", null, "0 · leer / falsch / gestrichen"),
      ),
      notes,
      footer,
    );

    function note(e: ReviewEntry, v: View, you: string, players: PublicPlayer[]) {
      const isMine = e.id === you;
      const vetoedByMe = e.vetoes.includes(you);
      const bad = e.status !== "ok";
      const need = v.review!.need;
      const dupWith = e.group
        ? v.review!.entries.filter((x) => x.group === e.group && x.id !== e.id).map((x) => nameOf(x.id, players))
        : [];
      const why =
        e.status !== "ok"
          ? STATUS_TEXT[e.status]
          : e.pts === 20
            ? "🎯 Einzige gültige Antwort!"
            : e.group
              ? `Gleiche Antwort wie ${dupWith.join(", ")}`
              : "Eigene Antwort";
      const canAct = !isMine && !!e.text && !finished();
      return h(
        "div",
        { class: `slf-note${isMine ? " mine" : ""}${bad ? " bad" : ""}`, style: e.group ? `--g:${groupColor(e.group)}` : "" },
        h(
          "div",
          { class: "slf-note-top" },
          h("span", { class: "who" }, nameOf(e.id, players) + (isMine ? " (du)" : "")),
          h("span", { class: `slf-pts p${e.pts}` }, String(e.pts)),
        ),
        h("div", { class: `slf-ans${e.text ? "" : " empty"}${e.group && !bad ? " dup" : ""}` }, e.text || "— leer —"),
        h(
          "div",
          { class: `slf-why${e.likes ? " star" : ""}` },
          why,
          e.vetoes.length && e.status !== "veto" ? ` · 🤔 ${e.vetoes.length}/${need} Zweifel` : "",
          e.likes ? ` · ⭐ ${e.likes}` : "",
        ),
        canAct
          ? h(
              "div",
              { class: "slf-acts" },
              e.status !== "empty" && e.status !== "letter"
                ? h(
                    "button",
                    {
                      type: "button",
                      class: "slf-act veto",
                      "aria-pressed": String(vetoedByMe),
                      onclick: () => send({ type: "veto", target: e.id, on: !vetoedByMe }),
                    },
                    vetoedByMe ? "↩️ Doch okay" : "🤔 Anzweifeln",
                    e.vetoes.length ? ` ${e.vetoes.length}/${need}` : "",
                  )
                : null,
              h(
                "button",
                {
                  type: "button",
                  class: "slf-act like",
                  "aria-pressed": String(e.liked),
                  "aria-label": "Lustige Antwort – Stern geben",
                  onclick: () => {
                    if (!e.liked) sfx.pop();
                    send({ type: "like", target: e.id, on: !e.liked });
                  },
                },
                e.liked ? "⭐ Gefällt dir" : "☆ Lustig",
              ),
            )
          : isMine && e.vetoes.length
            ? h("div", { class: "slf-why" }, `Angezweifelt von ${e.vetoes.map((id) => nameOf(id, players)).join(", ")}`)
            : null,
      );
    }

    return {
      el,
      update(s) {
        const v = s.view;
        const r = v.review;
        if (!r) return;
        // Leere ans Ende, sonst Sitzreihenfolge
        const order = [...r.entries].sort((a, b) => Number(!a.text) - Number(!b.text));
        for (const e of r.entries) {
          if (e.status === "veto" && !seenBad.has(e.id)) {
            seenBad.add(e.id);
            sfx.scratch();
          }
          if (e.status !== "veto") seenBad.delete(e.id);
        }
        replace(notes, order.map((e) => note(e, v, s.you, s.players)));
        const ready = r.ready.includes(s.you);
        const n = s.players.length;
        replace(
          footer,
          finished()
            ? null
            : h(
                "div",
                { class: isHost() ? "slf-btns" : "" },
                h(
                  "button",
                  {
                    class: "btn btn-lg slf-readybtn",
                    type: "button",
                    "aria-pressed": String(ready),
                    disabled: ready,
                    onclick: () => send({ type: "ready" }),
                  },
                  ready ? `✓ Warte auf andere (${r.ready.length}/${n})` : `Passt ✓  (${r.ready.length}/${n})`,
                ),
                isHost()
                  ? h(
                      "button",
                      { class: "btn btn-primary btn-lg", type: "button", onclick: () => send({ type: "next" }), title: "Weiter" },
                      last ? "Auswerten ⏭" : "Weiter ⏭",
                    )
                  : null,
              ),
        );
      },
    };
  }

  // ================================================================ Zwischenstand / Podest

  function rankList(v: View, you: string, players: PublicPlayer[]) {
    const ranked = ranking(v, players);
    const max = Math.max(1, ...ranked.map((p) => v.scores[p.id] ?? 0));
    let place = 0;
    let prev = -1;
    return h(
      "div",
      { class: "slf-rank" },
      ranked.map((p, i) => {
        const sc = v.scores[p.id] ?? 0;
        if (sc !== prev) place = i + 1;
        prev = sc;
        const g = v.gained[p.id] ?? 0;
        return h(
          "div",
          { class: `slf-rrow${p.id === you ? " me" : ""}`, style: `animation-delay:${i * 0.07}s` },
          h("span", { class: "pl" }, place === 1 ? "🥇" : place === 2 ? "🥈" : place === 3 ? "🥉" : `${place}.`),
          h(
            "span",
            { class: "nm" },
            h("b", null, p.name + (p.id === you ? " (du)" : "")),
            h("i", { style: `--p:${sc / max};--c:${groupColor(i + 1)}` }),
          ),
          h("span", { class: "sc" }, String(sc), h("small", null, g ? `+${g}` : "±0")),
        );
      }),
    );
  }

  function sheetDetails(v: View, you: string, players: PublicPlayer[]) {
    if (!v.sheet) return null;
    const rows = [...v.sheet].sort((a, b) => Number(b.id === you) - Number(a.id === you));
    return rows.map((row) =>
      h(
        "details",
        { class: "slf-detail", ...(row.id === you ? { open: true } : {}) },
        h("summary", null, h("span", null, nameOf(row.id, players) + (row.id === you ? " (du)" : "")), h("span", { class: "muted" }, `+${v.gained[row.id] ?? 0}`)),
        h(
          "div",
          { class: "slf-dl" },
          row.answers.flatMap((a, i) => [
            h("span", { class: "c" }, v.active[i]),
            h("span", { class: `a${a.status !== "ok" && a.text ? " bad" : ""}` }, a.text || "–"),
            h("span", { class: "p" }, String(a.pts)),
          ]),
        ),
      ),
    );
  }

  function boardScreen(s0: GameUIState<View>): Screen {
    const v = s0.view;
    const el = h("div", { class: "slf" });
    const footer = h("div", { class: "slf-sticky" });
    sfx.fanfare();
    el.append(
      sheet(
        "",
        h(
          "div",
          { class: "slf-head" },
          h("div", { class: "t" }, h("b", null, "Zwischenstand"), h("small", null, `nach Runde ${v.round} von ${v.rounds}`)),
          h("div", { class: "slf-stamp small" }, v.letter ?? ""),
        ),
        rankList(v, s0.you, s0.players),
      ),
      sheet("karo", h("div", { class: "slf-sec" }, h("div", { class: "slf-lbl" }, "Gezogene Buchstaben"), abcStrip(v))),
      sheet("", h("div", { class: "slf-sec" }, h("div", { class: "slf-lbl" }, "Alle Antworten dieser Runde"), sheetDetails(v, s0.you, s0.players))),
      footer,
    );
    return {
      el,
      update(s) {
        replace(
          footer,
          isHost()
            ? h(
                "button",
                { class: "btn btn-primary btn-lg", type: "button", onclick: () => send({ type: "next" }) },
                `✏️ Runde ${s.view.round + 1} starten`,
              )
            : h("div", { class: "slf-wait muted" }, `Gleich startet Runde ${s.view.round + 1} …`),
        );
      },
    };
  }

  function doneScreen(s0: GameUIState<View>): Screen {
    const v = s0.view;
    const el = h("div", { class: "slf" });
    const ranked = ranking(v, s0.players);
    sfx.fanfare();
    const step = (idx: number) => {
      const p = ranked[idx];
      if (!p) return h("div");
      return h(
        "div",
        { class: `slf-step s${idx + 1}` },
        idx === 0 ? h("span", { class: "crown", "aria-hidden": "true" }, "👑") : null,
        h("span", { class: "nm" }, p.name),
        h("div", { class: "block" }, String(idx + 1), h("small", null, `${v.scores[p.id] ?? 0} P.`)),
      );
    };
    const best = (b: Best) =>
      h(
        "div",
        { class: "slf-bestrow" },
        h("span", { class: "a" }, `„${b.text}“`),
        h("small", null, `${nameOf(b.by, s0.players)} · ${b.cat} mit ${b.letter}${b.likes ? ` · ⭐ ${b.likes}` : " · 🎯 20 Punkte"}`),
      );
    replace(
      el,
      sheet(
        "karo",
        h("div", { class: "slf-hero" }, h("h2", null, h("span", { class: "slf-mark" }, "Siegerehrung"))),
        h("div", { class: "slf-podium" }, step(1), step(0), step(2)),
      ),
      v.best && v.best.length
        ? sheet(
            "",
            h(
              "div",
              { class: "slf-sec" },
              h("div", { class: "slf-lbl" }, v.best.some((b) => b.likes) ? "⭐ Die besten Antworten" : "🎯 Geistesblitze"),
              h("div", { class: "slf-best" }, v.best.map(best)),
            ),
          )
        : null,
      sheet("", h("div", { class: "slf-sec" }, h("div", { class: "slf-lbl" }, "Endstand"), rankList(v, s0.you, s0.players))),
      sheet("", h("div", { class: "slf-sec" }, h("div", { class: "slf-lbl" }, "Letzte Runde"), sheetDetails(v, s0.you, s0.players))),
    );
    return { el, update() {} };
  }

  // ================================================================ Rahmen

  return {
    update(s) {
      st = s;
      const v = s.view;
      clockOffset = Math.max(clockOffset, v.serverNow - Date.now());
      renderTop(v);
      const sheetPhase = v.phase === "spin" || v.phase === "write" || v.phase === "collect";
      const key =
        v.phase === "prep"
          ? "prep"
          : sheetPhase
            ? `sheet:${v.round}`
            : v.phase === "review"
              ? `review:${v.round}:${v.review?.idx}`
              : `${v.phase}:${v.round}`;
      if (key !== screenKey) {
        screen?.destroy?.();
        screenKey = key;
        screen =
          v.phase === "prep"
            ? prepScreen()
            : sheetPhase
              ? sheetScreen(s)
              : v.phase === "review"
                ? reviewScreen(s)
                : v.phase === "board"
                  ? boardScreen(s)
                  : doneScreen(s);
        replace(body, screen.el);
        window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
      }
      screen!.update(s);
    },
    destroy() {
      screen?.destroy?.();
      root.removeEventListener("pointerdown", unlock);
      sfx.close();
    },
  };
});
