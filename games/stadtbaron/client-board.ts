/**
 * Stadtbaron – Spielbrett im Browser: 11×11-Grid mit 40 Feldern, Park-Szene in der Mitte
 * (Teich, Sulbergturm, ZOB-Turm, Kartenstapel), 2.5D-Häuser/Hotels, hüpfende Figuren,
 * 3D-Würfel und Kartenanzeige. Kennt keine Regeln – zeigt nur an, was es bekommt.
 */
import { h } from "../../client/dom";
import { DECK_NAMES, FIELDS, GROUPS, SEAT_COLORS, TOKENS, type DeckId } from "./board";
import type { Prop, Seat } from "./rules";
import { CORNER, TOTAL, k } from "./client-style";

const SVG_NS = "http://www.w3.org/2000/svg";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Weiche Trennstellen für lange Namen auf den schmalen Feldern */
const SOFT: Record<string, string> = {
  Atomkraftwerk: "Atom\u00adkraft\u00adwerk",
  Gaskraftwerk: "Gas\u00adkraft\u00adwerk",
  Gewölbekeller: "Gewölbe\u00adkeller",
  Einkommensteuer: "Einkommen\u00adsteuer",
  Zusatzsteuer: "Zusatz\u00adsteuer",
  Gemeinschaft: "Gemein\u00adschaft",
  Obertorteich: "Obertor\u00adteich",
  Marktstrasse: "Markt\u00adstrasse",
  Sulbergturm: "Sulberg\u00adturm",
};
const cellName = (name: string) => name.split(" ").map((w) => SOFT[w] ?? w).join(" ");

export const tokenIcon = (id: string) => TOKENS.find((t) => t.id === id)?.icon ?? "❔";
export const seatColor = (seat: number) => SEAT_COLORS[seat % SEAT_COLORS.length]!;
export const bandColor = (i: number) => {
  const f = FIELDS[i]!;
  if (f.group) return GROUPS[f.group].color;
  if (f.kind === "club") return "color-mix(in srgb, var(--muted) 70%, var(--text))";
  if (f.kind === "power") return "var(--warning)";
  return "var(--surface-2)";
};

// ------------------------------------------------------------------ Geometrie

/** Zeile/Spalte (0-basiert) eines Feldes im 11×11-Raster */
export function gridPos(i: number): { row: number; col: number; side: "b" | "l" | "t" | "r" | "c" } {
  if (i <= 10) return { row: 10, col: 10 - i, side: i === 0 || i === 10 ? "c" : "b" };
  if (i <= 20) return { row: 10 - (i - 10), col: 0, side: i === 20 ? "c" : "l" };
  if (i <= 30) return { row: 0, col: i - 20, side: i === 30 ? "c" : "t" };
  return { row: i - 30, col: 10, side: "r" };
}

const PAD = 0.6; // cqw (wie .board padding)
const GAP = 0.25; // cqw (wie .board gap)
const UNIT = (100 - 2 * PAD - 10 * GAP) / TOTAL;
const trackW = (j: number) => (j === 0 || j === 10 ? CORNER : 1) * UNIT;
function trackStart(j: number): number {
  let x = PAD;
  for (let m = 0; m < j; m++) x += trackW(m) + GAP;
  return x;
}
/** Mittelpunkt + Größe eines Feldes in cqw */
function cellBox(i: number) {
  const { row, col } = gridPos(i);
  return { x: trackStart(col), y: trackStart(row), w: trackW(col), h: trackW(row) };
}

const SPREAD: [number, number][] = [
  [-1.7, -1.5],
  [1.7, 1.5],
  [1.7, -1.5],
  [-1.7, 1.5],
  [0, 0],
  [0, -2.8],
];

/** Wo steht Figur Nr. `slot` von `count` auf Feld `i`? (cqw) */
function tokenXY(i: number, slot: number, count: number, jailed: boolean): [number, number] {
  const b = cellBox(i);
  let cx = b.x + b.w / 2;
  let cy = b.y + b.h / 2;
  if (i === 10) {
    // Zelle oben rechts in der Ecke, Besucher am Rand unten/links
    if (jailed) {
      cx = b.x + b.w * 0.62;
      cy = b.y + b.h * 0.38;
    } else {
      cx = b.x + b.w * 0.2;
      cy = b.y + b.h * 0.78;
      return [cx + (slot % 3) * 2.2, cy - Math.floor(slot / 3) * 2.2 - (slot % 3) * 0.6];
    }
  }
  if (count <= 1) return [cx, cy];
  const [dx, dy] = SPREAD[slot % SPREAD.length]!;
  return [cx + dx, cy + dy];
}

// ------------------------------------------------------------------ SVG-Bausteine

function svg(viewBox: string, cls: string, inner: string): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, "svg");
  el.setAttribute("viewBox", viewBox);
  el.setAttribute("class", cls);
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = inner;
  return el;
}

const P = (cls: string, pts: string) => `<polygon class="stadtbaron-${cls}" points="${pts}"/>`;

/** Kleines Haus in Iso-Optik (Satteldach, Tür, Fenster) */
function houseSvg(): SVGSVGElement {
  return svg(
    "0 0 24 27",
    `${k("bld")} house`,
    P("h-side", "12,15 22,11 22,21 12,26") +
      P("h-wall", "2,11 12,15 12,26 2,22") +
      P("h-wall", "2,11 12,15 7,5.5") +
      P("h-roof", "7,5.5 17,1.5 22,11 12,15") +
      P("h-roof2", "7,5.5 12,15 10.8,15.6 5.9,6.3") +
      P("h-door", "5.5,18 8.5,19.2 8.5,24.6 5.5,23.4") +
      P("t-win", "15,16.5 18.5,15.1 18.5,18 15,19.4"),
  );
}

/** Hotel-Turm mit Fensterreihen und Fahne */
function hotelSvg(): SVGSVGElement {
  let wins = "";
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 2; c++) {
      const x = 5 + c * 5;
      const y = 19 + r * 4.6 + (x - 3) * 0.42;
      wins += P("t-win", `${x},${y} ${x + 3},${y + 1.25} ${x + 3},${y + 3.2} ${x},${y + 1.95}`);
      const sx = 18 + c * 5;
      const sy = 19 + r * 4.6 + (27 - sx) * 0.42 - 1;
      wins += P("t-win", `${sx},${sy} ${sx + 3},${sy - 1.25} ${sx + 3},${sy + 0.7} ${sx},${sy + 1.95}`);
    }
  }
  return svg(
    "0 0 30 46",
    `${k("bld")} hotel`,
    P("t-side", "15,17 27,12 27,40 15,45") +
      P("t-wall", "3,12 15,17 15,45 3,40") +
      P("t-roof", "3,12 15,7 27,12 15,17") +
      wins +
      `<line x1="15" y1="11" x2="15" y2="1" stroke="currentColor" stroke-width=".8" class="stadtbaron-h-door"/>` +
      P("h-roof", "15,1 21,3 15,5"),
  );
}

function sceneSvg(): SVGSVGElement {
  const tree = (x: number, y: number, s = 1) =>
    `<rect class="stadtbaron-sc-trunk" x="${x - 0.6 * s}" y="${y}" width="${1.2 * s}" height="${3 * s}" rx=".4"/>` +
    `<circle class="stadtbaron-sc-tree" cx="${x}" cy="${y - 1 * s}" r="${3.6 * s}"/>` +
    `<circle class="stadtbaron-sc-tree2" cx="${x - 1 * s}" cy="${y - 2 * s}" r="${2 * s}"/>`;
  const flowers = [
    [8, 50, 1],
    [11, 52, 2],
    [36, 18, 3],
    [40, 40, 1],
    [63, 37, 2],
    [66, 62, 3],
    [92, 60, 1],
    [88, 66, 2],
    [33, 60, 3],
    [72, 84, 1],
  ]
    .map(([x, y, c]) => `<circle class="stadtbaron-sc-flower${c}" cx="${x}" cy="${y}" r=".9"/>`)
    .join("");
  let zobWins = "";
  for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) zobWins += `<rect class="stadtbaron-sc-win" x="${45.4 + c * 2.6}" y="${71 + r * 3.4}" width="1.4" height="2"/>`;
  return svg(
    "0 0 100 100",
    k("scene"),
    `<rect class="stadtbaron-sc-grass" width="100" height="100"/>
     <circle class="stadtbaron-sc-grass2" cx="22" cy="78" r="30"/>
     <circle class="stadtbaron-sc-grass2" cx="84" cy="24" r="24"/>
     <path class="stadtbaron-sc-path" stroke-width="5" d="M-5 58 C 25 50, 45 66, 105 46"/>
     <path class="stadtbaron-sc-path" stroke-width="4" d="M62 -5 C 52 25, 68 55, 50 105"/>
     <g><ellipse class="stadtbaron-sc-cloud" cx="10" cy="7" rx="7" ry="2.6"/></g>
     <ellipse class="stadtbaron-sc-water" cx="22" cy="31" rx="15" ry="9"/>
     <path class="stadtbaron-sc-water2" d="M12 29 q3 -1.5 6 0 M24 35 q3 -1.5 6 0 M18 25 q2 -1 4 0"/>
     <text class="stadtbaron-sc-duck" x="25" y="32" font-size="5">🦆</text>
     <rect class="stadtbaron-sc-bench" x="30" y="41" width="7" height="1.2" rx=".4"/>
     <rect class="stadtbaron-sc-bench" x="31" y="42" width=".8" height="2"/><rect class="stadtbaron-sc-bench" x="35.2" y="42" width=".8" height="2"/>
     ${tree(6, 16)}${tree(38, 10, 0.9)}${tree(9, 44, 1.1)}${tree(70, 52, 0.9)}${tree(93, 50, 1)}${tree(30, 72, 1)}${tree(78, 76, 1.1)}${tree(68, 92, 0.8)}
     ${flowers}
     <ellipse cx="84" cy="45" rx="7" ry="2" class="stadtbaron-sc-grass2"/>
     <polygon class="stadtbaron-sc-tower2" points="80,45 82.5,12 85.5,12 88,45"/>
     <polygon class="stadtbaron-sc-tower" points="80,45 82.5,12 84,12 84,45"/>
     <ellipse class="stadtbaron-sc-pod" cx="84" cy="17" rx="6" ry="2.6"/>
     <rect class="stadtbaron-sc-glass" x="78.5" y="15.6" width="11" height="1.4" rx=".7"/>
     <ellipse class="stadtbaron-sc-pod" cx="84" cy="13.2" rx="3.4" ry="1.4"/>
     <line x1="84" y1="12" x2="84" y2="3" stroke-width=".6" class="stadtbaron-sc-trunk" stroke="currentColor"/>
     <circle class="stadtbaron-sc-red stadtbaron-sc-blink" cx="84" cy="3" r="1"/>
     <text class="stadtbaron-sc-label" x="84" y="50" text-anchor="middle">Sulbergturm</text>
     <polygon class="stadtbaron-sc-block2" points="53.5,69 57,66.5 57,91 53.5,93.5"/>
     <polygon class="stadtbaron-sc-block2" points="44,69 47.5,66.5 57,66.5 53.5,69"/>
     <rect class="stadtbaron-sc-block" x="44" y="69" width="9.5" height="24.5"/>
     ${zobWins}
     <text class="stadtbaron-sc-label" x="50" y="97.5" text-anchor="middle">ZOB-Turm</text>
     <text x="57" y="95" font-size="5">🚌</text>
     <text x="33" y="94" font-size="4">🌭</text>`,
  );
}

function dieEl(): HTMLElement {
  const pips: Record<number, number[]> = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const faces = [1, 2, 3, 4, 5, 6].map((n) =>
    h(
      "div",
      { class: `${k("face")} f${n}` },
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (pips[n]!.includes(c) ? h("i", { style: `grid-area:${Math.ceil(c / 3)}/${((c - 1) % 3) + 1}` }) : null)),
    ),
  );
  return h("div", { class: k("die") }, faces);
}

const FACE_ROT: Record<number, [number, number]> = { 1: [0, 0], 6: [0, 180], 2: [0, -90], 5: [0, 90], 3: [-90, 0], 4: [90, 0] };

// ------------------------------------------------------------------ Brett

export interface TokenState {
  seat: number;
  token: string;
  pos: number;
  jailed: boolean;
  out: boolean;
}

export class Board {
  readonly stage: HTMLElement;
  private board: HTMLElement;
  private cells: HTMLElement[] = [];
  private bldBoxes: HTMLElement[] = [];
  private center: HTMLElement;
  private tokenLayer: HTMLElement;
  private tokenEls = new Map<number, HTMLElement>();
  private shown = new Map<number, TokenState>();
  private dice: HTMLElement;
  private dies: HTMLElement[];
  private spin = [
    [0, 0],
    [0, 0],
  ];
  private pot: HTMLElement;
  private decks: Record<DeckId, HTMLElement>;
  private lastHouses: number[] = [];
  private overlay: HTMLElement | null = null;
  private activeSeat = -1;

  constructor(onField: (i: number) => void) {
    this.tokenLayer = h("div", { class: k("tokens") });
    this.dies = [dieEl(), dieEl()];
    this.dice = h("div", { class: k("dice") }, this.dies);
    this.pot = h("div", { class: k("pot"), hidden: true });
    this.decks = {
      ereignis: h("div", { class: k("deck", "deck-e") }, h("b", null, "❓"), "Ereignis"),
      gemeinschaft: h("div", { class: k("deck", "deck-g") }, h("b", null, "📦"), "Gemeinschaft"),
    };
    this.center = h(
      "div",
      { class: k("center") },
      sceneSvg(),
      h("div", { class: k("logo") }, "🎩 STADTBARON"),
      this.decks.ereignis,
      this.decks.gemeinschaft,
      this.pot,
      this.dice,
    );
    this.board = h("div", { class: k("board"), role: "grid", "aria-label": "Spielbrett" }, this.center, this.tokenLayer);
    for (const f of FIELDS) {
      const cell = this.buildCell(f.i, onField);
      this.cells.push(cell);
      this.board.append(cell);
    }
    this.stage = h("div", { class: k("stage") }, this.board);
    this.setDice([3, 5], false);
  }

  private buildCell(i: number, onField: (i: number) => void): HTMLElement {
    const f = FIELDS[i]!;
    const { row, col, side } = gridPos(i);
    const cls = [k("cell"), f.kind];
    if (side === "c") {
      cls.push(k("corner"), k(`corner-${{ 0: "go", 10: "jail", 20: "park", 30: "cop" }[i as 0 | 10 | 20 | 30]}`));
    } else cls.push(k(`side-${side}`));
    const blds = h("div", { class: k("blds") });
    this.bldBoxes[i] = blds;
    const body = h(
      "div",
      { class: k("body") },
      h("span", { class: k("icon") }, f.icon),
      h("span", { class: k("name") }, i === 0 ? "LOS" : cellName(f.name)),
      f.price ? h("span", { class: k("price") }, `${f.price} €`) : f.tax ? h("span", { class: k("price") }, `${f.tax} €`) : null,
    );
    const children: (HTMLElement | null)[] = [];
    if (f.price !== undefined) children.push(h("div", { class: k("band"), style: `--band:${bandColor(i)}` }, blds));
    children.push(body);
    if (i === 10) {
      children.push(h("div", { class: k("jail-box") }, h("b", null, "🚔"), h("span", null, "ZELLE")), h("span", { class: k("visit") }, "Nur zu Besuch"));
    }
    return h(
      "div",
      {
        class: cls.join(" "),
        style: `grid-area:${row + 1}/${col + 1}`,
        role: "button",
        tabindex: "0",
        "aria-label": f.full,
        onclick: () => onField(i),
        onkeydown: (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && onField(i),
      },
      children,
    );
  }

  set3d(on: boolean): void {
    this.stage.classList.toggle("is-3d", on);
  }

  /** Besitz, Gebäude, Hypotheken, Topf */
  renderProps(props: (Prop | null)[], pot: number, jackpot: boolean, animate: boolean): void {
    props.forEach((p, i) => {
      if (!p) return;
      const cell = this.cells[i]!;
      const owned = p.owner >= 0;
      cell.classList.toggle("owned", owned);
      cell.classList.toggle("mortgaged", p.mortgaged);
      if (owned) cell.style.setProperty("--owner", seatColor(p.owner));
      else cell.style.removeProperty("--owner");
      const before = this.lastHouses[i] ?? 0;
      if (before !== p.houses) {
        const box = this.bldBoxes[i]!;
        box.replaceChildren();
        if (p.houses === 5) box.append(hotelSvg());
        else for (let n = 0; n < p.houses; n++) box.append(houseSvg());
        if (animate && p.houses > before && box.lastElementChild) box.lastElementChild.classList.add("pop");
        if (animate && p.houses === 5) box.firstElementChild?.classList.add("pop");
        this.lastHouses[i] = p.houses;
      }
    });
    this.pot.hidden = !jackpot;
    this.pot.textContent = `🛶 Topf: ${pot.toLocaleString("de-DE")} €`;
  }

  /** Figuren ohne Animation an ihre Plätze setzen (Erst-Anzeige, Reconnect, Aufholen) */
  syncTokens(list: TokenState[], active: number): void {
    const ids = new Set(list.map((t) => t.seat));
    for (const [seat, el] of this.tokenEls) if (!ids.has(seat)) (el.remove(), this.tokenEls.delete(seat));
    for (const t of list) {
      let el = this.tokenEls.get(t.seat);
      if (!el) {
        el = h("div", { class: k("token") }, h("div", { class: k("token-in") }));
        this.tokenEls.set(t.seat, el);
        this.tokenLayer.append(el);
      }
      el.style.setProperty("--seat", seatColor(t.seat));
      (el.firstElementChild as HTMLElement).textContent = tokenIcon(t.token);
      el.hidden = t.out;
      el.classList.toggle("jailed", t.jailed);
      this.shown.set(t.seat, { ...t });
    }
    this.activeSeat = active;
    this.layout();
  }

  setActive(seat: number): void {
    this.activeSeat = seat;
    for (const [s, el] of this.tokenEls) el.classList.toggle("active", s === seat);
  }

  /** Positionen aller sichtbaren Figuren neu berechnen (mehrere Figuren pro Feld fächern auf) */
  private layout(): void {
    const groups = new Map<string, number[]>();
    for (const t of this.shown.values()) {
      if (t.out) continue;
      const key = `${t.pos}:${t.pos === 10 && t.jailed ? "j" : ""}`;
      const g = groups.get(key) ?? [];
      g.push(t.seat);
      groups.set(key, g);
    }
    for (const [key, seats] of groups) {
      const pos = Number(key.split(":")[0]);
      seats.forEach((seat, slot) => {
        const el = this.tokenEls.get(seat);
        if (!el) return;
        const [x, y] = tokenXY(pos, slot, seats.length, key.endsWith("j"));
        el.style.setProperty("--x", x.toFixed(2));
        el.style.setProperty("--y", y.toFixed(2));
      });
    }
    for (const [s, el] of this.tokenEls) el.classList.toggle("active", s === this.activeSeat);
  }

  /** Figur Feld für Feld hüpfen lassen (dir ±1) oder direkt fliegen (dir 0) */
  async moveToken(seat: number, from: number, to: number, dir: 1 | -1 | 0, onStep?: (n: number) => void): Promise<void> {
    const t = this.shown.get(seat);
    const el = this.tokenEls.get(seat);
    if (!t || !el) return;
    if (t.pos !== from) {
      t.pos = from;
      this.layout();
    }
    if (dir === 0 || reduced()) {
      el.classList.add("fly");
      t.pos = to;
      t.jailed = to === 10 && dir === 0;
      el.classList.toggle("jailed", t.jailed);
      this.layout();
      await wait(reduced() ? 50 : 720);
      el.classList.remove("fly");
      return;
    }
    t.jailed = false;
    el.classList.remove("jailed");
    let n = 0;
    while (t.pos !== to && n < 40) {
      t.pos = (t.pos + dir + 40) % 40;
      n++;
      this.layout();
      el.classList.remove("hop");
      void el.offsetWidth; // Animation neu starten
      el.classList.add("hop");
      onStep?.(n);
      await wait(n > 12 ? 130 : 210);
    }
    el.classList.remove("hop");
    this.landed(to);
  }

  landed(i: number): void {
    const c = this.cells[i];
    if (!c) return;
    c.classList.remove("landed");
    void c.offsetWidth;
    c.classList.add("landed");
  }

  focus(i: number | null): void {
    this.cells.forEach((c, n) => c.classList.toggle("focus", n === i));
  }

  setDice(d: [number, number], animate: boolean): void {
    this.dice.classList.toggle("dbl", d[0] === d[1] && animate);
    d.forEach((v, n) => {
      const [fx, fy] = FACE_ROT[v]!;
      const s = this.spin[n]!;
      if (animate && !reduced()) {
        s[0] += 720 + (n ? 360 : 0);
        s[1] += 360 + (n ? 0 : 360);
      }
      const el = this.dies[n]!;
      el.style.transitionDuration = animate ? "" : "0s";
      el.style.transform = `rotateX(${s[0] + fx}deg) rotateY(${s[1] + fy}deg)`;
    });
  }

  async rollDice(d: [number, number]): Promise<void> {
    this.setDice(d, true);
    await wait(reduced() ? 100 : 950);
  }

  /** Gezogene Karte groß in der Mitte zeigen. Schließt nach `ms` oder per Tippen. */
  async showCard(deck: DeckId, text: string, who: string, ms = 3200): Promise<void> {
    this.closeOverlay();
    const deckEl = this.decks[deck];
    deckEl.classList.remove("draw");
    void deckEl.offsetWidth;
    deckEl.classList.add("draw");
    let done!: () => void;
    const finished = new Promise<void>((r) => (done = r));
    const el = h(
      "div",
      {
        class: k("reveal"),
        style: `--deck:${deck === "ereignis" ? "var(--fun-2)" : "var(--fun-5)"}`,
        role: "dialog",
        "aria-live": "polite",
      },
      h("div", { class: k("reveal-head") }, h("span", null, DECK_NAMES[deck]), h("span", null, deck === "ereignis" ? "❓" : "📦")),
      h("p", { class: k("reveal-text") }, text),
      h("p", { class: k("reveal-who") }, `gezogen von ${who} · tippen zum Schließen`),
    );
    const close = () => {
      if (!el.isConnected) return done();
      el.classList.add("out");
      setTimeout(() => {
        el.remove();
        done();
      }, 330);
    };
    el.addEventListener("click", close);
    this.overlay = el;
    this.center.append(el);
    setTimeout(close, ms);
    return finished;
  }

  showWinner(token: string, title: string, sub: string): void {
    this.closeOverlay();
    this.overlay = h(
      "div",
      { class: k("win") },
      h("div", { class: k("win-token") }, tokenIcon(token)),
      h("div", { class: k("win-title") }, title),
      h("div", { class: k("win-sub") }, sub),
    );
    this.center.append(this.overlay);
  }

  closeOverlay(): void {
    this.overlay?.remove();
    this.overlay = null;
  }

  shownPos(seat: number): number | undefined {
    return this.shown.get(seat)?.pos;
  }
}

export function tokenStates(seats: Seat[]): TokenState[] {
  return seats.map((s) => ({ seat: s.id, token: s.token, pos: s.pos, jailed: s.inJail, out: s.out }));
}
