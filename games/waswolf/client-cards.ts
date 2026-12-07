/**
 * „Waswolf“ – Rollenkarten im Tarot-Stil (nur Browser).
 *
 * Jede Karte: Ornament-Rahmen (Gold), Team-Band, Bogenfenster mit eigener SVG-Illustration,
 * Rollenname, Kurzbeschreibung. Alle Farben kommen aus CSS-Variablen (siehe CARD_CSS):
 * --ww-tint (Rollenfarbe), --ww-gold, --ww-moon, --ww-ink, --ww-silver, --ww-candle.
 *
 * Aufdecken: 3D-Flip per Gedrückthalten (oder „Blick“-Knopf), Glanz-Streifen beim Öffnen.
 */
import { h } from "../../client/dom";
import { ROLES, TEAM_LABEL, type RoleId, type Team } from "./rules";

/** Rollenfarbe – nur Variablen aus styles.css */
export const TINT: Record<RoleId, string> = {
  dorf: "var(--fun-4)",
  wolf: "var(--fun-1)",
  seherin: "var(--fun-6)",
  hexe: "color-mix(in srgb, var(--fun-4) 45%, var(--fun-5))",
  jaeger: "var(--fun-2)",
  amor: "color-mix(in srgb, var(--fun-1) 55%, var(--fun-6))",
};

const TEAM_TINT: Record<Team, string> = {
  dorf: "var(--fun-4)",
  wolf: "var(--fun-1)",
  solo: "color-mix(in srgb, var(--fun-1) 55%, var(--fun-6))",
};

const G = "var(--ww-gold)";
const INK = "var(--ww-ink)";
const SIL = "var(--ww-silver)";
const T = "var(--ww-tint)";

const star = (x: number, y: number, r = 5, o = 1) =>
  `<path d="M${x} ${y - r}L${x + r * 0.26} ${y - r * 0.26}L${x + r} ${y}L${x + r * 0.26} ${y + r * 0.26}L${x} ${y + r}L${x - r * 0.26} ${y + r * 0.26}L${x - r} ${y}L${x - r * 0.26} ${y - r * 0.26}Z" fill="${G}" opacity="${o}"/>`;

const dots = (list: [number, number, number][]) =>
  list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${SIL}" opacity=".7"/>`).join("");

/** Illustrationen, viewBox 0 0 120 120 */
const ART: Record<RoleId, string> = {
  dorf: `
    <circle cx="92" cy="26" r="11" fill="var(--ww-moon)"/>
    <circle cx="96" cy="23" r="10" fill="var(--ww-arch)"/>
    ${dots([[20, 20, 0.9], [36, 12, 0.7], [64, 16, 0.8], [108, 44, 0.7]])}
    <path d="M0 98Q26 82 56 92T120 86V120H0Z" fill="${T}" opacity=".28"/>
    <path d="M0 108Q40 96 76 104T120 100V120H0Z" fill="${T}" opacity=".35"/>
    <circle cx="60" cy="82" r="24" fill="var(--ww-candle)" opacity=".16"/>
    <path d="M78 34c-5-4 4-7-1-11s3-7-1-11" fill="none" stroke="${SIL}" stroke-width="1.6" stroke-linecap="round" opacity=".45"/>
    <rect x="73" y="36" width="8" height="16" fill="${INK}" stroke="${G}" stroke-width="1.4"/>
    <rect x="34" y="58" width="52" height="42" fill="${INK}" stroke="${G}" stroke-width="1.6"/>
    <path d="M34 72H86M48 58V100M72 58V100M34 58L48 72M86 58L72 72M48 86L34 100M72 86L86 100" stroke="${G}" stroke-width="1.1" opacity=".55"/>
    <path d="M27 61L60 31L93 61" fill="${INK}" stroke="${G}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M38 58L60 38L82 58Z" fill="${T}" opacity=".18"/>
    <rect x="52" y="76" width="16" height="13" rx="1.5" fill="var(--ww-candle)"/>
    <path d="M60 76V89M52 82.5H68" stroke="${INK}" stroke-width="1.6"/>
    <path d="M38 100V88a5 5 0 0 1 10 0V100" fill="${G}" opacity=".55"/>
    <path d="M100 106L108 70M104 70.5l1.2-7M108 71.2l1.2-7M112 72l1.2-7M103.8 70.5L112 72" fill="none" stroke="${SIL}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M14 112v-6M18 112v-8M22 112v-5M90 114v-6M94 114v-8" stroke="${T}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`,

  wolf: `
    <circle cx="80" cy="36" r="30" fill="var(--ww-moon)" opacity=".16"/>
    <circle cx="80" cy="36" r="24" fill="var(--ww-moon)"/>
    <circle cx="72" cy="30" r="4" fill="${INK}" opacity=".08"/>
    <circle cx="88" cy="44" r="6" fill="${INK}" opacity=".07"/>
    <circle cx="86" cy="26" r="2.5" fill="${INK}" opacity=".08"/>
    ${dots([[16, 18, 0.9], [30, 34, 0.7], [44, 12, 0.8], [110, 76, 0.6]])}
    <path d="M94 120L102 88L110 120ZM100 120L108 80L118 120Z" fill="${INK}" opacity=".9"/>
    <path d="M2 120L8 96L14 120Z" fill="${INK}" opacity=".9"/>
    <path d="M10 120Q16 100 38 101Q60 97 80 106L88 120Z" fill="${INK}" stroke="${G}" stroke-width="1.2" opacity=".95"/>
    <path d="M27 106C24 90 30 78 40 70C44 60 46 50 50 42L47 24L54 31L58 21L61 31C66 30 72 27 77 24C76 30 72 34 67 38C70 40 69 42 66 44C64 50 62 56 63 64C66 76 66 92 68 106Z"
      fill="${INK}" stroke="${G}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M40 72C44 80 46 92 44 104" fill="none" stroke="${G}" stroke-width="1" opacity=".5"/>
    <path d="M27 106C18 104 14 98 18 92C20 98 24 100 30 100" fill="${INK}" stroke="${G}" stroke-width="1.3"/>
    <circle cx="59" cy="33" r="1.8" fill="${T}"/>
    <circle cx="59" cy="33" r="4" fill="${T}" opacity=".25"/>
    <path d="M80 22q6 -6 12 -4M82 28q8 -4 14 0" fill="none" stroke="${G}" stroke-width="1" stroke-linecap="round" opacity=".6"/>`,

  seherin: `
    ${star(22, 26, 6)}${star(98, 22, 4.5, 0.8)}${star(102, 84, 5, 0.9)}${star(16, 78, 3.5, 0.7)}
    <circle cx="60" cy="58" r="40" fill="${T}" opacity=".12"/>
    <path d="M40 102L47 88H73L80 102Z" fill="var(--ww-gold-dim)" stroke="${G}" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="32" y="101" width="56" height="7" rx="3.5" fill="${G}"/>
    <path d="M47 88q13 6 26 0" fill="none" stroke="${G}" stroke-width="1.2"/>
    <circle cx="60" cy="58" r="31" fill="${T}" opacity=".32"/>
    <circle cx="60" cy="58" r="31" fill="none" stroke="${SIL}" stroke-width="1.6"/>
    <path d="M34 70C46 52 70 78 86 56M36 48C48 40 64 50 80 40" fill="none" stroke="${SIL}" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>
    <path d="M42 58Q60 42 78 58Q60 74 42 58Z" fill="${INK}" stroke="${G}" stroke-width="1.6"/>
    <circle cx="60" cy="58" r="7" fill="${T}"/>
    <circle cx="60" cy="58" r="3" fill="${INK}"/>
    <circle cx="62.4" cy="55.6" r="1.4" fill="${SIL}"/>
    <path d="M60 39v-4M60 81v-4M44 46l-3-3M76 46l3-3" stroke="${G}" stroke-width="1.4" stroke-linecap="round"/>
    <ellipse cx="48" cy="44" rx="8" ry="5" fill="${SIL}" opacity=".18" transform="rotate(-30 48 44)"/>`,

  hexe: `
    <path d="M66 14a14 14 0 1 0 12 22a11 11 0 1 1 -12 -22Z" fill="var(--ww-moon)" opacity=".9"/>
    ${star(24, 20, 4.5)}${star(100, 58, 3.5, 0.8)}${star(18, 52, 3, 0.7)}
    <path d="M8 108H112" stroke="${G}" stroke-width="2" stroke-linecap="round"/>
    <path d="M14 112H106" stroke="${G}" stroke-width="1" opacity=".5"/>
    <rect x="29" y="44" width="14" height="16" fill="${INK}" stroke="${SIL}" stroke-width="1.5"/>
    <rect x="27" y="38" width="18" height="7" rx="2" fill="${G}"/>
    <circle cx="36" cy="82" r="24" fill="${INK}" stroke="${SIL}" stroke-width="1.6"/>
    <path d="M13 86A24 24 0 0 0 59 86Z" fill="var(--fun-4)" opacity=".9"/>
    <path d="M13 86A24 24 0 0 0 59 86" fill="none" stroke="${SIL}" stroke-width="1.6"/>
    <path d="M36 101c-7-5-10-8-10-11a4 4 0 0 1 10 -1a4 4 0 0 1 10 1c0 3-3 6-10 11Z" fill="${SIL}" opacity=".85"/>
    <ellipse cx="27" cy="72" rx="5" ry="8" fill="${SIL}" opacity=".18" transform="rotate(25 27 72)"/>
    ${dots([[40, 70, 1.6], [33, 64, 1.1], [44, 60, 0.9]])}
    <rect x="73" y="34" width="14" height="6" rx="2" fill="${G}"/>
    <path d="M75 40H85V56L100 96Q101 104 93 104H67Q59 104 60 96L75 56Z" fill="${INK}" stroke="${SIL}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M67.5 76H92.5L100 96Q101 104 93 104H67Q59 104 60 96Z" fill="var(--fun-6)" opacity=".9"/>
    <circle cx="80" cy="91" r="6" fill="${SIL}" opacity=".9"/>
    <rect x="77" y="95" width="6" height="4" rx="1" fill="${SIL}" opacity=".9"/>
    <circle cx="77.8" cy="90.5" r="1.6" fill="${INK}"/><circle cx="82.2" cy="90.5" r="1.6" fill="${INK}"/>
    ${dots([[84, 70, 1.4], [78, 64, 1], [86, 60, 0.8]])}
    <path d="M52 30l4 4M56 30l-4 4" stroke="${G}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,

  jaeger: `
    ${dots([[18, 18, 0.9], [100, 14, 0.8], [108, 40, 0.6], [12, 46, 0.7]])}
    <path d="M0 104Q30 94 60 100T120 98V120H0Z" fill="var(--ww-forest)" opacity=".9"/>
    <path d="M8 104L16 76L24 104ZM96 102L105 70L114 102Z" fill="var(--ww-forest)" stroke="${T}" stroke-width="1" opacity=".9"/>
    <g transform="rotate(32 60 74)">
      <rect x="57.5" y="22" width="5" height="62" rx="1.5" fill="${SIL}"/>
      <rect x="56" y="54" width="8" height="6" rx="1" fill="${G}"/>
      <path d="M55 80H65L69 110Q60 114 51 110Z" fill="var(--ww-gold-dim)" stroke="${G}" stroke-width="1.3" stroke-linejoin="round"/>
    </g>
    <g transform="rotate(-32 60 74)">
      <rect x="57.5" y="22" width="5" height="62" rx="1.5" fill="${SIL}"/>
      <rect x="56" y="54" width="8" height="6" rx="1" fill="${G}"/>
      <path d="M55 80H65L69 110Q60 114 51 110Z" fill="var(--ww-gold-dim)" stroke="${G}" stroke-width="1.3" stroke-linejoin="round"/>
    </g>
    <g transform="translate(60 26) scale(.72) translate(-60 -40)">
    <path d="M78 40Q96 22 104 4Q98 24 82 42Z" fill="${T}" stroke="${SIL}" stroke-width="1.1"/>
    <path d="M80 41Q92 26 101 10" fill="none" stroke="${SIL}" stroke-width=".8" opacity=".7"/>
    <path d="M36 48Q38 24 60 22Q82 24 84 48Z" fill="var(--ww-forest)" stroke="${G}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M37 40Q60 35 83 40L84 47Q60 42 36 47Z" fill="${G}"/>
    <ellipse cx="60" cy="49" rx="34" ry="7" fill="var(--ww-forest)" stroke="${G}" stroke-width="1.6"/>
    <path d="M52 28Q60 25 68 28" fill="none" stroke="${SIL}" stroke-width="1" opacity=".4"/>
    </g>`,

  amor: `
    ${star(20, 22, 5)}${star(102, 96, 4, 0.8)}${star(96, 16, 3, 0.7)}${star(14, 92, 3, 0.6)}
    <circle cx="60" cy="62" r="40" fill="${T}" opacity=".12"/>
    <path d="M30 104L52 82" stroke="${G}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M32 50C16 49 6 38 4 24C12 32 20 34 28 35C18 30 14 21 14 12C22 23 30 27 37 34Z" fill="${SIL}" opacity=".9"/>
    <path d="M32 50C16 49 6 38 4 24C12 32 20 34 28 35" fill="none" stroke="${G}" stroke-width="1"/>
    <g transform="translate(120 0) scale(-1 1)">
      <path d="M32 50C16 49 6 38 4 24C12 32 20 34 28 35C18 30 14 21 14 12C22 23 30 27 37 34Z" fill="${SIL}" opacity=".9"/>
      <path d="M32 50C16 49 6 38 4 24C12 32 20 34 28 35" fill="none" stroke="${G}" stroke-width="1"/>
    </g>
    <path d="M60 94C30 74 22 56 34 44C44 34 56 40 60 50C64 40 76 34 86 44C98 56 90 74 60 94Z" fill="${T}" stroke="${G}" stroke-width="1.8" stroke-linejoin="round"/>
    <ellipse cx="44" cy="52" rx="6" ry="9" fill="${SIL}" opacity=".25" transform="rotate(35 44 52)"/>
    <path d="M68 66L98 36" stroke="${G}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M104 30L92 34L100 42Z" fill="${G}"/>
    <path d="M30 104l-8 2l2-8M26 108l-8 2l2-8" fill="none" stroke="${SIL}" stroke-width="1.6" stroke-linecap="round"/>`,
};

/** Ornament-Ecke (für alle vier Ecken gespiegelt) */
const CORNER = `<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M2 26V10Q2 2 10 2H26" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.5 26V12Q6.5 6.5 12 6.5H26" fill="none" stroke="currentColor" stroke-width=".8" opacity=".7"/><path d="M11 15a4 4 0 1 1 4-4" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M15 11l2.4-2.4L19.8 11l-2.4 2.4Z" fill="currentColor"/></svg>`;

/** Motiv der verdeckten Kartenrückseite */
const COVER_ART = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="44" fill="none" stroke="var(--ww-gold)" stroke-width="1" opacity=".6"/>
  <circle cx="50" cy="50" r="38" fill="none" stroke="var(--ww-gold)" stroke-width=".6" stroke-dasharray="2 3" opacity=".7"/>
  ${Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    const x = 50 + Math.cos(a) * 44;
    const y = 50 + Math.sin(a) * 44;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i % 3 === 0 ? 2 : 1.1}" fill="var(--ww-gold)"/>`;
  }).join("")}
  <path d="M58 22a26 26 0 1 0 20 40a20 20 0 1 1 -20 -40Z" fill="var(--ww-moon)"/>
  <path d="M30 56l7-3l-1 5ZM46 56l7 3l-6 1Z" fill="var(--ww-gold)"/>
  <ellipse cx="38" cy="58" rx="4.5" ry="2.2" fill="var(--ww-gold)" transform="rotate(-12 38 58)"/>
  <ellipse cx="54" cy="58" rx="4.5" ry="2.2" fill="var(--ww-gold)" transform="rotate(12 54 58)"/>
  <circle cx="38.5" cy="58" r="1.1" fill="var(--ww-ink)"/><circle cx="53.5" cy="58" r="1.1" fill="var(--ww-ink)"/>
  <path d="M50 8l1.6 4.4L56 14l-4.4 1.6L50 20l-1.6-4.4L44 14l4.4-1.6Z" fill="var(--ww-gold)"/>
  <path d="M50 80l1.2 3.3 3.3 1.2-3.3 1.2L50 89l-1.2-3.3-3.3-1.2 3.3-1.2Z" fill="var(--ww-gold)"/>
</svg>`;

function svgEl(markup: string, cls = ""): Element {
  const box = document.createElement("span");
  box.innerHTML = markup.trim();
  const el = box.firstElementChild!;
  if (cls) el.setAttribute("class", cls);
  return el;
}

/** Nur die Illustration (z. B. für Rollen-Chips in der Vorbereitung) */
export function roleArt(role: RoleId): Element {
  return svgEl(`<svg viewBox="0 0 120 120" aria-hidden="true">${ART[role]}</svg>`, "ww-artsvg");
}

const corners = () =>
  h(
    "div",
    { class: "ww-corners", "aria-hidden": "true" },
    ["tl", "tr", "bl", "br"].map((c) => {
      const s = h("span", { class: `ww-corner ${c}` });
      s.innerHTML = CORNER;
      return s;
    }),
  );

export interface FaceExtra {
  /** zusätzliche geheime Zeilen unten auf der Karte (Rudel, Liebe, Seher-Ergebnisse …) */
  lines?: (string | Node)[];
  /** Team-Band überschreiben (z. B. Liebespaar = Solo) */
  team?: Team;
  /** Spielername statt Beschreibung (Aufdeckung am Ende) */
  owner?: string;
  /** kleine Karte: ohne Beschreibung */
  compact?: boolean;
}

/** Aufgedeckte Vorderseite einer Rolle */
export function roleFace(role: RoleId, extra: FaceExtra = {}): HTMLElement {
  const info = ROLES[role];
  const team = extra.team ?? info.team;
  const face = h(
    "div",
    { class: `ww-face ww-face-role${extra.compact ? " compact" : ""}`, style: `--ww-tint:${TINT[role]};--ww-team:${TEAM_TINT[team]}` },
    corners(),
    h("div", { class: "ww-team" }, h("span", null, TEAM_LABEL[team])),
    h("div", { class: "ww-arch" }, roleArt(role)),
    h("div", { class: "ww-name" }, info.name),
    h("div", { class: "ww-rule", "aria-hidden": "true" }, h("i"), h("b"), h("i")),
    extra.owner ? h("div", { class: "ww-owner" }, extra.owner) : extra.compact ? null : h("div", { class: "ww-desc" }, info.desc),
    extra.lines?.length ? h("div", { class: "ww-extra" }, extra.lines.map((l) => h("div", null, l))) : null,
    h("div", { class: "ww-shine", "aria-hidden": "true" }),
  );
  return face;
}

/** Verdeckte Rückseite */
export function coverFace(label?: string): HTMLElement {
  const art = svgEl(COVER_ART, "ww-cover-art");
  return h(
    "div",
    { class: "ww-face ww-cover" },
    corners(),
    art,
    h("div", { class: "ww-cover-title" }, "Waswolf"),
    label ? h("div", { class: "ww-cover-hint" }, label) : null,
  );
}

export interface FlipCard {
  el: HTMLElement;
  /** kurz aufdecken (ms), z. B. „Blick“-Knopf */
  peek(ms?: number): void;
  close(): void;
  destroy(): void;
}

/**
 * Karte zum Gedrückthalten: aufgedeckt nur, solange der Finger drauf ist
 * (zusätzlich klappt sie nach `maxOpenMs` von selbst zu – Spick-Schutz).
 */
export function flipCard(
  front: HTMLElement,
  opts: { size?: "lg" | "md" | "sm"; label?: string; maxOpenMs?: number; onOpen?: () => void; aria?: string } = {},
): FlipCard {
  const inner = h("div", { class: "ww-flip-inner" }, coverFace(opts.label), front);
  front.classList.add("ww-back-face");
  const el = h(
    "div",
    {
      class: `ww-flip ${opts.size ?? "lg"}`,
      role: "button",
      tabindex: "0",
      "aria-label": opts.aria ?? "Gedrückt halten, um die Karte anzusehen",
    },
    inner,
  );
  let timer = 0;
  const close = () => {
    clearTimeout(timer);
    el.classList.remove("open");
  };
  const open = (ms: number) => {
    const was = el.classList.contains("open");
    el.classList.add("open");
    if (!was) {
      // Glanz neu starten
      el.classList.remove("shine");
      void el.offsetWidth;
      el.classList.add("shine");
      opts.onOpen?.();
    }
    clearTimeout(timer);
    timer = window.setTimeout(close, ms);
  };
  const hold = opts.maxOpenMs ?? 8000;
  const down = (e: Event) => {
    e.preventDefault();
    open(hold);
  };
  el.addEventListener("pointerdown", down);
  for (const t of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(t, close);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) down(e);
  });
  el.addEventListener("keyup", (e) => {
    if (e.key === " " || e.key === "Enter") close();
  });
  const hide = () => document.visibilityState !== "visible" && close();
  document.addEventListener("visibilitychange", hide);
  return {
    el,
    peek: (ms = 3500) => open(ms),
    close,
    destroy() {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    },
  };
}

export const CARD_CSS = `
/* ---------- Karten (Tarot-Stil) */
.ww-flip { perspective: 1400px; margin: 0 auto; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  touch-action: none; cursor: pointer; outline: none; }
.ww-flip.lg { width: min(78vw, 290px); }
.ww-flip.md { width: min(56vw, 210px); }
.ww-flip.sm { width: 128px; }
.ww-flip-inner { position: relative; aspect-ratio: 5 / 8; transform-style: preserve-3d;
  transition: transform .6s cubic-bezier(.2,.85,.25,1.05); }
.ww-flip.open .ww-flip-inner { transform: rotateY(180deg); }
.ww-flip:focus-visible .ww-cover { box-shadow: 0 0 0 3px var(--ww-gold), var(--ww-card-shadow); }
.ww-flip .ww-face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.ww-flip .ww-back-face { transform: rotateY(180deg); }

.ww-face { --ww-tint: var(--ww-gold); --ww-team: var(--ww-gold); position: relative; overflow: hidden;
  border-radius: 16px; aspect-ratio: 5 / 8; color: var(--ww-silver);
  display: flex; flex-direction: column; align-items: center; padding: 9% 8% 8%;
  background:
    radial-gradient(120% 70% at 50% 28%, color-mix(in srgb, var(--ww-tint) 26%, transparent), transparent 70%),
    radial-gradient(90% 50% at 50% 110%, color-mix(in srgb, var(--ww-tint) 18%, transparent), transparent 70%),
    linear-gradient(170deg, var(--ww-night), var(--ww-ink) 70%);
  border: 1.5px solid color-mix(in srgb, var(--ww-gold) 75%, transparent);
  box-shadow: inset 0 0 0 5px var(--ww-ink), inset 0 0 0 6px color-mix(in srgb, var(--ww-gold) 45%, transparent),
    inset 0 0 40px color-mix(in srgb, var(--ww-tint) 20%, transparent), var(--ww-card-shadow); }
.ww-corners { position: absolute; inset: 0; pointer-events: none; color: var(--ww-gold); }
.ww-corner { position: absolute; width: 17%; aspect-ratio: 1; display: block; }
.ww-corner svg { width: 100%; height: 100%; display: block; }
.ww-corner.tl { top: 3.5%; left: 5%; }
.ww-corner.tr { top: 3.5%; right: 5%; transform: scaleX(-1); }
.ww-corner.bl { bottom: 3.5%; left: 5%; transform: scaleY(-1); }
.ww-corner.br { bottom: 3.5%; right: 5%; transform: scale(-1); }

.ww-team { z-index: 1; font-size: .62em; font-weight: 800; letter-spacing: .22em; text-transform: uppercase;
  padding: .25em 1.1em .25em 1.32em; border-radius: 999px; color: var(--ww-ink);
  background: linear-gradient(180deg, color-mix(in srgb, var(--ww-team) 70%, white), var(--ww-team));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ww-gold) 70%, transparent), 0 2px 10px color-mix(in srgb, var(--ww-team) 45%, transparent); }
.ww-arch { z-index: 1; width: 82%; aspect-ratio: 1; margin-top: 6%; border-radius: 50% 50% 14px 14px / 46% 46% 14px 14px;
  --ww-arch: color-mix(in srgb, var(--ww-tint) 14%, var(--ww-ink));
  background: radial-gradient(80% 70% at 50% 35%, color-mix(in srgb, var(--ww-tint) 30%, var(--ww-ink)), var(--ww-ink) 80%);
  border: 1.5px solid var(--ww-gold); box-shadow: inset 0 0 0 3px var(--ww-ink), inset 0 0 0 4px color-mix(in srgb, var(--ww-gold) 40%, transparent),
    0 0 24px color-mix(in srgb, var(--ww-tint) 30%, transparent); overflow: hidden; }
.ww-artsvg { display: block; width: 100%; height: 100%; }
.ww-name { z-index: 1; margin-top: 6%; font-size: 1.45em; font-weight: 900; letter-spacing: .14em; text-transform: uppercase;
  text-align: center; line-height: 1.05; color: var(--ww-gold);
  text-shadow: 0 0 14px color-mix(in srgb, var(--ww-gold) 45%, transparent), 0 1px 0 var(--ww-ink); }
.ww-rule { z-index: 1; display: flex; align-items: center; gap: 6px; width: 70%; margin: 4% 0; }
.ww-rule i { flex: 1; height: 1px; background: linear-gradient(90deg, transparent, var(--ww-gold)); }
.ww-rule i:last-child { transform: scaleX(-1); }
.ww-rule b { width: 7px; height: 7px; transform: rotate(45deg); background: var(--ww-tint); box-shadow: 0 0 0 1.5px var(--ww-gold); }
.ww-desc { z-index: 1; font-size: .8em; line-height: 1.35; text-align: center; color: color-mix(in srgb, var(--ww-silver) 85%, transparent); }
.ww-owner { z-index: 1; font-size: 1em; font-weight: 800; text-align: center; color: var(--ww-silver); overflow-wrap: anywhere; }
.ww-extra { z-index: 1; margin-top: auto; margin-bottom: 4%; width: 84%; display: grid; gap: 4px; font-size: .74em; line-height: 1.3; }
.ww-extra div { padding: 4px 8px; border-radius: 8px; text-align: center; overflow-wrap: anywhere;
  background: color-mix(in srgb, var(--ww-ink) 70%, transparent); border: 1px solid color-mix(in srgb, var(--ww-gold) 30%, transparent); }
.ww-face.compact { padding: 8% 7%; }
.ww-face.compact .ww-name { font-size: 1em; letter-spacing: .08em; }
.ww-face.compact .ww-team { font-size: .5em; }
.ww-face.compact .ww-rule { margin: 3% 0; }
.ww-face.compact .ww-owner { font-size: .85em; }

/* Glanz-Streifen beim Aufdecken */
.ww-shine { position: absolute; inset: -20%; pointer-events: none; opacity: 0; z-index: 2;
  background: linear-gradient(115deg, transparent 35%, color-mix(in srgb, white 45%, transparent) 48%,
    color-mix(in srgb, var(--ww-gold) 35%, transparent) 52%, transparent 65%);
  transform: translateX(-70%); }
.ww-flip.shine.open .ww-shine, .ww-face.shine .ww-shine { animation: ww-shine 1.3s .25s ease-out forwards; }
@keyframes ww-shine { 0% { opacity: 0; transform: translateX(-70%); } 25% { opacity: 1; } 100% { opacity: 0; transform: translateX(70%); } }

/* Rückseite */
.ww-cover { justify-content: center; gap: 4%;
  background:
    radial-gradient(60% 40% at 50% 45%, color-mix(in srgb, var(--ww-moon) 16%, transparent), transparent 70%),
    repeating-linear-gradient(45deg, transparent 0 13px, color-mix(in srgb, var(--ww-gold) 11%, transparent) 13px 14px),
    repeating-linear-gradient(-45deg, transparent 0 13px, color-mix(in srgb, var(--ww-gold) 11%, transparent) 13px 14px),
    linear-gradient(170deg, var(--ww-deep), var(--ww-ink)); }
.ww-cover-art { width: 74%; display: block; filter: drop-shadow(0 0 12px color-mix(in srgb, var(--ww-moon) 35%, transparent)); }
.ww-cover-title { font-weight: 900; letter-spacing: .34em; text-transform: uppercase; color: var(--ww-gold); font-size: 1.05em; padding-left: .34em; }
.ww-cover-hint { font-size: .78em; color: color-mix(in srgb, var(--ww-silver) 80%, transparent); text-align: center; padding: 0 6%; }
.ww-flip.sm .ww-cover-title { font-size: .7em; }
.ww-flip.sm .ww-cover-hint { font-size: .62em; }
.ww-flip:not(.open) .ww-cover-art { animation: ww-breathe 4s ease-in-out infinite; }
@keyframes ww-breathe { 50% { transform: scale(1.035); opacity: .9; } }

.ww-flip.lg { font-size: 16px; }
.ww-flip.md { font-size: 12px; }
.ww-flip.sm { font-size: 9px; }

@media (prefers-reduced-motion: reduce) {
  .ww-flip-inner { transition: none; }
  .ww-flip.shine.open .ww-shine, .ww-face.shine .ww-shine, .ww-flip:not(.open) .ww-cover-art { animation: none; }
}
`;
