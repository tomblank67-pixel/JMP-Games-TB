/**
 * Schach – das Brett im Browser: Felder, Figuren, Markierungen, Eingabe und Animationen.
 *
 * Eingabe:
 * - Tippen: Figur antippen → legale Zielfelder erscheinen (Punkt = frei, Ring = Schlagen),
 *   dann Zielfeld antippen.
 * - Ziehen: Figur mit dem Finger ziehen. Auf Touch-Geräten schwebt sie ÜBER dem Finger
 *   (sonst verdeckt der Daumen sie); Ziel ist das Feld unter dem Finger (hervorgehoben).
 * Die Regeln kommen aus ./engine.ts – der Server prüft jeden Zug trotzdem noch einmal.
 */
import { h, injectStyle } from "../../client/dom";
import {
  FLAG_EP,
  KNIGHT,
  PAWN,
  SQUARES,
  colorOf,
  fileOf,
  mFrom,
  mPromo,
  mTo,
  rankOf,
  square,
  typeOf,
  QUEEN,
  ROOK,
  BISHOP,
  type Color,
  type Game,
  type MoveRecord,
} from "./engine";
import { PIECE_NAMES, pieceSvg } from "./client-pieces";

const CSS = `
.schach-board { position: relative; width: 100%; aspect-ratio: 1; border-radius: var(--radius); padding: 2.2%; background: var(--schach-frame); box-shadow: var(--shadow), inset 0 0 0 1px var(--schach-frame-edge), inset 0 2px 0 color-mix(in srgb, white 18%, transparent); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.schach-inner { position: relative; width: 100%; height: 100%; border-radius: 4px; overflow: hidden; box-shadow: 0 0 0 1px var(--schach-frame-edge), 0 1px 6px color-mix(in srgb, black 35%, transparent); }
.schach-squares { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(8, 1fr); grid-template-rows: repeat(8, 1fr); }
.schach-sq { position: relative; background: var(--schach-light); }
.schach-sq.schach-dk { background: var(--schach-dark); }
.schach-squares::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: var(--schach-grain); mix-blend-mode: overlay; opacity: .55; }
.schach-sq::before { content: ""; position: absolute; inset: 0; pointer-events: none; }
.schach-sq.schach-last::before { background: var(--schach-last); }
.schach-sq.schach-sel::before { background: var(--schach-sel); }
.schach-sq.schach-hover::before { box-shadow: inset 0 0 0 4px var(--schach-hover); background: color-mix(in srgb, var(--schach-hover) 25%, transparent); }
.schach-sq.schach-dot::after { content: ""; position: absolute; left: 50%; top: 50%; width: 30%; height: 30%; margin: -15% 0 0 -15%; border-radius: 50%; background: var(--schach-dot); pointer-events: none; }
.schach-sq.schach-cap::after { content: ""; position: absolute; inset: 4%; border-radius: 50%; box-shadow: inset 0 0 0 5px var(--schach-dot); pointer-events: none; }
.schach-sq.schach-check::before { background: radial-gradient(circle, color-mix(in srgb, var(--danger) 85%, transparent) 0%, color-mix(in srgb, var(--danger) 45%, transparent) 45%, transparent 72%); animation: schach-pulse 1.3s ease-in-out infinite; }
.schach-sq.schach-mate::before { background: radial-gradient(circle, var(--danger) 0%, color-mix(in srgb, var(--danger) 60%, transparent) 50%, transparent 78%); animation: none; }
.schach-coord { position: absolute; font-size: clamp(8px, 2.3cqw, 12px); font-weight: 700; line-height: 1; pointer-events: none; opacity: .85; }
.schach-coord.schach-rank { left: 4%; top: 4%; }
.schach-coord.schach-file { right: 5%; bottom: 4%; }
.schach-sq .schach-coord { color: var(--schach-dark); }
.schach-sq.schach-dk .schach-coord { color: var(--schach-light); }
.schach-inner { container-type: inline-size; }
.schach-pieces, .schach-fx { position: absolute; inset: 0; pointer-events: none; }
.schach-piece { position: absolute; left: 0; top: 0; width: 12.5%; height: 12.5%; transition: transform .24s cubic-bezier(.3,.7,.3,1); will-change: transform; z-index: 1; }
.schach-piece.schach-instant { transition: none; }
.schach-piece.schach-moving { z-index: 3; }
.schach-piece.schach-drag { transition: none; z-index: 5; }
.schach-piece.schach-drag .schach-svg { filter: var(--schach-piece-shadow-lift); }
.schach-piece.schach-gone { animation: schach-gone .28s ease-in forwards; z-index: 0; }
.schach-piece.schach-hop .schach-svg { animation: schach-hop .26s ease-out; }
.schach-piece.schach-new .schach-svg { animation: schach-pop .35s ease-out; }
.schach-piece.schach-shake .schach-svg { animation: schach-shake .5s ease-in-out 2; }
.schach-svg { display: block; width: 100%; height: 100%; filter: var(--schach-piece-shadow); }
.schach-pb { stroke-width: 2.4; stroke-linejoin: round; }
.schach-w .schach-pb { fill: url(#schach-gw); stroke: var(--schach-wl); }
.schach-b .schach-pb { fill: url(#schach-gb); stroke: var(--schach-bl); }
.schach-pd { fill: none; stroke-width: 2.4; stroke-linecap: round; }
.schach-w .schach-pd { stroke: var(--schach-wl); }
.schach-b .schach-pd { stroke: var(--schach-bd); }
.schach-w .schach-pe { fill: var(--schach-wl); }
.schach-b .schach-pe { fill: var(--schach-bd); }
.schach-burst { position: absolute; width: 12.5%; height: 12.5%; }
.schach-burst i { position: absolute; left: 50%; top: 50%; width: 9%; height: 9%; margin: -4.5%; border-radius: 50%; background: var(--c, var(--fun-3)); animation: schach-spark .55s ease-out forwards; }
.schach-ring { position: absolute; width: 12.5%; height: 12.5%; }
.schach-ring::after { content: ""; position: absolute; inset: 8%; border-radius: 50%; border: 3px solid var(--c, var(--fun-3)); animation: schach-ring .7s ease-out forwards; }
.schach-banner { position: absolute; left: 50%; top: 50%; padding: .45em .9em; border-radius: 999px; background: var(--glass); color: var(--text); box-shadow: var(--shadow); font-weight: 800; font-size: clamp(1rem, 6cqw, 1.6rem); white-space: nowrap; transform: translate(-50%, -50%); animation: schach-banner 1.5s ease-out forwards; z-index: 6; }
.schach-banner.schach-big { font-size: clamp(1.3rem, 9cqw, 2.4rem); background: var(--danger); color: var(--on-accent); animation-duration: 2.4s; }
.schach-promo { position: absolute; inset: 0; z-index: 8; display: grid; place-items: center; background: color-mix(in srgb, black 58%, transparent); pointer-events: auto; animation: schach-fade .15s ease-out; }
.schach-promo-box { display: grid; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-lg); background: var(--glass); box-shadow: var(--shadow); text-align: center; width: min(92%, 340px); }
.schach-promo-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--space-2); }
.schach-promo-row button { aspect-ratio: 1; min-height: var(--tap); padding: 6%; border-radius: var(--radius); border: 2px solid var(--border); background: var(--schach-light); cursor: pointer; touch-action: manipulation; }
.schach-promo-row button:nth-child(2n) { background: var(--schach-dark); }
.schach-promo-row button:focus-visible { outline: 3px solid var(--accent); }
.schach-board.schach-turning .schach-inner { animation: schach-turn .45s ease-out; }
@keyframes schach-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
@keyframes schach-gone { to { opacity: 0; transform: var(--t) scale(.4); } }
@keyframes schach-hop { 0% { transform: translateY(0) scale(1); } 45% { transform: translateY(-14%) scale(1.12); } 100% { transform: none; } }
@keyframes schach-pop { 0% { transform: scale(.4); opacity: .2; } 70% { transform: scale(1.15); } 100% { transform: none; opacity: 1; } }
@keyframes schach-shake { 0%, 100% { transform: none; } 20% { transform: rotate(-9deg); } 40% { transform: rotate(8deg); } 60% { transform: rotate(-6deg); } 80% { transform: rotate(4deg); } }
@keyframes schach-spark { 0% { transform: translate(0, 0) scale(1); opacity: 1; } 100% { transform: translate(var(--dx), var(--dy)) scale(.2); opacity: 0; } }
@keyframes schach-ring { 0% { transform: scale(.4); opacity: 1; } 100% { transform: scale(1.35); opacity: 0; } }
@keyframes schach-banner { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.6); } 15% { opacity: 1; transform: translate(-50%, -50%) scale(1.06); } 25% { transform: translate(-50%, -50%) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -60%) scale(1); } }
@keyframes schach-fade { from { opacity: 0; } }
@keyframes schach-turn { 0% { opacity: .2; transform: scale(.94) rotate(-6deg); } 100% { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .schach-piece { transition: none; }
  .schach-piece .schach-svg, .schach-sq::before, .schach-burst i, .schach-ring::after, .schach-board.schach-turning .schach-inner { animation: none !important; }
  .schach-banner { animation-duration: 2s; animation-name: schach-fade; }
}
`;

export interface BoardHandlers {
  /** Darf der Betrachter gerade Figuren dieser Farbe ziehen? */
  canMove(color: Color): boolean;
  /** Ein vollständiger, legaler Zug (Umwandlung schon gewählt) */
  onMove(move: number, dragged: boolean): void;
  onSelect?(): void;
  onIllegal?(): void;
}

interface DragState {
  pointerId: number;
  from: number;
  el: HTMLElement;
  startX: number;
  startY: number;
  touch: boolean;
  dragging: boolean;
  /** War die Figur vor diesem Antippen schon ausgewählt? (zweites Tippen = abwählen) */
  wasSelected: boolean;
  hover: number;
}

const PROMO_CHOICES = [QUEEN, ROOK, BISHOP, KNIGHT];

export class Board {
  readonly el: HTMLElement;
  private inner: HTMLElement;
  private squaresEl: HTMLElement;
  private piecesEl: HTMLElement;
  private fxEl: HTMLElement;
  private sqEls: HTMLElement[] = [];
  private pieces = new Map<number, HTMLElement>();
  private whiteBottom = true;
  private game: Game | null = null;
  private selected = -1;
  private targets = new Map<number, number[]>();
  private lastMove: { from: number; to: number } | null = null;
  private drag: DragState | null = null;
  private promoOpen: (() => void) | null = null;
  private timers = new Set<number>();
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private handlers: BoardHandlers) {
    injectStyle("schach-board", CSS);
    this.squaresEl = h("div", { class: "schach-squares" });
    this.piecesEl = h("div", { class: "schach-pieces" });
    this.fxEl = h("div", { class: "schach-fx" });
    this.inner = h("div", { class: "schach-inner" }, this.squaresEl, this.piecesEl, this.fxEl);
    this.el = h("div", { class: "schach-board", role: "grid", "aria-label": "Schachbrett" }, this.inner);
    this.buildSquares();
    this.el.addEventListener("pointerdown", this.onDown);
    this.el.addEventListener("pointermove", this.onMoveEvt);
    this.el.addEventListener("pointerup", this.onUp);
    this.el.addEventListener("pointercancel", this.onCancel);
    this.el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  destroy(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.promoOpen?.();
  }

  private later(fn: () => void, ms: number): void {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  // ---------------------------------------------------------------- Geometrie

  /** Anzeige-Spalte/Zeile eines Feldes (0…7, Zeile 0 = oben) */
  private cell(s: number): { col: number; row: number } {
    return this.whiteBottom ? { col: fileOf(s), row: 7 - rankOf(s) } : { col: 7 - fileOf(s), row: rankOf(s) };
  }

  private squareAt(x: number, y: number): number {
    const r = this.inner.getBoundingClientRect();
    const col = Math.floor(((x - r.left) / r.width) * 8);
    const row = Math.floor(((y - r.top) / r.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return -1;
    return this.whiteBottom ? square(col, 7 - row) : square(7 - col, row);
  }

  private place(el: HTMLElement, s: number): void {
    const { col, row } = this.cell(s);
    const t = `translate(${col * 100}%, ${row * 100}%)`;
    el.style.transform = t;
    el.style.setProperty("--t", t);
  }

  private buildSquares(): void {
    this.squaresEl.replaceChildren();
    this.sqEls = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const s = this.whiteBottom ? square(col, 7 - row) : square(7 - col, row);
        const dark = (fileOf(s) + rankOf(s)) % 2 === 0;
        const el = h("div", { class: `schach-sq${dark ? " schach-dk" : ""}` });
        if (col === 0) el.append(h("span", { class: "schach-coord schach-rank" }, String(rankOf(s) + 1)));
        if (row === 7) el.append(h("span", { class: "schach-coord schach-file" }, "abcdefgh"[fileOf(s)]));
        this.sqEls[s] = el;
        this.squaresEl.append(el);
      }
    }
  }

  // ---------------------------------------------------------------- Darstellung

  get orientationWhite(): boolean {
    return this.whiteBottom;
  }

  setOrientation(whiteBottom: boolean, animate = false): void {
    if (whiteBottom === this.whiteBottom) return;
    this.whiteBottom = whiteBottom;
    this.cancelDrag();
    this.buildSquares();
    for (const [s, el] of this.pieces) {
      el.classList.add("schach-instant");
      this.place(el, s);
    }
    void this.piecesEl.offsetWidth; // Reflow, damit „instant“ greift
    for (const el of this.pieces.values()) el.classList.remove("schach-instant");
    this.decorate();
    if (animate && !this.reduced) {
      this.el.classList.remove("schach-turning");
      void this.el.offsetWidth;
      this.el.classList.add("schach-turning");
      this.later(() => this.el.classList.remove("schach-turning"), 500);
    }
  }

  /**
   * Neue Stellung zeigen. `anim` = der zuletzt gespielte Zug, wenn er animiert werden soll
   * (genau ein Zug weiter als vorher angezeigt).
   */
  setGame(game: Game, anim: MoveRecord | null): void {
    const plyChanged = !this.game || this.game.records.length !== game.records.length;
    this.game = game;
    const last = game.records[game.records.length - 1];
    this.lastMove = last ? { from: last.from, to: last.to } : null;
    if (plyChanged) {
      this.closePromo();
      this.cancelDrag();
      this.selected = -1;
      this.targets.clear();
    }
    if (anim && this.pieces.get(anim.from) && !this.reduced) this.animate(anim);
    this.sync();
    this.decorate();
  }

  private makePiece(p: number): HTMLElement {
    const el = h("div", { class: "schach-piece" });
    el.dataset.p = String(p);
    el.innerHTML = pieceSvg(typeOf(p), colorOf(p) === 0);
    return el;
  }

  /** DOM-Figuren mit der Stellung abgleichen (ohne Animation, außer Ein-/Ausblenden). */
  private sync(): void {
    const board = this.game!.pos.board;
    for (const [s, el] of [...this.pieces]) {
      if (board[s] && el.dataset.p === String(board[s])) continue;
      this.pieces.delete(s);
      this.removePiece(el);
    }
    for (const s of SQUARES) {
      const p = board[s];
      if (!p || this.pieces.has(s)) continue;
      const el = this.makePiece(p);
      el.classList.add("schach-instant");
      this.place(el, s);
      this.piecesEl.append(el);
      this.pieces.set(s, el);
      void el.offsetWidth;
      el.classList.remove("schach-instant");
    }
  }

  private removePiece(el: HTMLElement): void {
    if (this.reduced) return el.remove();
    el.classList.add("schach-gone");
    this.later(() => el.remove(), 300);
  }

  private animate(rec: MoveRecord): void {
    const el = this.pieces.get(rec.from)!;
    const capSq = rec.ep ? rec.to + (rec.color === 0 ? -16 : 16) : rec.to;
    const cap = this.pieces.get(capSq);
    if (cap && cap !== el) {
      this.pieces.delete(capSq);
      this.later(() => this.removePiece(cap), 120);
    }
    this.pieces.delete(rec.from);
    this.pieces.set(rec.to, el);
    el.classList.add("schach-moving");
    this.place(el, rec.to);
    if (typeOf(rec.piece) === KNIGHT) this.restartClass(el, "schach-hop", 300);
    this.later(() => el.classList.remove("schach-moving"), 260);
    if (rec.castle) {
      const [rf, rt] = rec.to > rec.from ? [rec.from + 3, rec.from + 1] : [rec.from - 4, rec.from - 1];
      const rook = this.pieces.get(rf);
      if (rook) {
        this.pieces.delete(rf);
        this.pieces.set(rt, rook);
        this.later(() => this.place(rook, rt), 90);
      }
    }
    if (rec.promo) {
      // Bauer gleitet hin, dann verwandelt er sich
      el.dataset.p = String(rec.piece);
      this.later(() => {
        const p = this.game?.pos.board[rec.to];
        if (!p || typeOf(p) === PAWN || this.pieces.get(rec.to) !== el) return;
        el.dataset.p = String(p);
        el.innerHTML = pieceSvg(typeOf(p), colorOf(p) === 0);
        this.restartClass(el, "schach-new", 400);
      }, 230);
    }
  }

  private restartClass(el: HTMLElement, cls: string, ms: number): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    this.later(() => el.classList.remove(cls), ms);
  }

  /** Markierungen: letzter Zug, Auswahl, Zielfelder, Schach */
  private decorate(): void {
    const game = this.game;
    for (const s of SQUARES) {
      const el = this.sqEls[s];
      el.classList.remove("schach-last", "schach-sel", "schach-dot", "schach-cap", "schach-check", "schach-mate", "schach-hover");
    }
    if (!game) return;
    if (this.lastMove) {
      this.sqEls[this.lastMove.from].classList.add("schach-last");
      this.sqEls[this.lastMove.to].classList.add("schach-last");
    }
    if (game.check) {
      const k = game.pos.kings[game.pos.turn];
      this.sqEls[k].classList.add(game.outcome === "checkmate" ? "schach-mate" : "schach-check");
    }
    if (this.selected >= 0) {
      this.sqEls[this.selected].classList.add("schach-sel");
      for (const t of this.targets.keys()) {
        const occupied = game.pos.board[t] !== 0 || this.targets.get(t)!.some((m) => m & FLAG_EP);
        this.sqEls[t].classList.add(occupied ? "schach-cap" : "schach-dot");
      }
    }
    if (this.drag?.dragging && this.drag.hover >= 0) this.sqEls[this.drag.hover].classList.add("schach-hover");
  }

  /** Den König der Seite am Zug wackeln lassen (Matt) */
  shakeKing(): void {
    const g = this.game;
    if (!g) return;
    const el = this.pieces.get(g.pos.kings[g.pos.turn]);
    if (el) this.restartClass(el, "schach-shake", 1100);
  }

  // ---------------------------------------------------------------- Effekte

  burst(s: number, colors: string[] = ["--fun-1", "--fun-2", "--fun-3"]): void {
    if (this.reduced) return;
    const box = h("div", { class: "schach-burst" });
    this.place(box, s);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const d = 260 + Math.random() * 160;
      box.append(
        h("i", {
          style: `--dx:${Math.cos(a) * d}%;--dy:${Math.sin(a) * d}%;--c:var(${colors[i % colors.length]})`,
        }),
      );
    }
    this.fxEl.append(box);
    this.later(() => box.remove(), 650);
  }

  ring(s: number, color = "--fun-3", delay = 0): void {
    if (this.reduced) return;
    this.later(() => {
      const el = h("div", { class: "schach-ring", style: `--c:var(${color})` });
      this.place(el, s);
      this.fxEl.append(el);
      this.later(() => el.remove(), 750);
    }, delay);
  }

  banner(text: string, big = false): void {
    this.fxEl.querySelectorAll(".schach-banner").forEach((b) => b.remove());
    const el = h("div", { class: `schach-banner${big ? " schach-big" : ""}` }, text);
    this.fxEl.append(el);
    this.later(() => el.remove(), big ? 2500 : 1600);
  }

  // ---------------------------------------------------------------- Auswahl & Eingabe

  private select(s: number): void {
    const game = this.game!;
    this.selected = s;
    this.targets.clear();
    for (const m of game.legal) {
      if (mFrom(m) !== s) continue;
      const list = this.targets.get(mTo(m)) ?? [];
      list.push(m);
      this.targets.set(mTo(m), list);
    }
    this.decorate();
  }

  deselect(): void {
    if (this.selected < 0) return;
    this.selected = -1;
    this.targets.clear();
    this.decorate();
  }

  private movable(s: number): boolean {
    const game = this.game;
    if (!game || game.outcome || this.promoOpen) return false;
    const p = game.pos.board[s];
    return !!p && colorOf(p) === game.pos.turn && this.handlers.canMove(game.pos.turn);
  }

  /** Zug zu einem Zielfeld ausführen (mit Umwandlungs-Auswahl). */
  private async tryMove(to: number, dragged: boolean): Promise<boolean> {
    const moves = this.targets.get(to);
    if (!moves) return false;
    let move = moves[0];
    if (moves.length > 1 && mPromo(move)) {
      const color = colorOf(this.game!.pos.board[mFrom(move)]);
      const choice = await this.pickPromotion(color);
      if (choice === null) {
        // abgebrochen: Figur zurück
        const el = this.pieces.get(mFrom(move));
        if (el) this.place(el, mFrom(move));
        return true;
      }
      move = moves.find((m) => mPromo(m) === choice) ?? move;
    }
    this.selected = -1;
    this.targets.clear();
    this.handlers.onMove(move, dragged);
    return true;
  }

  private pickPromotion(color: Color): Promise<number | null> {
    return new Promise((resolve) => {
      const close = (v: number | null) => {
        overlay.remove();
        this.promoOpen = null;
        resolve(v);
      };
      const overlay = h(
        "div",
        { class: "schach-promo", onpointerdown: (e: Event) => e.stopPropagation() },
        h(
          "div",
          { class: "schach-promo-box" },
          h("strong", null, "Umwandeln in …"),
          h(
            "div",
            { class: "schach-promo-row" },
            PROMO_CHOICES.map((t) => {
              const b = h("button", {
                type: "button",
                "aria-label": PIECE_NAMES[t],
                title: PIECE_NAMES[t],
                onclick: () => close(t),
              });
              b.innerHTML = pieceSvg(t, color === 0);
              return b;
            }),
          ),
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => close(null) }, "Abbrechen"),
        ),
      );
      this.promoOpen = () => close(null);
      this.inner.append(overlay);
      (overlay.querySelector(".schach-promo-row button") as HTMLButtonElement | null)?.focus();
    });
  }

  private closePromo(): void {
    this.promoOpen?.();
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.drag || this.promoOpen) return;
    const s = this.squareAt(e.clientX, e.clientY);
    if (s < 0) return;
    // Zielfeld der ausgewählten Figur angetippt → ziehen
    if (this.selected >= 0 && this.targets.has(s)) {
      e.preventDefault();
      void this.tryMove(s, false);
      return;
    }
    if (!this.movable(s)) {
      if (this.selected >= 0 && this.game?.pos.board[s] === 0) this.handlers.onIllegal?.();
      this.deselect();
      return;
    }
    e.preventDefault();
    const wasSelected = this.selected === s;
    if (!wasSelected) {
      this.select(s);
      this.handlers.onSelect?.();
    }
    const el = this.pieces.get(s);
    if (!el) return;
    this.drag = {
      pointerId: e.pointerId,
      from: s,
      el,
      startX: e.clientX,
      startY: e.clientY,
      touch: e.pointerType !== "mouse",
      dragging: false,
      wasSelected,
      hover: -1,
    };
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* egal */
    }
  };

  private onMoveEvt = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.dragging) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
      d.dragging = true;
      d.el.classList.add("schach-drag");
    }
    const r = this.inner.getBoundingClientRect();
    const size = r.width / 8;
    const lift = d.touch ? size * 0.9 : 0;
    const scale = d.touch ? 1.4 : 1.12;
    d.el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2 - lift}px) scale(${scale})`;
    const hover = this.squareAt(e.clientX, e.clientY);
    if (hover !== d.hover) {
      d.hover = hover;
      this.decorate();
    }
  };

  private onUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    this.drag = null;
    d.el.classList.remove("schach-drag");
    if (!d.dragging) {
      if (d.wasSelected) this.deselect(); // zweites Tippen auf dieselbe Figur
      return;
    }
    const to = this.squareAt(e.clientX, e.clientY);
    if (to >= 0 && this.targets.has(to)) {
      // Figur liegt schon am Ziel → ohne Gleit-Animation absetzen
      d.el.classList.add("schach-instant");
      this.place(d.el, to);
      void d.el.offsetWidth;
      d.el.classList.remove("schach-instant");
      void this.tryMove(to, true);
    } else {
      if (to >= 0 && to !== d.from) this.handlers.onIllegal?.();
      this.place(d.el, d.from);
    }
    this.decorate();
  };

  private onCancel = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) this.cancelDrag();
  };

  private cancelDrag(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.el.classList.remove("schach-drag");
    const s = [...this.pieces].find(([, el]) => el === d.el)?.[0];
    if (s !== undefined) this.place(d.el, s);
  }
}

