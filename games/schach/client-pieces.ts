/**
 * Schach – Figuren als SVG (eigene Zeichnungen, viewBox 0 0 100 100).
 *
 * Jede Figur besteht aus Flächen (`.schach-pb`, mit Farbverlauf gefüllt) und Detail-Linien
 * (`.schach-pd`). Die Farben kommen aus CSS-Variablen des gewählten Themas (siehe client.ts),
 * die Verläufe aus `gradientDefs()`, das einmal in den Spiel-Container gehängt wird –
 * so erben die Verläufe die Theme-Variablen.
 */
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK } from "./engine";

const B = 'class="schach-pb"';
const D = 'class="schach-pd"';
const E = 'class="schach-pe"';

/** Sockel: Fuß + Platte (y = Oberkante der Platte) */
function base(w: number, y: number): string {
  const x = 50 - w / 2;
  return (
    `<rect ${B} x="${x + 6}" y="${y}" width="${w - 12}" height="7" rx="3"/>` +
    `<rect ${B} x="${x}" y="${y + 6}" width="${w}" height="9" rx="4.5"/>`
  );
}

const SHAPES: Record<number, string> = {
  [PAWN]:
    `<path ${B} d="M37 76 C39 66 42 59 44 54 L56 54 C58 59 61 66 63 76 Z"/>` +
    `<circle ${B} cx="50" cy="38" r="13"/>` +
    `<ellipse ${B} cx="50" cy="54" rx="12" ry="3.6"/>` +
    base(48, 74),

  [ROOK]:
    `<path ${B} d="M33 72 L35.5 41 L64.5 41 L67 72 Z"/>` +
    `<path ${B} d="M27 35 V18 H36.5 V25 H45 V18 H55 V25 H63.5 V18 H73 V35 Z"/>` +
    `<rect ${B} x="29" y="34" width="42" height="8" rx="2.5"/>` +
    `<path ${D} d="M35 52 H65 M34.2 62 H65.8"/>` +
    base(54, 72),

  [BISHOP]:
    `<path ${B} d="M37 75 C37 67 40 62 42.5 58 L57.5 58 C60 62 63 67 63 75 Z"/>` +
    `<path ${B} d="M50 17 C40 27 33.5 37 35.5 46.5 C37 53 43 56 50 56 C57 56 63 53 64.5 46.5 C66.5 37 60 27 50 17 Z"/>` +
    `<circle ${B} cx="50" cy="13.5" r="5"/>` +
    `<ellipse ${B} cx="50" cy="57" rx="13.5" ry="3.8"/>` +
    `<path ${D} d="M56.5 30 L47 42.5 M45 47 H55"/>` +
    base(52, 74),

  [KNIGHT]:
    `<path ${B} d="M31 75 C32 66 39 60 45 55.5 C40 57.5 34 59.5 29.5 57.5 C24.5 55.5 21.5 51.5 22.5 47.5 L27 41 C30 33 36 26.5 43.5 21.5 L46 11.5 L52.5 18.5 C64.5 19.5 74.5 30 76.5 46 C78 58 74.5 68 72.5 75 Z"/>` +
    `<path ${D} d="M57.5 22.5 C65.5 28.5 70 38 70 49 M64 26 C59 32 58 39 59.5 46 M23.5 50 L30 50.5"/>` +
    `<circle ${E} cx="43.5" cy="32" r="2.7"/>` +
    `<circle ${E} cx="27.5" cy="46.5" r="1.4"/>` +
    base(54, 74),

  [QUEEN]:
    `<path ${B} d="M33 75 C35 64 38.5 56 40.5 47 L59.5 47 C61.5 56 65 64 67 75 Z"/>` +
    `<path ${B} d="M30 45 L21 21 L33.5 32 L36.5 14.5 L45.5 30 L50 11 L54.5 30 L63.5 14.5 L66.5 32 L79 21 L70 45 Z"/>` +
    `<ellipse ${B} cx="50" cy="46" rx="20.5" ry="4.2"/>` +
    `<circle ${B} cx="21" cy="19.5" r="3.6"/><circle ${B} cx="36.5" cy="12.5" r="3.6"/>` +
    `<circle ${B} cx="50" cy="9" r="3.8"/><circle ${B} cx="63.5" cy="12.5" r="3.6"/><circle ${B} cx="79" cy="19.5" r="3.6"/>` +
    `<path ${D} d="M38 60 H62"/>` +
    base(58, 74),

  [KING]:
    `<path ${B} d="M33.5 75 C35.5 64 39 56 41 48.5 L59 48.5 C61 56 64.5 64 66.5 75 Z"/>` +
    `<path ${B} d="M30.5 46.5 C25.5 37 29.5 27.5 38.5 27.5 C43.5 27.5 47.5 31.5 50 36 C52.5 31.5 56.5 27.5 61.5 27.5 C70.5 27.5 74.5 37 69.5 46.5 Z"/>` +
    `<path ${B} d="M46.8 5.5 H53.2 V12 H59.5 V18.4 H53.2 V30 H46.8 V18.4 H40.5 V12 H46.8 Z"/>` +
    `<ellipse ${B} cx="50" cy="47.5" rx="20.5" ry="4.2"/>` +
    `<path ${D} d="M50 37 V46 M38 60 H62"/>` +
    base(58, 74),
};

/** SVG-Markup einer Figur (`type` = PAWN…KING, `white` = Farbe) */
export function pieceSvg(type: number, white: boolean): string {
  return `<svg class="schach-svg ${white ? "schach-w" : "schach-b"}" viewBox="0 0 100 100" aria-hidden="true">${SHAPES[type] ?? ""}</svg>`;
}

/** Verläufe für Weiß/Schwarz – einmal pro Spiel-Container einhängen. */
export function gradientDefs(): string {
  return (
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>` +
    `<linearGradient id="schach-gw" x1="0.15" y1="0" x2="0.85" y2="1">` +
    `<stop offset="0" style="stop-color:var(--schach-w1)"/><stop offset="1" style="stop-color:var(--schach-w2)"/></linearGradient>` +
    `<linearGradient id="schach-gb" x1="0.15" y1="0" x2="0.85" y2="1">` +
    `<stop offset="0" style="stop-color:var(--schach-b1)"/><stop offset="1" style="stop-color:var(--schach-b2)"/></linearGradient>` +
    `</defs></svg>`
  );
}

/** Figurennamen (für Barrierefreiheit und Umwandlungs-Auswahl) */
export const PIECE_NAMES = ["", "Bauer", "Springer", "Läufer", "Turm", "Dame", "König"];
