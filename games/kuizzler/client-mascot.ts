/**
 * „Kuizzi“ – das Arcade-Automat-Maskottchen (nur Design-Variablen, Tag & Nacht).
 * Stimmungen: idle, happy, thinking, nervous, celebrate, sad, wow
 */
export type Mood = "idle" | "happy" | "thinking" | "nervous" | "celebrate" | "sad" | "wow";

const FACES: Record<Mood, string> = {
  idle: `
    <g class="kuizzler-m-blink"><ellipse cx="56" cy="62" rx="4.5" ry="6"/><ellipse cx="84" cy="62" rx="4.5" ry="6"/></g>
    <path d="M58 77 Q70 87 82 77" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>`,
  happy: `
    <path d="M50 64 Q56 55 62 64 M78 64 Q84 55 90 64" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
    <path d="M56 74 Q70 92 84 74 Z"/>`,
  thinking: `
    <g class="kuizzler-m-blink"><ellipse cx="56" cy="60" rx="4.5" ry="6"/></g>
    <path d="M78 61 L90 58" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
    <path d="M60 81 Q66 78 72 81 T84 80" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>
    <text x="96" y="54" font-size="14" font-weight="900">?</text>`,
  nervous: `
    <circle cx="56" cy="61" r="7" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="57" cy="62" r="2.6"/>
    <circle cx="84" cy="61" r="7" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="83" cy="62" r="2.6"/>
    <path d="M55 82 l5 -4 l5 4 l5 -4 l5 4 l5 -4 l5 4" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <path class="kuizzler-m-sweat" d="M98 46 q5 8 0 11 q-5 -3 0 -11z"/>`,
  celebrate: `
    <path d="M49 65 L56 56 L63 65 M77 65 L84 56 L91 65" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M54 72 H86 Q86 91 70 91 Q54 91 54 72 Z"/>`,
  sad: `
    <path d="M49 62 L62 57 M78 57 L91 62" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="56" cy="67" rx="3.5" ry="4.5"/><ellipse cx="84" cy="67" rx="3.5" ry="4.5"/>
    <path d="M58 86 Q70 76 82 86" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>`,
  wow: `
    <circle cx="56" cy="61" r="6.5"/><circle cx="84" cy="61" r="6.5"/>
    <ellipse cx="70" cy="82" rx="6" ry="7" fill="none" stroke="currentColor" stroke-width="4"/>`,
};

export const MASCOT_CSS = `
.kuizzler-mascot { width: var(--kz-size, 96px); aspect-ratio: 140 / 185; flex-shrink: 0; }
.kuizzler-mascot svg { width: 100%; height: 100%; overflow: visible; display: block; }
.kuizzler-m-all { transform-origin: 70px 175px; }
.kuizzler-m-body { fill: var(--fun-6); }
.kuizzler-m-dark { fill: color-mix(in srgb, var(--fun-6) 65%, var(--text)); }
.kuizzler-m-marquee { fill: var(--fun-3); }
.kuizzler-m-label { fill: color-mix(in srgb, var(--fun-6) 70%, var(--text)); font: 900 11px var(--font); letter-spacing: 1.5px; }
.kuizzler-m-screen { fill: var(--text); }
.kuizzler-m-face { color: var(--bg); fill: currentColor; }
.kuizzler-m-panel { fill: var(--fun-1); }
.kuizzler-m-stick { stroke: var(--text); }
.kuizzler-m-ball { fill: var(--fun-1); }
.kuizzler-m-b1 { fill: var(--fun-5); }
.kuizzler-m-b2 { fill: var(--fun-3); }
.kuizzler-m-hand { fill: var(--fun-3); }
.kuizzler-m-arm { stroke: color-mix(in srgb, var(--fun-6) 65%, var(--text)); }
.kuizzler-m-sweat { fill: var(--fun-5); }
.kuizzler-m-arm-l, .kuizzler-m-arm-r { transition: transform .4s cubic-bezier(.3,1.6,.5,1); }
.kuizzler-m-arm-l { transform-origin: 30px 112px; }
.kuizzler-m-arm-r { transform-origin: 110px 112px; }
.kuizzler-m-blink { transform-box: fill-box; transform-origin: center; animation: kuizzler-blink 4.5s infinite; }
.kuizzler-mood-nervous .kuizzler-m-face { color: var(--fun-3); }
.kuizzler-mood-idle .kuizzler-m-all { animation: kuizzler-bob 3s ease-in-out infinite; }
.kuizzler-mood-happy .kuizzler-m-all { animation: kuizzler-bounce .9s ease-in-out infinite; }
.kuizzler-mood-happy .kuizzler-m-arm-l { transform: rotate(40deg); }
.kuizzler-mood-happy .kuizzler-m-arm-r { transform: rotate(-40deg); }
.kuizzler-mood-thinking .kuizzler-m-all { animation: kuizzler-tilt 2.6s ease-in-out infinite; }
.kuizzler-mood-thinking .kuizzler-m-arm-r { transform: rotate(-95deg); }
.kuizzler-mood-nervous .kuizzler-m-all { animation: kuizzler-shake .3s linear infinite; }
.kuizzler-mood-celebrate .kuizzler-m-all { animation: kuizzler-jump .7s cubic-bezier(.3,.6,.4,1) infinite; }
.kuizzler-mood-celebrate .kuizzler-m-arm-l { transform: rotate(125deg); }
.kuizzler-mood-celebrate .kuizzler-m-arm-r { transform: rotate(-125deg); }
.kuizzler-mood-sad .kuizzler-m-all { animation: kuizzler-bob 3s ease-in-out infinite; }
.kuizzler-mood-sad .kuizzler-m-arm-l { transform: rotate(-12deg); }
.kuizzler-mood-sad .kuizzler-m-arm-r { transform: rotate(12deg); }
.kuizzler-mood-wow .kuizzler-m-arm-l { transform: rotate(70deg); }
.kuizzler-mood-wow .kuizzler-m-arm-r { transform: rotate(-70deg); }
@keyframes kuizzler-bob { 50% { transform: translateY(-5px); } }
@keyframes kuizzler-bounce { 40% { transform: translateY(-10px); } }
@keyframes kuizzler-tilt { 0%, 100% { transform: rotate(-3deg); } 50% { transform: rotate(3deg); } }
@keyframes kuizzler-shake { 25% { transform: translateX(-2px); } 75% { transform: translateX(2px); } }
@keyframes kuizzler-jump { 45% { transform: translateY(-20px); } }
@keyframes kuizzler-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }
`;

function svg(mood: Mood): string {
  return `
<svg viewBox="0 0 140 185" aria-hidden="true">
  <g class="kuizzler-m-all">
    <g class="kuizzler-m-arm-l"><path class="kuizzler-m-arm" d="M30 112 Q18 120 14 134" fill="none" stroke-width="7" stroke-linecap="round"/><circle class="kuizzler-m-hand" cx="14" cy="136" r="7"/></g>
    <g class="kuizzler-m-arm-r"><path class="kuizzler-m-arm" d="M110 112 Q122 120 126 134" fill="none" stroke-width="7" stroke-linecap="round"/><circle class="kuizzler-m-hand" cx="126" cy="136" r="7"/></g>
    <rect class="kuizzler-m-dark" x="34" y="162" width="22" height="13" rx="5"/>
    <rect class="kuizzler-m-dark" x="84" y="162" width="22" height="13" rx="5"/>
    <path class="kuizzler-m-body" d="M28 22 Q28 8 42 8 H98 Q112 8 112 22 V160 Q112 168 104 168 H36 Q28 168 28 160 Z"/>
    <rect class="kuizzler-m-marquee" x="36" y="12" width="68" height="18" rx="7"/>
    <text class="kuizzler-m-label" x="70" y="25.5" text-anchor="middle">KUIZZ</text>
    <rect class="kuizzler-m-dark" x="25" y="34" width="90" height="68" rx="13"/>
    <rect class="kuizzler-m-screen" x="31" y="39" width="78" height="58" rx="10"/>
    <g class="kuizzler-m-face">${FACES[mood]}</g>
    <path class="kuizzler-m-panel" d="M20 108 H120 L113 128 H27 Z"/>
    <line class="kuizzler-m-stick" x1="50" y1="117" x2="50" y2="101" stroke-width="4" stroke-linecap="round"/>
    <circle class="kuizzler-m-ball" cx="50" cy="100" r="6.5"/>
    <circle class="kuizzler-m-b1" cx="80" cy="118" r="5"/><circle class="kuizzler-m-b2" cx="94" cy="115" r="5"/>
    <rect class="kuizzler-m-dark" x="58" y="140" width="24" height="12" rx="3"/>
  </g>
</svg>`;
}

/** Maskottchen-Element erzeugen */
export function mascot(mood: Mood, size = 96): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `kuizzler-mascot kuizzler-mood-${mood}`;
  el.dataset.mood = mood;
  el.style.setProperty("--kz-size", `${size}px`);
  el.innerHTML = svg(mood);
  return el;
}

/** Stimmung wechseln (ohne das Element neu zu bauen) */
export function setMood(el: HTMLElement | null, mood: Mood): void {
  if (!el || el.dataset.mood === mood) return;
  el.classList.remove(`kuizzler-mood-${el.dataset.mood}`);
  el.classList.add(`kuizzler-mood-${mood}`);
  el.dataset.mood = mood;
  el.innerHTML = svg(mood);
}
