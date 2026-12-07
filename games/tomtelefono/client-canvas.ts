/**
 * „TomTelefono“ – Zeichenfläche fürs Handy (nur Browser).
 *
 * - Canvas 4:3 (CANVAS_W × CANVAS_H), transparent über weißem „Papier“; darunter kann im
 *   Daumenkino das vorige Bild durchschimmern (Zwiebelschicht).
 * - Striche: Fingerpunkte (inkl. coalesced events) werden als quadratische Kurven über die
 *   Mittelpunkte gezeichnet → auch schnelle Bewegungen bleiben rund. Gezeichnet wird sofort
 *   (kein Warten auf requestAnimationFrame), nur das Nötigste pro Punkt.
 * - Alles ist eine Liste von Operationen → Rückgängig/Wiederholen = neu abspielen.
 * - Fülleimer: Scanline-Füllung mit Toleranz (Kantenglättung wird mitgefüllt).
 * - Export: auf Weiß zusammenrechnen, WebP (sonst JPEG), Qualität/Größe so weit senken,
 *   bis das Bild ins Budget der Partie passt.
 */
import { h, modal } from "../../client/dom";
import { CANVAS_H, CANVAS_W, PALETTE, SIZES } from "./rules";

type Tool = "pen" | "eraser" | "fill";

type Op =
  | { t: "line"; color: string; size: number; erase: boolean; pts: number[] }
  | { t: "fill"; x: number; y: number; color: string }
  | { t: "clear" };

export interface DrawPad {
  /** Zeichenfläche (Papier + Canvas) */
  board: HTMLElement;
  /** Werkzeugleiste */
  tools: HTMLElement;
  setLocked(locked: boolean): void;
  /** Vorbild durchscheinen lassen (Daumenkino) */
  setOnion(url: string | null): void;
  /** Bild als Ausgangspunkt laden (z. B. eigene Abgabe nach Neuladen) */
  loadBase(url: string): void;
  isEmpty(): boolean;
  /** Daten-URL ≤ maxChars, null = leer, "" = ließ sich nicht klein genug machen */
  exportImage(maxChars: number): string | null;
  destroy(): void;
}

const css = (s: string) => s.replace(/\.T-/g, ".tomtelefono-");
export const PAD_CSS = css(`
.T-board { position: relative; width: 100%; aspect-ratio: 4 / 3; border-radius: var(--radius-lg);
  overflow: hidden; background: #fff; border: 3px solid var(--border); box-shadow: var(--shadow);
  touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.T-board.live { border-color: var(--accent); }
.T-board canvas, .T-board .T-onion { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.T-board canvas { touch-action: none; cursor: crosshair; }
.T-board .T-onion { object-fit: cover; opacity: .28; pointer-events: none; }
.T-board.locked canvas { cursor: default; }
.T-board .T-lock { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none;
  background: color-mix(in srgb, var(--bg) 35%, transparent); opacity: 0; transition: opacity .2s; }
.T-board.locked .T-lock { opacity: 1; }
.T-lock span { padding: var(--space-2) var(--space-4); border-radius: 999px; background: var(--success);
  color: var(--on-accent); font-weight: 800; box-shadow: var(--shadow); }

.T-tools { display: grid; gap: var(--space-2); }
.T-row { display: flex; gap: var(--space-1); align-items: center; }
.T-row .T-sep { flex: 1; }
.T-tool { flex: none; width: 46px; height: 46px; display: grid; place-items: center; font-size: 1.3rem;
  border-radius: var(--radius); border: 2px solid var(--border); background: var(--surface-2); color: var(--text);
  touch-action: manipulation; padding: 0; cursor: pointer; transition: transform .1s; }
.T-tool:active { transform: scale(.92); }
.T-tool[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.T-tool:disabled { opacity: .35; cursor: default; }
.T-tool.size i { display: block; border-radius: 50%; background: currentColor; }
.T-cur { flex: none; width: 46px; height: 46px; border-radius: 50%; border: 3px solid var(--surface);
  box-shadow: 0 0 0 2px var(--border); }
.T-palette { display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px; }
.T-color { aspect-ratio: 1; min-height: 34px; border-radius: 10px; border: 2px solid rgb(0 0 0 / .12);
  padding: 0; cursor: pointer; touch-action: manipulation; transition: transform .1s; }
.T-color[aria-pressed="true"] { transform: scale(1.12); box-shadow: 0 0 0 3px var(--surface), 0 0 0 5px var(--accent); }
.T-tools.locked { opacity: .45; pointer-events: none; }
@media (max-width: 370px) { .T-tool, .T-cur { width: 42px; height: 42px; } }
@media (prefers-reduced-motion: reduce) { .T-tool, .T-color { transition: none; } }
`);

/** Klasse mit Spiel-Präfix; weitere Wörter sind Zustands-Modifier (z. B. "msg me" → "tomtelefono-msg me") */
const cls = (s: string) => `tomtelefono-${s}`;

/** Farbe "#rrggbb" → [r, g, b] */
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function createPad(): DrawPad {
  const canvas = h("canvas", { width: CANVAS_W, height: CANVAS_H, "aria-label": "Zeichenfläche" });
  const g = canvas.getContext("2d", { willReadFrequently: false })!;
  const onion = h("img", { class: cls("onion"), alt: "", hidden: true, draggable: "false" });
  const board = h(
    "div",
    { class: cls("board live") },
    onion,
    canvas,
    h("div", { class: cls("lock") }, h("span", null, "✓ Abgegeben")),
  );

  let tool: Tool = "pen";
  let color = PALETTE[0].c;
  let size = SIZES[1].px;
  let locked = false;
  let ops: Op[] = [];
  let redoStack: Op[] = [];
  let base: HTMLImageElement | null = null;

  // ------------------------------------------------------------ Malen
  function lineStyle(op: { color: string; size: number; erase: boolean }) {
    g.globalCompositeOperation = op.erase ? "destination-out" : "source-over";
    g.strokeStyle = op.color;
    g.fillStyle = op.color;
    g.lineWidth = op.size;
    g.lineCap = "round";
    g.lineJoin = "round";
  }

  /** Abschnitt i eines Strichs zeichnen (quadratische Kurve zwischen Mittelpunkten) */
  function segment(pts: number[], i: number) {
    const x0 = pts[2 * i - 2];
    const y0 = pts[2 * i - 1];
    const x1 = pts[2 * i];
    const y1 = pts[2 * i + 1];
    const sx = i === 1 ? x0 : (pts[2 * i - 4] + x0) / 2;
    const sy = i === 1 ? y0 : (pts[2 * i - 3] + y0) / 2;
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    g.stroke();
  }

  function dot(x: number, y: number, r: number) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  /** Letztes Stück vom letzten Mittelpunkt bis zum Endpunkt */
  function tail(pts: number[]) {
    const n = pts.length / 2;
    if (n < 2) return;
    g.beginPath();
    g.moveTo((pts[2 * n - 4] + pts[2 * n - 2]) / 2, (pts[2 * n - 3] + pts[2 * n - 1]) / 2);
    g.lineTo(pts[2 * n - 2], pts[2 * n - 1]);
    g.stroke();
  }

  function drawLine(op: Extract<Op, { t: "line" }>) {
    lineStyle(op);
    dot(op.pts[0], op.pts[1], op.size / 2);
    for (let i = 1; i < op.pts.length / 2; i++) segment(op.pts, i);
    tail(op.pts);
    g.globalCompositeOperation = "source-over";
  }

  function floodFill(x: number, y: number, hex: string) {
    const W = CANVAS_W;
    const H = CANVAS_H;
    const sx = Math.floor(x);
    const sy = Math.floor(y);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    const img = g.getImageData(0, 0, W, H);
    const d = img.data;
    const start = (sy * W + sx) * 4;
    const tr = d[start];
    const tg = d[start + 1];
    const tb = d[start + 2];
    const ta = d[start + 3];
    const [fr, fg, fb] = rgb(hex);
    if (ta > 250 && Math.abs(tr - fr) < 4 && Math.abs(tg - fg) < 4 && Math.abs(tb - fb) < 4) return;
    const TOL = 90;
    const seen = new Uint8Array(W * H);
    const match = (p: number) => {
      const i = p * 4;
      const a = d[i + 3];
      if (ta < 10 && a < 10) return true;
      // Halbtransparente Kantenpixel gehören dazu, solange sie eher „leer“ sind
      if (ta < 10) return a < TOL;
      return (
        Math.abs(d[i] - tr) <= TOL &&
        Math.abs(d[i + 1] - tg) <= TOL &&
        Math.abs(d[i + 2] - tb) <= TOL &&
        Math.abs(a - ta) <= TOL
      );
    };
    const stack = [sx, sy];
    while (stack.length) {
      const cy = stack.pop()!;
      let cx = stack.pop()!;
      let p = cy * W + cx;
      while (cx > 0 && !seen[p - 1] && match(p - 1)) {
        cx--;
        p--;
      }
      let up = false;
      let down = false;
      for (; cx < W && !seen[p] && match(p); cx++, p++) {
        seen[p] = 1;
        const i = p * 4;
        d[i] = fr;
        d[i + 1] = fg;
        d[i + 2] = fb;
        d[i + 3] = 255;
        if (cy > 0) {
          const q = p - W;
          const m = !seen[q] && match(q);
          if (m && !up) stack.push(cx, cy - 1);
          up = m;
        }
        if (cy < H - 1) {
          const q = p + W;
          const m = !seen[q] && match(q);
          if (m && !down) stack.push(cx, cy + 1);
          down = m;
        }
      }
    }
    g.putImageData(img, 0, 0);
  }

  function apply(op: Op) {
    if (op.t === "line") drawLine(op);
    else if (op.t === "fill") floodFill(op.x, op.y, op.color);
    else g.clearRect(0, 0, CANVAS_W, CANVAS_H);
  }

  function redraw() {
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (base) g.drawImage(base, 0, 0, CANVAS_W, CANVAS_H);
    for (const op of ops) apply(op);
    syncButtons();
  }

  // ------------------------------------------------------------ Eingabe
  let active: Extract<Op, { t: "line" }> | null = null;
  let pointerId: number | null = null;

  function pos(e: PointerEvent): [number, number] {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * CANVAS_W, ((e.clientY - r.top) / r.height) * CANVAS_H];
  }

  function down(e: PointerEvent) {
    if (locked || pointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const [x, y] = pos(e);
    if (tool === "fill") {
      const op: Op = { t: "fill", x: Math.round(x), y: Math.round(y), color };
      ops.push(op);
      redoStack = [];
      apply(op);
      syncButtons();
      return;
    }
    pointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    active = { t: "line", color, size, erase: tool === "eraser", pts: [x, y] };
    lineStyle(active);
    dot(x, y, size / 2);
    g.globalCompositeOperation = "source-over";
  }

  function move(e: PointerEvent) {
    if (!active || e.pointerId !== pointerId) return;
    e.preventDefault();
    const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    lineStyle(active);
    for (const ev of events.length ? events : [e]) {
      const [x, y] = pos(ev);
      const pts = active.pts;
      const n = pts.length;
      if (Math.abs(pts[n - 2] - x) + Math.abs(pts[n - 1] - y) < 1.2) continue;
      pts.push(x, y);
      segment(pts, pts.length / 2 - 1);
    }
    g.globalCompositeOperation = "source-over";
  }

  function up(e: PointerEvent) {
    if (!active || e.pointerId !== pointerId) return;
    lineStyle(active);
    tail(active.pts);
    g.globalCompositeOperation = "source-over";
    // auf eine Nachkommastelle runden – spart Speicher beim Neu-Abspielen
    active.pts = active.pts.map((v) => Math.round(v * 10) / 10);
    ops.push(active);
    redoStack = [];
    active = null;
    pointerId = null;
    syncButtons();
  }

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  // iOS: kein Kontextmenü / Lupe bei langem Drücken
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });

  // ------------------------------------------------------------ Werkzeugleiste
  const toolBtn = (t: Tool, icon: string, label: string) =>
    h(
      "button",
      {
        class: cls("tool"),
        type: "button",
        "aria-label": label,
        title: label,
        onclick: () => {
          tool = t;
          syncButtons();
        },
      },
      icon,
    );
  const penBtn = toolBtn("pen", "✏️", "Pinsel");
  const eraserBtn = toolBtn("eraser", "🧽", "Radiergummi");
  const fillBtn = toolBtn("fill", "🪣", "Fülleimer");
  const undoBtn = h("button", { class: cls("tool"), type: "button", "aria-label": "Rückgängig", title: "Rückgängig", onclick: undo }, "↶");
  const redoBtn = h("button", { class: cls("tool"), type: "button", "aria-label": "Wiederholen", title: "Wiederholen", onclick: redo }, "↷");
  const clearBtn = h("button", { class: cls("tool"), type: "button", "aria-label": "Alles löschen", title: "Alles löschen", onclick: askClear }, "🗑️");

  const sizeBtns = SIZES.map((s) => {
    const d = Math.max(5, Math.round(s.px * 0.62));
    const b = h(
      "button",
      {
        class: cls("tool size"),
        type: "button",
        "aria-label": `Pinsel ${s.n}`,
        title: s.n,
        onclick: () => {
          size = s.px;
          if (tool === "fill") tool = "pen";
          syncButtons();
        },
      },
      h("i", { style: `width:${d}px;height:${d}px` }),
    );
    return { b, px: s.px };
  });
  const cur = h("span", { class: cls("cur"), "aria-hidden": "true" });

  const colorBtns = PALETTE.map((p) => {
    const b = h("button", {
      class: cls("color"),
      type: "button",
      "aria-label": p.n,
      title: p.n,
      style: `background:${p.c}`,
      onclick: () => {
        color = p.c;
        if (tool === "eraser") tool = "pen";
        syncButtons();
      },
    });
    return { b, c: p.c };
  });

  const tools = h(
    "div",
    { class: cls("tools") },
    h("div", { class: cls("row") }, penBtn, eraserBtn, fillBtn, h("span", { class: cls("sep") }), undoBtn, redoBtn, clearBtn),
    h("div", { class: cls("row") }, sizeBtns.map((s) => s.b), h("span", { class: cls("sep") }), cur),
    h("div", { class: cls("palette") }, colorBtns.map((c) => c.b)),
  );

  function syncButtons() {
    penBtn.setAttribute("aria-pressed", String(tool === "pen"));
    eraserBtn.setAttribute("aria-pressed", String(tool === "eraser"));
    fillBtn.setAttribute("aria-pressed", String(tool === "fill"));
    undoBtn.disabled = ops.length === 0;
    redoBtn.disabled = redoStack.length === 0;
    clearBtn.disabled = ops.length === 0 && !base;
    for (const s of sizeBtns) s.b.setAttribute("aria-pressed", String(s.px === size && tool !== "fill"));
    for (const c of colorBtns) c.b.setAttribute("aria-pressed", String(c.c === color));
    cur.style.background = tool === "eraser" ? "repeating-conic-gradient(var(--border) 0 25%, var(--surface) 0 50%) 0 0 / 12px 12px" : color;
  }

  function undo() {
    const op = ops.pop();
    if (!op) return;
    redoStack.push(op);
    redraw();
  }

  function redo() {
    const op = redoStack.pop();
    if (!op) return;
    ops.push(op);
    apply(op);
    syncButtons();
  }

  function askClear() {
    if (locked) return;
    const close = modal(
      h(
        "div",
        { class: "stack center" },
        h("h2", { class: "h2" }, "Alles löschen? 🗑️"),
        h("p", { class: "muted" }, "Dein ganzes Bild ist dann weg (mit ↶ kannst du es zurückholen)."),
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
                const op: Op = { t: "clear" };
                ops.push(op);
                redoStack = [];
                apply(op);
                syncButtons();
              },
            },
            "Löschen",
          ),
        ),
      ),
    );
  }

  // Tastatur (Computer): Strg+Z / Strg+Y
  const onKey = (e: KeyboardEvent) => {
    if (locked || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (k === "y" || (k === "z" && e.shiftKey)) {
      e.preventDefault();
      redo();
    }
  };
  document.addEventListener("keydown", onKey);

  syncButtons();

  // ------------------------------------------------------------ Export
  function isEmpty(): boolean {
    const d = g.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 8) return false;
    return true;
  }

  function exportImage(maxChars: number): string | null {
    if (isEmpty()) return null;
    const out = document.createElement("canvas");
    const o = out.getContext("2d")!;
    const webp = (() => {
      out.width = out.height = 2;
      return out.toDataURL("image/webp", 0.8).startsWith("data:image/webp");
    })();
    const type = webp ? "image/webp" : "image/jpeg";
    for (const scale of [1, 0.8, 0.65, 0.5]) {
      out.width = Math.round(CANVAS_W * scale);
      out.height = Math.round(CANVAS_H * scale);
      o.fillStyle = "#fff";
      o.fillRect(0, 0, out.width, out.height);
      o.imageSmoothingQuality = "high";
      o.drawImage(canvas, 0, 0, out.width, out.height);
      for (const q of [0.82, 0.7, 0.58, 0.45, 0.35]) {
        const url = out.toDataURL(type, q);
        if (url.length <= maxChars - 64) return url;
      }
    }
    return "";
  }

  return {
    board,
    tools,
    setLocked(v) {
      locked = v;
      board.classList.toggle("locked", v);
      board.classList.toggle("live", !v);
      tools.classList.toggle("locked", v);
      if (v && active) {
        ops.push(active);
        active = null;
        pointerId = null;
      }
    },
    setOnion(url) {
      onion.hidden = !url;
      if (url) onion.src = url;
      else onion.removeAttribute("src");
    },
    loadBase(url) {
      const img = new Image();
      img.onload = () => {
        base = img;
        redraw();
      };
      img.src = url;
    },
    isEmpty,
    exportImage,
    destroy() {
      document.removeEventListener("keydown", onKey);
    },
  };
}
