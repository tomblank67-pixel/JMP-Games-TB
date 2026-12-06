/**
 * Stadtbaron – Styles. Alle Klassen tragen das Präfix „stadtbaron-“ (im Text unten als „§“
 * geschrieben und beim Einfügen ersetzt). Nur Design-Variablen aus public/styles.css.
 */
import { injectStyle } from "../../client/dom";

/** Klassennamen mit Präfix: k("cell", "side-b") → "stadtbaron-cell stadtbaron-side-b" */
export const k = (...names: string[]) => names.map((n) => `stadtbaron-${n}`).join(" ");

/* Maße des Bretts: Ecke = C Einheiten, Rand = 1 Einheit, gesamt T = 2C + 9 */
export const CORNER = 1.55;
export const TOTAL = CORNER * 2 + 9;

const CSS = `
.§root {
  --§felt: color-mix(in srgb, var(--fun-4) 22%, var(--surface));
  --§line: color-mix(in srgb, var(--text) 16%, transparent);
  --§sand: color-mix(in srgb, var(--fun-3) 40%, var(--surface));
  --§water: color-mix(in srgb, var(--fun-5) 55%, var(--sky));
  --§wall: color-mix(in srgb, var(--fun-3) 18%, var(--surface));
  --§roof: var(--fun-1);
  --§roof-side: color-mix(in srgb, var(--fun-1) 70%, var(--ground-edge));
  --§hotel: var(--fun-6);
  --§hotel-side: color-mix(in srgb, var(--fun-6) 60%, var(--ground-edge));
  --§gold: var(--fun-3);
  display: flex; flex-direction: column; gap: var(--space-3);
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
.§root button { touch-action: manipulation; }

/* ---------- Kopfzeile ---------- */
.§bar {
  display: flex; align-items: center; gap: var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
  border-radius: var(--radius-lg); background: var(--glass); box-shadow: var(--shadow);
  border: 1px solid var(--glass-border);
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
}
.§bar-text { flex: 1; min-width: 0; line-height: 1.2; }
.§bar-main { font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.§bar-sub { font-size: .8rem; color: var(--muted); }
.§bar .icon-btn { flex: none; font-size: 1.2rem; }
.§bar .icon-btn.off { opacity: .45; }

/* ---------- Brett ---------- */
.§stage { perspective: 1100px; perspective-origin: 50% 0%; }
.§board {
  position: relative; width: 100%; aspect-ratio: 1; container-type: inline-size;
  display: grid; gap: 0.25cqw; padding: 0.6cqw;
  grid-template-columns: ${CORNER}fr repeat(9, 1fr) ${CORNER}fr;
  grid-template-rows: ${CORNER}fr repeat(9, 1fr) ${CORNER}fr;
  border-radius: 2.2cqw;
  background: linear-gradient(145deg, var(--§felt), color-mix(in srgb, var(--fun-4) 30%, var(--surface)));
  background-color: var(--§felt);
  box-shadow: var(--shadow), 0 1.4cqw 0 color-mix(in srgb, var(--ground-edge) 75%, var(--surface)), 0 2.4cqw 3cqw color-mix(in srgb, var(--text) 20%, transparent);
  transform-style: preserve-3d; transform-origin: 50% 60%;
  transition: transform .7s cubic-bezier(.2,.8,.2,1);
}
.§stage.is-3d .§board { transform: rotateX(34deg) scale(.9) translateY(-3%); }

.§cell {
  position: relative; display: flex; min-width: 0; min-height: 0;
  background: var(--surface); border-radius: 0.7cqw;
  box-shadow: inset 0 0 0 0.12cqw var(--§line);
  cursor: pointer; transform-style: preserve-3d; touch-action: manipulation; -webkit-tap-highlight-color: transparent;
  transition: background-color .3s;
}
.§cell.owned { background: color-mix(in srgb, var(--owner) 14%, var(--surface)); }
.§cell::after { /* Besitzer-Streifen an der Außenkante */
  content: ""; position: absolute; background: var(--owner, transparent); border-radius: 0.4cqw; pointer-events: none;
}
.§side-b { flex-direction: column; }
.§side-t { flex-direction: column-reverse; }
.§side-l { flex-direction: row-reverse; }
.§side-r { flex-direction: row; }
.§side-b::after { left: 12%; right: 12%; bottom: 0.25cqw; height: 0.55cqw; }
.§side-t::after { left: 12%; right: 12%; top: 0.25cqw; height: 0.55cqw; }
.§side-l::after { top: 12%; bottom: 12%; left: 0.25cqw; width: 0.55cqw; }
.§side-r::after { top: 12%; bottom: 12%; right: 0.25cqw; width: 0.55cqw; }

.§band {
  position: relative; flex: none; background: var(--band); transform-style: preserve-3d;
  box-shadow: inset 0 -0.3cqw 0 color-mix(in srgb, var(--text) 14%, transparent);
}
.§side-b .§band { height: 24%; border-radius: 0.7cqw 0.7cqw 0 0; }
.§side-t .§band { height: 24%; border-radius: 0 0 0.7cqw 0.7cqw; }
.§side-l .§band { width: 24%; border-radius: 0 0.7cqw 0.7cqw 0; }
.§side-r .§band { width: 24%; border-radius: 0.7cqw 0 0 0.7cqw; }

.§body {
  flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 0.2cqw; padding: 0.3cqw; text-align: center; overflow: hidden;
}
.§icon { font-size: 3.3cqw; line-height: 1; filter: drop-shadow(0 0.2cqw 0.2cqw color-mix(in srgb, var(--text) 25%, transparent)); }
.§name { display: none; font-size: 1.22cqw; font-weight: 700; line-height: 1.05; color: var(--text); hyphens: manual; }
.§price { display: none; font-size: 1.1cqw; color: var(--muted); font-weight: 600; }
@container (min-width: 470px) {
  .§name, .§price { display: block; }
  .§icon { font-size: 2.7cqw; }
  .§side-l .§body, .§side-r .§body { flex-direction: column; }
}
.§cell.mortgaged .§body { opacity: .45; }
.§cell.mortgaged .§band {
  background: repeating-linear-gradient(135deg, var(--band) 0 0.6cqw, color-mix(in srgb, var(--band) 40%, var(--surface)) 0.6cqw 1.2cqw);
}
.§cell.mortgaged .§body::before { content: "🏦"; position: absolute; font-size: 2cqw; right: 0.4cqw; top: 0.4cqw; opacity: .9; }
.§cell.landed { animation: §landed 1.2s ease-out; }
.§cell.focus { box-shadow: inset 0 0 0 0.45cqw var(--accent); }

/* Ecken */
.§corner { background: color-mix(in srgb, var(--fun-3) 16%, var(--surface)); align-items: center; justify-content: center; }
.§corner .§body { gap: 0.4cqw; }
.§corner .§icon { font-size: 5.2cqw; }
.§corner .§name { display: block; font-size: 1.3cqw; font-weight: 900; text-transform: uppercase; letter-spacing: .02em; }
.§corner-go { background: linear-gradient(135deg, color-mix(in srgb, var(--success) 26%, var(--surface)), var(--surface)); }
.§corner-go .§name { color: var(--success); font-size: 2.4cqw; }
.§corner-jail .§body { display: none; }
.§jail-box {
  position: absolute; right: 0.5cqw; top: 0.5cqw; width: 66%; height: 66%; border-radius: 0.8cqw;
  background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--fun-2) 30%, var(--surface)) 0 1.1cqw, color-mix(in srgb, var(--text) 55%, transparent) 1.1cqw 1.45cqw);
  box-shadow: inset 0 0 0 0.3cqw color-mix(in srgb, var(--text) 50%, transparent);
  display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 0.3cqw; padding-bottom: 0.4cqw;
}
.§jail-box b { font-size: 3.4cqw; line-height: 1; }
.§jail-box span { font-size: 1.05cqw; font-weight: 900; background: var(--surface); padding: 0 0.4cqw; border-radius: 0.4cqw; }
.§visit { position: absolute; left: 0.6cqw; bottom: 0.4cqw; font-size: 1.05cqw; font-weight: 800; color: var(--muted); }
.§corner-park .§icon { animation: §bob 3.2s ease-in-out infinite; }
.§corner-cop { background: linear-gradient(135deg, color-mix(in srgb, var(--danger) 20%, var(--surface)), var(--surface)); }
.§cell.tax { background: color-mix(in srgb, var(--warning) 12%, var(--surface)); }
.§cell.ereignis .§icon, .§cell.gemeinschaft .§icon { font-size: 3.6cqw; }
.§cell.ereignis { background: color-mix(in srgb, var(--fun-2) 14%, var(--surface)); }
.§cell.gemeinschaft { background: color-mix(in srgb, var(--fun-5) 14%, var(--surface)); }

/* ---------- Gebäude (2.5D) ---------- */
.§blds {
  position: absolute; z-index: 3; display: flex; align-items: flex-end; justify-content: center; pointer-events: none;
  transform-style: preserve-3d;
}
.§side-b .§blds, .§side-t .§blds { left: -6%; right: -6%; bottom: 22%; }
.§side-t .§blds { bottom: -55%; }
.§side-l .§blds, .§side-r .§blds { top: 0; bottom: 0; left: 0; right: 0; flex-direction: column; align-items: center; justify-content: center; }
.§bld { flex: none; transform-origin: 50% 100%; filter: drop-shadow(0 0.35cqw 0.25cqw color-mix(in srgb, var(--text) 35%, transparent)); }
.§bld.house { width: 3.6cqw; height: 3.9cqw; margin: 0 -0.75cqw; }
.§side-l .§bld.house, .§side-r .§bld.house { width: 3.1cqw; height: 3.35cqw; margin: -1.15cqw 0; }
.§bld.hotel { width: 3.9cqw; height: 6cqw; }
.§stage.is-3d .§bld { transform: rotateX(-34deg); }
.§bld.pop { animation: §pop .55s cubic-bezier(.3,1.6,.5,1); }
.§stage.is-3d .§bld.pop { animation: §pop3d .55s cubic-bezier(.3,1.6,.5,1); }
.§h-wall { fill: var(--§wall); }
.§h-side { fill: color-mix(in srgb, var(--§wall) 55%, var(--muted)); }
.§h-roof { fill: var(--§roof); }
.§h-roof2 { fill: var(--§roof-side); }
.§h-door { fill: color-mix(in srgb, var(--fun-2) 60%, var(--text)); }
.§t-wall { fill: var(--§hotel); }
.§t-side { fill: var(--§hotel-side); }
.§t-win { fill: var(--fun-3); }
.§t-roof { fill: var(--fun-3); }

/* ---------- Mitte: Park & Stadt ---------- */
.§center {
  grid-area: 2 / 2 / 11 / 11; position: relative; border-radius: 1.4cqw; overflow: hidden;
  box-shadow: inset 0 0 0 0.25cqw color-mix(in srgb, var(--ground-edge) 60%, transparent);
}
.§scene { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.§sc-grass { fill: var(--ground); }
.§sc-grass2 { fill: color-mix(in srgb, var(--ground) 70%, var(--fun-4)); }
.§sc-path { fill: none; stroke: var(--§sand); stroke-linecap: round; }
.§sc-water { fill: var(--§water); }
.§sc-water2 { fill: none; stroke: color-mix(in srgb, var(--surface) 70%, transparent); stroke-width: .5; stroke-linecap: round; }
.§sc-tree { fill: var(--hill-3); }
.§sc-tree2 { fill: var(--hill-1); }
.§sc-trunk { fill: color-mix(in srgb, var(--fun-2) 45%, var(--text)); }
.§sc-tower { fill: color-mix(in srgb, var(--surface) 80%, var(--muted)); }
.§sc-tower2 { fill: color-mix(in srgb, var(--surface) 45%, var(--muted)); }
.§sc-pod { fill: var(--accent); }
.§sc-glass { fill: color-mix(in srgb, var(--fun-5) 60%, var(--surface)); }
.§sc-block { fill: color-mix(in srgb, var(--fun-2) 35%, var(--surface)); }
.§sc-block2 { fill: color-mix(in srgb, var(--fun-2) 35%, var(--muted)); }
.§sc-win { fill: color-mix(in srgb, var(--fun-3) 70%, var(--surface)); }
.§sc-red { fill: var(--danger); }
.§sc-label { font: 800 2.6px var(--font); fill: var(--text); paint-order: stroke; stroke: var(--surface); stroke-width: .7px; }
.§sc-flower1 { fill: var(--fun-1); } .§sc-flower2 { fill: var(--fun-3); } .§sc-flower3 { fill: var(--fun-6); }
.§sc-bench { fill: color-mix(in srgb, var(--fun-2) 55%, var(--text)); }
.§sc-blink { animation: §blink 1.6s steps(2) infinite; }
.§sc-duck { animation: §swim 9s ease-in-out infinite; }
.§sc-cloud { fill: var(--surface); opacity: .55; animation: §drift 26s linear infinite; }

.§logo {
  position: absolute; left: 50%; top: 9%; translate: -50% 0; z-index: 2; white-space: nowrap;
  padding: 0.7cqw 2.6cqw; border-radius: 99px; transform: rotate(-4deg);
  font-weight: 900; font-size: 4.6cqw; letter-spacing: .02em; color: var(--on-accent);
  background: linear-gradient(90deg, var(--fun-1), var(--fun-2) 45%, var(--fun-6));
  box-shadow: 0 0.6cqw 0 color-mix(in srgb, var(--fun-6) 55%, var(--text)), 0 1.2cqw 2cqw color-mix(in srgb, var(--text) 25%, transparent);
}
.§deck {
  position: absolute; z-index: 2; width: 17cqw; aspect-ratio: 1.45; border-radius: 1.2cqw;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .3cqw;
  font-weight: 900; font-size: 1.6cqw; letter-spacing: .05em; text-transform: uppercase; color: var(--text);
  box-shadow: 0.35cqw 0.35cqw 0 color-mix(in srgb, var(--deck) 55%, var(--surface)), 0.7cqw 0.7cqw 0 color-mix(in srgb, var(--deck) 35%, var(--surface)), 1cqw 1.4cqw 1.6cqw color-mix(in srgb, var(--text) 25%, transparent);
  background: linear-gradient(135deg, color-mix(in srgb, var(--deck) 35%, var(--surface)), var(--surface));
  border: 0.3cqw solid var(--deck);
}
.§deck b { font-size: 4cqw; line-height: 1; }
.§deck-e { --deck: var(--fun-2); left: 8%; bottom: 22%; transform: rotate(-14deg); }
.§deck-g { --deck: var(--fun-5); right: 8%; top: 30%; transform: rotate(12deg); }
.§deck.draw { animation: §shake .5s ease; }
.§pot {
  position: absolute; left: 50%; top: 22%; translate: -50% 0; z-index: 2;
  padding: 0.4cqw 1.6cqw; border-radius: 99px; font-weight: 800; font-size: 2cqw;
  background: var(--glass); box-shadow: var(--shadow);
}

/* Würfel (3D) */
.§dice { position: absolute; left: 50%; top: 50%; translate: -50% -50%; z-index: 3; display: flex; gap: 3cqw; perspective: 400px; }
.§die { width: 8.5cqw; height: 8.5cqw; position: relative; transform-style: preserve-3d; transition: transform 1s cubic-bezier(.2,.9,.25,1.05); }
.§face {
  position: absolute; inset: 0; border-radius: 1.4cqw; background: var(--surface);
  box-shadow: inset 0 0 0 0.25cqw color-mix(in srgb, var(--text) 12%, transparent), inset -0.5cqw -0.5cqw 1cqw color-mix(in srgb, var(--text) 10%, transparent);
  display: grid; grid-template: repeat(3, 1fr) / repeat(3, 1fr); padding: 1.1cqw; backface-visibility: hidden;
}
.§face i { width: 1.7cqw; height: 1.7cqw; border-radius: 50%; background: var(--text); place-self: center; }
.§face.f1 i { background: var(--danger); width: 2.3cqw; height: 2.3cqw; }
.§face.f1 { transform: translateZ(4.25cqw); }
.§face.f6 { transform: rotateY(180deg) translateZ(4.25cqw); }
.§face.f2 { transform: rotateY(90deg) translateZ(4.25cqw); }
.§face.f5 { transform: rotateY(-90deg) translateZ(4.25cqw); }
.§face.f3 { transform: rotateX(90deg) translateZ(4.25cqw); }
.§face.f4 { transform: rotateX(-90deg) translateZ(4.25cqw); }
.§dice.dbl .§face { box-shadow: inset 0 0 0 0.4cqw var(--fun-3); }

/* Gezogene Karte in der Mitte */
.§reveal {
  position: absolute; left: 50%; top: 50%; z-index: 6; width: min(78%, 60cqw);
  translate: -50% -50%; border-radius: 2cqw; overflow: hidden; cursor: pointer;
  background: var(--surface); box-shadow: 0 2cqw 5cqw color-mix(in srgb, var(--text) 40%, transparent);
  border: 0.5cqw solid var(--deck);
  animation: §cardIn .55s cubic-bezier(.2,1.4,.4,1);
}
.§reveal.out { animation: §cardOut .35s ease-in forwards; }
.§reveal-head { padding: 1.4cqw 2cqw; background: var(--deck); color: var(--text); font-weight: 900; font-size: 2.6cqw; letter-spacing: .06em; text-transform: uppercase; display: flex; justify-content: space-between; }
.§reveal-text { padding: 2.6cqw; font-size: max(13px, 3.1cqw); font-weight: 700; line-height: 1.3; text-wrap: balance; }
.§reveal-who { padding: 0 2.6cqw 2cqw; font-size: max(11px, 2.2cqw); color: var(--muted); }

/* Sieger */
.§win {
  position: absolute; inset: 6%; z-index: 7; border-radius: 2cqw;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.2cqw; text-align: center;
  background: var(--glass); box-shadow: var(--shadow); padding: 3cqw;
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  animation: §cardIn .7s cubic-bezier(.2,1.4,.4,1);
}
.§win-token { font-size: 13cqw; line-height: 1; animation: §bob 1.6s ease-in-out infinite; }
.§win-title { font-weight: 900; font-size: max(18px, 5cqw); }
.§win-sub { color: var(--muted); font-size: max(12px, 2.6cqw); }

/* ---------- Figuren ---------- */
.§tokens { position: absolute; inset: 0; pointer-events: none; z-index: 5; transform-style: preserve-3d; }
.§token {
  position: absolute; left: 0; top: 0; width: 6.4cqw; height: 6.4cqw;
  transform: translate(calc(var(--x) * 1cqw - 50%), calc(var(--y) * 1cqw - 50%));
  transition: transform .2s cubic-bezier(.3,.7,.4,1); transform-style: preserve-3d;
}
.§token.fly { transition-duration: .7s; transition-timing-function: cubic-bezier(.5,0,.3,1); }
.§token-in {
  width: 100%; height: 100%; border-radius: 50%; display: grid; place-items: center;
  font-size: 4cqw; line-height: 1; background: var(--surface); transform-origin: 50% 100%;
  box-shadow: 0 0 0 0.45cqw var(--seat), 0 0.8cqw 0.9cqw color-mix(in srgb, var(--text) 40%, transparent);
}
.§stage.is-3d .§token-in { transform: rotateX(-34deg) translateY(-30%); }
.§token.hop .§token-in { animation: §hop .2s ease-out; }
.§stage.is-3d .§token.hop .§token-in { animation: §hop3d .2s ease-out; }
.§token.active { z-index: 2; }
.§token.active .§token-in { box-shadow: 0 0 0 0.45cqw var(--seat), 0 0 0 1.1cqw color-mix(in srgb, var(--seat) 35%, transparent), 0 0.8cqw 0.9cqw color-mix(in srgb, var(--text) 40%, transparent); }
.§token.jailed .§token-in { filter: grayscale(.5); }

/* ---------- Aktionen ---------- */
.§actions { position: relative; overflow: hidden; }
.§actions.mine { box-shadow: var(--shadow), 0 0 0 3px var(--seat, var(--accent)); }
.§act-head { display: flex; align-items: center; gap: var(--space-3); }
.§act-token {
  flex: none; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-size: 1.5rem;
  background: var(--surface); box-shadow: 0 0 0 3px var(--seat);
}
.§act-title { font-weight: 800; font-size: 1.05rem; line-height: 1.2; }
.§act-sub { font-size: .88rem; color: var(--muted); }
.§btns { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.§btns > .wide { grid-column: 1 / -1; }
.§btns > .btn { padding-inline: var(--space-2); white-space: nowrap; }
.§roll { font-size: 1.2rem; min-height: 60px; }
.§roll:not(:disabled) { animation: §pulse 1.8s ease-in-out infinite; }
.§timer { position: absolute; left: 0; bottom: 0; height: 4px; width: 100%; background: var(--warning); transform-origin: left; transition: transform .25s linear; }
.§bidrow { display: flex; gap: var(--space-2); }
.§bidrow .input { flex: 1; min-width: 0; }
.§mini-deed { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); cursor: pointer; }
.§mini-deed i { width: 10px; align-self: stretch; border-radius: 4px; background: var(--band); }
.§mini-deed b { flex: 1; }
.§offer { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.§offer > div { padding: var(--space-2) var(--space-3); border-radius: var(--radius); background: var(--surface-2); font-size: .9rem; }
.§offer .label { font-size: .72rem; }

/* ---------- Spieler ---------- */
.§players { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 138px), 1fr)); gap: var(--space-2); }
.§pl {
  position: relative; padding: var(--space-3); border-radius: var(--radius-lg);
  background: var(--glass); border: 1px solid var(--glass-border); box-shadow: var(--shadow);
  display: flex; flex-direction: column; gap: var(--space-2); min-width: 0;
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
  transition: transform .3s, box-shadow .3s;
}
.§pl.turn { box-shadow: var(--shadow), 0 0 0 3px var(--seat); transform: translateY(-2px); }
.§pl.out { opacity: .5; filter: grayscale(.8); }
.§pl-head { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.§pl-tok { flex: none; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-size: 1.15rem; background: var(--surface); box-shadow: 0 0 0 2.5px var(--seat); }
.§pl-name { flex: 1; min-width: 0; font-weight: 800; font-size: .92rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
.§pl-name small { display: block; font-weight: 600; font-size: .72rem; color: var(--muted); }
.§pl-cash { font-weight: 900; font-size: 1.15rem; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.§pl-cash.up { animation: §flashUp .8s ease; }
.§pl-cash.down { animation: §flashDown .8s ease; }
.§float {
  position: absolute; right: var(--space-3); top: 40%; font-weight: 900; font-size: 1rem; pointer-events: none;
  animation: §float 1.4s ease-out forwards;
}
.§float.up { color: var(--success); } .§float.down { color: var(--danger); }
.§deeds { display: flex; flex-wrap: wrap; gap: 6px; min-height: 30px; }
.§deed-chip {
  position: relative; width: 22px; height: 30px; border-radius: 4px; border: 0; padding: 0; cursor: pointer;
  background: var(--band); box-shadow: inset 0 -7px 0 color-mix(in srgb, var(--surface) 75%, transparent);
}
.§deed-chip::before { content: ""; position: absolute; inset: -9px -3px; } /* größere Tipp-Fläche */
.§deed-chip.mortgaged { opacity: .4; }
.§deed-chip[data-h]::after { content: attr(data-h); position: absolute; inset: 0; font-size: 11px; font-weight: 900; color: var(--text); display: grid; place-items: end center; }
.§deed-gap { width: 4px; }
.§pl-tags { display: flex; gap: 4px; flex-wrap: wrap; font-size: .75rem; }
.§pl-tags .badge { font-size: .7rem; }
.§pl-act { font-size: .85rem; min-height: var(--tap); }

/* ---------- Besitzrechtskarte ---------- */
.§deedcard { border-radius: var(--radius-lg); overflow: hidden; background: var(--surface); border: 2px solid var(--border); box-shadow: var(--shadow); }
.§deed-head { padding: var(--space-4); text-align: center; color: var(--text); border-top: 14px solid var(--band); background: linear-gradient(180deg, color-mix(in srgb, var(--band) 38%, var(--surface)), color-mix(in srgb, var(--band) 14%, var(--surface))); }
.§deed-head .label { font-size: .7rem; }
.§deed-title { font-size: 1.35rem; font-weight: 900; line-height: 1.15; }
.§deed-icon { font-size: 2.2rem; line-height: 1.1; }
.§deed-body { padding: var(--space-3) var(--space-4); display: flex; flex-direction: column; gap: 2px; }
.§row { display: flex; justify-content: space-between; gap: var(--space-3); padding: 3px 0; font-size: .95rem; }
.§row.hl { font-weight: 800; color: var(--accent); }
.§row.sep { border-top: 1px dashed var(--border); margin-top: var(--space-1); padding-top: var(--space-2); }
.§row span:last-child { font-variant-numeric: tabular-nums; font-weight: 700; }
.§deed-owner { display: flex; align-items: center; gap: var(--space-2); justify-content: center; padding: var(--space-2); background: var(--surface-2); font-weight: 700; font-size: .9rem; }
.§deed-actions { padding: var(--space-3); display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }

/* ---------- Verwalten / Handel ---------- */
.§sheet { display: flex; flex-direction: column; gap: var(--space-3); max-height: min(80dvh, 720px); overflow: auto; }
.§manage-row { display: grid; grid-template-columns: 8px 1fr auto; gap: var(--space-2); align-items: center; padding: var(--space-2); border-radius: var(--radius); background: var(--surface-2); }
.§manage-row i { align-self: stretch; border-radius: 4px; background: var(--band); }
.§manage-row .small { display: block; }
.§manage-btns { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
.§manage-btns .btn { min-height: var(--tap); padding: 0 8px; font-size: .82rem; white-space: nowrap; }
.§pick { display: flex; flex-wrap: wrap; gap: 6px; }
.§pick button {
  min-height: var(--tap); padding: 4px 12px 4px 8px; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface); color: var(--text); font: inherit; font-size: .85rem; font-weight: 600; cursor: pointer;
  display: inline-flex; align-items: center; gap: 6px;
}
.§pick button i { width: 10px; height: 18px; border-radius: 3px; background: var(--band); }
.§pick button.on { background: color-mix(in srgb, var(--accent) 18%, var(--surface)); border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.§pick button:disabled { opacity: .4; }
.§cols { display: grid; gap: var(--space-3); }
@media (min-width: 560px) { .§cols { grid-template-columns: 1fr 1fr; } }
.§col { padding: var(--space-3); border-radius: var(--radius); background: var(--surface-2); display: flex; flex-direction: column; gap: var(--space-2); }
.§partner .§pick button { padding-left: 4px; }
.§partner .§pick button span { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); box-shadow: 0 0 0 2px var(--seat); }

/* ---------- Tisch decken ---------- */
.§seat { display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-2); align-items: center; padding: var(--space-2); border-radius: var(--radius); background: var(--surface-2); }
.§seat-tok { width: 48px; height: 48px; border-radius: 50%; border: 0; font-size: 1.6rem; background: var(--surface); box-shadow: 0 0 0 3px var(--seat); cursor: pointer; }
.§seat-tok:disabled { cursor: default; }
.§seat .input { min-height: var(--tap); padding: 4px 10px; }
.§tokpick { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px; }
.§tokpick button { width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--border); background: var(--surface); font-size: 1.5rem; cursor: pointer; }
.§tokpick button.on { box-shadow: 0 0 0 3px var(--accent); }
.§tokpick button:disabled { opacity: .3; }
.§opt { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: 48px; }
.§opt select { min-height: var(--tap); font-size: 16px; border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface); color: var(--text); padding: 0 8px; }
.§switch { position: relative; width: 52px; height: 30px; flex: none; border-radius: 99px; border: 0; background: var(--border); cursor: pointer; transition: background .2s; }
.§switch::after { content: ""; position: absolute; left: 3px; top: 3px; width: 24px; height: 24px; border-radius: 50%; background: var(--surface); box-shadow: var(--shadow); transition: transform .2s; }
.§switch.on { background: var(--success); }
.§switch.on::after { transform: translateX(22px); }
.§switch:disabled { opacity: .6; cursor: default; }

/* ---------- Chronik ---------- */
.§log { max-height: 240px; overflow: auto; display: flex; flex-direction: column; gap: 4px; font-size: .86rem; }
.§log p { padding: 4px 8px; border-radius: 8px; background: var(--surface-2); }
.§log p:last-child { background: color-mix(in srgb, var(--accent) 14%, var(--surface-2)); font-weight: 600; }
details.§chron summary { cursor: pointer; font-weight: 800; min-height: 32px; display: flex; align-items: center; }

/* ---------- Animationen ---------- */
@keyframes §hop { 0% { transform: translateY(0) scale(1); } 45% { transform: translateY(-45%) scale(1.08, .95); } 100% { transform: translateY(0) scale(1); } }
@keyframes §hop3d { 0% { transform: rotateX(-34deg) translateY(-30%); } 45% { transform: rotateX(-34deg) translateY(-80%); } 100% { transform: rotateX(-34deg) translateY(-30%); } }
@keyframes §pop { 0% { transform: scale(0) translateY(-60%); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
@keyframes §pop3d { 0% { transform: rotateX(-34deg) scale(0) translateY(-60%); opacity: 0; } 100% { transform: rotateX(-34deg) scale(1); opacity: 1; } }
@keyframes §landed { 0% { box-shadow: inset 0 0 0 0.12cqw var(--§line), 0 0 0 0 var(--accent); } 30% { box-shadow: inset 0 0 0 0.12cqw var(--§line), 0 0 0 1cqw color-mix(in srgb, var(--accent) 40%, transparent); } 100% { box-shadow: inset 0 0 0 0.12cqw var(--§line), 0 0 0 0 transparent; } }
@keyframes §bob { 0%, 100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-8%) rotate(3deg); } }
@keyframes §blink { 0% { opacity: 1; } 100% { opacity: .15; } }
@keyframes §swim { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(6px); } }
@keyframes §drift { from { transform: translateX(-30px); } to { transform: translateX(130px); } }
@keyframes §shake { 0%, 100% { translate: 0 0; } 25% { translate: -4% -6%; } 60% { translate: 3% 4%; } }
@keyframes §cardIn { 0% { opacity: 0; transform: scale(.3) rotate(-12deg); } 100% { opacity: 1; transform: none; } }
@keyframes §cardOut { to { opacity: 0; transform: scale(.7) translateY(20%); } }
@keyframes §pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.025); } }
@keyframes §float { 0% { opacity: 0; transform: translateY(6px); } 15% { opacity: 1; } 100% { opacity: 0; transform: translateY(-34px); } }
@keyframes §flashUp { 0%, 100% { transform: none; } 30% { transform: scale(1.12); } }
@keyframes §flashDown { 0%, 100% { transform: none; } 20% { transform: translateX(-3px); } 40% { transform: translateX(3px); } 60% { transform: translateX(-2px); } }

@media (prefers-reduced-motion: reduce) {
  .§root *, .§root *::before, .§root *::after { animation: none !important; transition-duration: 0s !important; }
  .§sc-cloud, .§sc-duck { animation: none; }
}
`;

export function injectStadtbaronStyle(): void {
  injectStyle("stadtbaron", CSS.replaceAll("§", "stadtbaron-"));
}
