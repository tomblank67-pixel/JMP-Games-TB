/**
 * „TomTelefono“ – Auflösung im Gruppenchat-Look (nur Browser):
 * Chat-Blasen, Daumenkino-Player, fliegende Reaktionen, Speichern als Bild.
 */
import { h } from "../../client/dom";
import type { Mode } from "./rules";
import type { PubAlbum, PubEntry } from "./server";

/** Klasse mit Spiel-Präfix; weitere Wörter sind Zustands-Modifier (z. B. "msg me" → "tomtelefono-msg me") */
const cls = (s: string) => `tomtelefono-${s}`;
const css = (s: string) => s.replace(/\.T-/g, ".tomtelefono-");

export const SHOW_CSS = css(`
/* ---------- Telefon / Chat */
.T-phone { border-radius: 28px; overflow: hidden; background: var(--bg); border: 3px solid var(--border);
  box-shadow: var(--shadow); display: grid; }
.T-phone-head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3) var(--space-4);
  background: var(--accent); color: var(--on-accent); }
.T-phone-head .T-ava { box-shadow: 0 0 0 2px color-mix(in srgb, var(--on-accent) 70%, transparent); }
.T-phone-title { flex: 1; min-width: 0; display: grid; line-height: 1.2; }
.T-phone-title strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 1.05rem; }
.T-phone-title span { font-size: .8rem; opacity: .85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.T-phone-icons { font-size: 1.15rem; letter-spacing: .3em; opacity: .9; }
.T-chat { display: grid; gap: var(--space-3); padding: var(--space-4) var(--space-3) var(--space-5);
  background:
    radial-gradient(circle at 20% 10%, color-mix(in srgb, var(--fun-5) 10%, transparent) 0 18%, transparent 19%),
    radial-gradient(circle at 85% 40%, color-mix(in srgb, var(--fun-6) 9%, transparent) 0 14%, transparent 15%),
    radial-gradient(circle at 30% 80%, color-mix(in srgb, var(--fun-4) 9%, transparent) 0 16%, transparent 17%),
    var(--bg); }
.T-day { justify-self: center; font-size: .75rem; font-weight: 700; color: var(--muted); padding: 2px var(--space-3);
  border-radius: 999px; background: var(--surface); box-shadow: var(--shadow); }

.T-msg { display: flex; align-items: flex-end; gap: var(--space-2); max-width: 100%; }
.T-msg.me { flex-direction: row-reverse; }
.T-ava { flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
  font-size: 1.25rem; line-height: 1; background: color-mix(in srgb, var(--c) 35%, var(--surface)); }
.T-bubble { position: relative; min-width: 0; max-width: min(82%, 26rem); padding: var(--space-2) var(--space-3);
  border-radius: 18px 18px 18px 6px; background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
.T-msg.me .T-bubble { border-radius: 18px 18px 6px 18px;
  background: color-mix(in srgb, var(--success) 22%, var(--surface)); }
.T-who { display: block; font-size: .78rem; font-weight: 800; color: color-mix(in srgb, var(--c) 75%, var(--text)); }
.T-text { font-size: 1.12rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.T-text.first::before { content: "„"; } .T-text.first::after { content: "“"; }
.T-meta { display: flex; justify-content: flex-end; gap: var(--space-2); font-size: .7rem; color: var(--muted); margin-top: 2px; }
.T-meta .T-ticks { color: var(--fun-5); font-weight: 800; }
.T-bubble.pic { padding: 6px; width: min(82%, 26rem); }
.T-bubble.pic .T-who { padding: 0 var(--space-2) 4px; }
.T-pic { position: relative; display: block; width: 100%; aspect-ratio: 4 / 3; border-radius: 14px; overflow: hidden;
  background: #fff; }
.T-pic img { width: 100%; height: 100%; object-fit: contain; display: block; }
.T-pic .T-save { position: absolute; right: 6px; bottom: 6px; width: 40px; height: 40px; border-radius: 50%;
  border: 0; background: color-mix(in srgb, var(--surface) 88%, transparent); box-shadow: var(--shadow);
  font-size: 1.1rem; cursor: pointer; touch-action: manipulation; }
.T-empty { display: grid; place-items: center; aspect-ratio: 4 / 3; border-radius: 14px; background: var(--surface-2);
  color: var(--muted); font-weight: 700; text-align: center; padding: var(--space-3); }
.T-tag { display: inline-block; margin-left: var(--space-1); font-size: .7rem; font-weight: 700; color: var(--muted); }

.T-typing { display: inline-flex; align-items: center; gap: 5px; }
.T-typing i { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); animation: tomtelefono-blink 1.2s infinite; }
.T-typing i:nth-child(2) { animation-delay: .2s; } .T-typing i:nth-child(3) { animation-delay: .4s; }
.T-typing small { margin-left: var(--space-2); color: var(--muted); font-size: .8rem; }
@keyframes tomtelefono-blink { 0%, 60%, 100% { opacity: .25; transform: translateY(0); } 30% { opacity: 1; transform: translateY(-3px); } }

.T-msg.pop { animation: tomtelefono-pop .5s cubic-bezier(.2, 1.4, .4, 1) both; }
.T-msg.me.pop { animation-name: tomtelefono-pop-me; }
@keyframes tomtelefono-pop { from { opacity: 0; transform: translate(-24px, 18px) scale(.85); } to { opacity: 1; transform: none; } }
@keyframes tomtelefono-pop-me { from { opacity: 0; transform: translate(24px, 18px) scale(.85); } to { opacity: 1; transform: none; } }

/* ---------- Daumenkino */
.T-flip { display: grid; gap: var(--space-2); }
.T-flip-stage { position: relative; aspect-ratio: 4 / 3; border-radius: 14px; overflow: hidden; background: #fff; }
.T-flip-stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; }
.T-flip-stage img.on { opacity: 1; }
.T-flip-bar { display: flex; align-items: center; gap: var(--space-2); }
.T-flip-bar .btn { min-height: 40px; padding: 0 var(--space-3); }
.T-flip-dots { flex: 1; display: flex; gap: 3px; }
.T-flip-dots i { flex: 1; height: 5px; border-radius: 3px; background: var(--border); }
.T-flip-dots i.on { background: var(--accent); }
.T-flip-by { font-size: .78rem; color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- Reaktionen */
.T-fly { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 60; }
.T-fly span { position: absolute; bottom: -3rem; font-size: 2.4rem; will-change: transform, opacity;
  animation: tomtelefono-fly 2.6s ease-out forwards; }
@keyframes tomtelefono-fly {
  0% { transform: translate(0, 0) scale(.6) rotate(0); opacity: 0; }
  12% { opacity: 1; transform: translate(calc(var(--dx) * .2), -12vh) scale(1.15) rotate(calc(var(--rot) * .3)); }
  100% { transform: translate(var(--dx), -85vh) scale(.9) rotate(var(--rot)); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .T-msg.pop, .T-msg.me.pop { animation: none; }
  .T-typing i { animation: none; opacity: .6; }
  .T-fly span { animation: tomtelefono-fade 1.4s ease-out forwards; bottom: 18vh; }
}
@keyframes tomtelefono-fade { 0% { opacity: 0; } 20% { opacity: 1; } 100% { opacity: 0; } }
`);

export interface ChatOptions {
  you: string;
  mode: Mode;
  name(id: string): string;
  avatar(id: string): string;
  color(id: string): string;
  assetUrl(key: string): string;
  /** Einträge ab diesem Index bekommen eine Einblend-Animation */
  animateFrom: number;
  /** „… tippt“-Blase am Ende */
  typing: { by: string; kind: "text" | "draw" } | null;
  /** Speichern-Knopf an Bildern */
  onSave?: (key: string, by: string) => void;
  steps: number;
}

function avatarEl(id: string, o: ChatOptions): HTMLElement {
  return h("span", { class: cls("ava"), style: `--c:${o.color(id)}`, "aria-hidden": "true" }, o.avatar(id));
}

function picture(key: string, by: string, o: ChatOptions): HTMLElement {
  return h(
    "div",
    { class: cls("pic") },
    h("img", { src: o.assetUrl(key), alt: `Zeichnung von ${o.name(by)}`, loading: "lazy", decoding: "async" }),
    o.onSave
      ? h("button", { class: cls("save"), type: "button", "aria-label": "Bild speichern", onclick: () => o.onSave!(key, by) }, "💾")
      : null,
  );
}

function bubbleFor(e: PubEntry, i: number, o: ChatOptions): HTMLElement {
  const me = e.by === o.you;
  const who = h(
    "span",
    { class: cls("who"), style: `--c:${o.color(e.by)}` },
    me ? "Du" : o.name(e.by),
    e.auto ? h("span", { class: cls("tag") }, e.kind === "text" ? "🎲 Zufalls-Idee" : "⏸ hängt nach") : null,
  );
  let body: HTMLElement;
  if (e.kind === "text") {
    body = e.missing
      ? h("div", { class: cls("text") }, "🤐 … (hat nichts geschrieben)")
      : h("div", { class: cls(i === 0 ? "text first" : "text") }, e.text);
  } else {
    body = e.img ? picture(e.img, e.by, o) : h("div", { class: cls("empty") }, "🫥 Hier wurde nichts gemalt");
  }
  const meta = h(
    "div",
    { class: cls("meta") },
    h("span", null, i === 0 ? "Start" : e.kind === "draw" ? `🎨 Bild ${Math.ceil(i / (o.mode === "daumenkino" ? 1 : 2))}` : `💬 Deutung`),
    me ? h("span", { class: cls("ticks") }, "✓✓") : null,
  );
  return h(
    "div",
    { class: cls(`msg${me ? " me" : ""}${i >= o.animateFrom ? " pop" : ""}`) },
    avatarEl(e.by, o),
    h("div", { class: cls(`bubble${e.kind === "draw" ? " pic" : ""}`) }, who, body, meta),
  );
}

function typingBubble(t: { by: string; kind: "text" | "draw" }, o: ChatOptions): HTMLElement {
  return h(
    "div",
    { class: cls(`msg${t.by === o.you ? " me" : ""}`) },
    avatarEl(t.by, o),
    h(
      "div",
      { class: cls("bubble") },
      h(
        "span",
        { class: cls("typing"), "aria-label": "schreibt …" },
        h("i"),
        h("i"),
        h("i"),
        h("small", null, `${t.by === o.you ? "Du" : o.name(t.by)} ${t.kind === "draw" ? "malt" : "schreibt"} …`),
      ),
    ),
  );
}

/** Kompletter „Telefon“-Chat eines Albums */
export function renderChat(album: PubAlbum, o: ChatOptions, flip: Flipbook | null): HTMLElement {
  const head = h(
    "div",
    { class: cls("phone-head") },
    avatarEl(album.owner, o),
    h(
      "div",
      { class: cls("phone-title") },
      h("strong", null, album.owner === o.you ? "Dein Album" : `Album von ${o.name(album.owner)}`),
      h("span", null, o.mode === "daumenkino" ? "🎞️ Daumenkino · TomTelefono" : "📞 Gruppenchat · TomTelefono"),
    ),
    h("span", { class: cls("phone-icons"), "aria-hidden": "true" }, "📹📞"),
  );
  const chat = h("div", { class: cls("chat") }, h("span", { class: cls("day") }, "HEUTE"));
  if (o.mode === "daumenkino") {
    const [title, ...frames] = album.entries;
    if (title) chat.append(bubbleFor(title, 0, o));
    if (frames.length && flip) {
      const by = frames.map((f) => f.by);
      chat.append(
        h(
          "div",
          { class: cls(`msg${1 >= o.animateFrom ? " pop" : ""}`) },
          h("span", { class: cls("ava"), style: "--c:var(--fun-3)", "aria-hidden": "true" }, "🎞️"),
          h(
            "div",
            { class: cls("bubble pic") },
            h("span", { class: cls("who"), style: "--c:var(--fun-6)" }, `Trickfilm · ${frames.length} Bilder`),
            flip.mount(frames, by),
          ),
        ),
      );
    }
  } else {
    album.entries.forEach((e, i) => chat.append(bubbleFor(e, i, o)));
  }
  if (o.typing) chat.append(typingBubble(o.typing, o));
  return h("div", { class: cls("phone") }, head, chat);
}

// ------------------------------------------------------------------ Daumenkino

export interface Flipbook {
  mount(frames: PubEntry[], by: string[]): HTMLElement;
  stop(): void;
}

export function createFlipbook(o: Pick<ChatOptions, "assetUrl" | "name">): Flipbook {
  let timer: number | undefined;
  return {
    mount(frames, by) {
      clearInterval(timer);
      const stage = h("div", { class: cls("flip-stage") });
      const dots = h("div", { class: cls("flip-dots") });
      const label = h("span", { class: cls("flip-by") });
      const imgs = frames.map((f) => {
        const img = h("img", { alt: "", decoding: "async" });
        if (f.img) img.src = o.assetUrl(f.img);
        stage.append(img);
        dots.append(h("i"));
        return img;
      });
      let i = 0;
      let playing = true;
      let speed = 1;
      const show = () => {
        // leere Bilder überspringen (zeigt das vorige weiter)
        let k = i;
        while (k > 0 && !frames[k].img) k--;
        imgs.forEach((img, j) => img.classList.toggle("on", j === k));
        [...dots.children].forEach((d, j) => d.classList.toggle("on", j <= i));
        label.textContent = `${i + 1}/${frames.length} · ${o.name(by[i])}`;
      };
      const tick = () => {
        i = (i + 1) % frames.length;
        show();
      };
      const start = () => {
        clearInterval(timer);
        timer = window.setInterval(tick, [420, 260, 140][speed]);
      };
      const playBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-label": "Pause" }, "⏸️");
      playBtn.addEventListener("click", () => {
        playing = !playing;
        playBtn.textContent = playing ? "⏸️" : "▶️";
        if (playing) start();
        else clearInterval(timer);
      });
      const speedBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-label": "Tempo" }, "🐢");
      speedBtn.addEventListener("click", () => {
        speed = (speed + 1) % 3;
        speedBtn.textContent = ["🐌", "🐢", "🐇"][speed];
        if (playing) start();
      });
      speedBtn.textContent = "🐢";
      stage.addEventListener("click", () => {
        // Antippen: Bild für Bild weiter (pausiert)
        playing = false;
        playBtn.textContent = "▶️";
        clearInterval(timer);
        tick();
      });
      show();
      start();
      return h("div", { class: cls("flip") }, stage, h("div", { class: cls("flip-bar") }, playBtn, speedBtn, dots, label));
    },
    stop() {
      clearInterval(timer);
    },
  };
}

// ------------------------------------------------------------------ Reaktionen

let flyLayer: HTMLElement | null = null;

/** Emoji über den Bildschirm fliegen lassen */
export function flyEmoji(emoji: string): void {
  if (!flyLayer || !flyLayer.isConnected) {
    flyLayer = h("div", { class: cls("fly"), "aria-hidden": "true" });
    document.body.append(flyLayer);
  }
  if (flyLayer.childElementCount > 40) return;
  const el = h(
    "span",
    {
      style:
        `left:${8 + Math.random() * 80}%;--dx:${Math.round((Math.random() - 0.5) * 120)}px;` +
        `--rot:${Math.round((Math.random() - 0.5) * 70)}deg;animation-duration:${2.2 + Math.random() * 1.2}s`,
    },
    emoji,
  );
  flyLayer.append(el);
  el.addEventListener("animationend", () => el.remove());
  setTimeout(() => el.remove(), 4000);
}

export function removeFlyLayer(): void {
  flyLayer?.remove();
  flyLayer = null;
}

// ------------------------------------------------------------------ Speichern

/** Datei speichern: Teilen-Menü (Handy: „Bild sichern“), sonst Download */
export async function saveFile(blob: Blob, filename: string): Promise<void> {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ files: [file], title: "TomTelefono" });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > width && line) {
      lines.push(line);
      line = word;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Ganzes Album als hohes Chat-Bild (PNG) zeichnen – Farben aus den Design-Variablen */
export async function albumImage(album: PubAlbum, o: ChatOptions): Promise<Blob | null> {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || "#888";
  const font = css.getPropertyValue("--font").trim() || "system-ui, sans-serif";
  const W = 720;
  const PAD = 28;
  const BW = 470; // Blasenbreite
  const imgs = await Promise.all(album.entries.map((e) => (e.img ? loadImg(o.assetUrl(e.img)) : Promise.resolve(null))));

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `600 26px ${font}`;
  const blocks = album.entries.map((e, i) => {
    if (e.kind === "text") {
      const t = e.missing ? "🤐 … (hat nichts geschrieben)" : i === 0 ? `„${e.text}“` : e.text;
      const lines = wrap(measure, t, BW - 40);
      return { e, lines, hgt: 52 + lines.length * 34 };
    }
    return { e, lines: [] as string[], hgt: 44 + ((BW - 16) * 3) / 4 + 12 };
  });
  const H = 120 + blocks.reduce((s, b) => s + b.hgt + 22, 0) + 70;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = v("--bg");
  g.fillRect(0, 0, W, H);
  // Kopf
  g.fillStyle = v("--accent");
  g.fillRect(0, 0, W, 96);
  g.fillStyle = v("--on-accent");
  g.font = `800 32px ${font}`;
  g.fillText(`📞 ${album.owner === o.you ? "Mein Album" : `Album von ${o.name(album.owner)}`}`, PAD, 48);
  g.font = `500 20px ${font}`;
  g.fillText(o.mode === "daumenkino" ? "TomTelefono · Daumenkino" : "TomTelefono · Stille Post mit Bildern", PAD, 78);

  let y = 120;
  blocks.forEach((b, i) => {
    const me = b.e.by === o.you;
    const x = me ? W - PAD - BW : PAD + 56;
    // Avatar
    g.font = `34px ${font}`;
    g.fillText(o.avatar(b.e.by), me ? W - PAD - BW - 50 : PAD, y + b.hgt - 6);
    // Blase
    g.fillStyle = me ? v("--surface-2") : v("--surface");
    roundRect(g, x, y, BW, b.hgt, 22);
    g.fill();
    g.fillStyle = v("--muted");
    g.font = `800 19px ${font}`;
    g.fillText(me ? "Du" : o.name(b.e.by), x + 18, y + 30);
    if (b.e.kind === "text") {
      g.fillStyle = v("--text");
      g.font = `600 26px ${font}`;
      b.lines.forEach((l, j) => g.fillText(l, x + 18, y + 66 + j * 34));
    } else {
      const ix = x + 8;
      const iy = y + 40;
      const iw = BW - 16;
      const ih = (iw * 3) / 4;
      g.save();
      roundRect(g, ix, iy, iw, ih, 16);
      g.clip();
      g.fillStyle = "#fff";
      g.fillRect(ix, iy, iw, ih);
      const img = imgs[i];
      if (img) g.drawImage(img, ix, iy, iw, ih);
      else {
        g.fillStyle = v("--muted");
        g.font = `700 24px ${font}`;
        g.fillText("🫥 Hier wurde nichts gemalt", ix + 24, iy + ih / 2);
      }
      g.restore();
    }
    y += b.hgt + 22;
  });
  g.fillStyle = v("--muted");
  g.font = `600 18px ${font}`;
  g.fillText("Gespielt mit MT Games 🎨", PAD, H - 28);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), "image/png"));
}
