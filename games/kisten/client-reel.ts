/**
 * „Kistenrausch“ – die Walze.
 *
 * Ein Streifen aus ~60 Karten läuft per requestAnimationFrame (nur transform) und bremst
 * mit einer langen Ease-out-Kurve genau auf dem Drop ab – nicht exakt mittig, sondern mit
 * zufälligem Versatz innerhalb der Karte (wie im Vorbild, macht es spannender).
 * Die Füllkarten sind Deko: fest aus der Drop-Nummer gewürfelt (gleich nach Neuladen),
 * seltene Karten etwas häufiger als in Wahrheit, damit öfter etwas Schönes vorbeizieht.
 * Mythisch-Drops erscheinen in der Walze als goldene „★“-Karte und werden erst danach enthüllt,
 * ◆ Trumpf als regenbogenfarbene „◆“-Karte.
 */
import { h } from "../../client/dom";
import { previewUrl } from "./client-art";
import type { Sfx } from "./client-sound";
import { RARITIES, TRUMP_RARITY, caseContents, skinById, type Drop, type Skin } from "./items";

export const REEL_CARDS = 60;
export const WIN_INDEX = 52;
/** Gewichte der Füllkarten (Deko) */
const FILLER = [0.6, 0.23, 0.1, 0.05, 0.02];

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lange, weiche Bremsung */
const ease = (t: number) => 1 - Math.pow(1 - t, 4.2);

export function cardEl(skin: Skin, mystery: boolean, small = false): HTMLElement {
  const el = h("div", {
    class: `kisten-card${small ? " kisten-card-sm" : ""}${mystery ? " kisten-mystery" : ""}${skin.rarity === TRUMP_RARITY ? " kisten-card-trump" : ""}`,
    style: `--rc:${RARITIES[skin.rarity].css}`,
  });
  if (skin.rarity === TRUMP_RARITY && !mystery) el.append(h("span", { class: "kisten-trump-ring" }), h("span", { class: "kisten-trump-core" }));
  if (mystery) el.append(h("span", { class: "kisten-star" }, skin.rarity === TRUMP_RARITY ? "◆" : "★"));
  else el.append(h("img", { src: previewUrl(skin), alt: "", draggable: "false", decoding: "async" }));
  return el;
}

export interface ReelOptions {
  drop: Drop;
  /** Start der Drehung in performance.now()-Zeit */
  startPerf: number;
  duration: number;
  small?: boolean;
  sfx?: Sfx | null;
  /** Wird genau einmal gerufen, wenn die Walze steht. `late` = war schon vorbei (kein Jubel). */
  onDone?: (late: boolean) => void;
}

export class Reel {
  readonly el: HTMLElement;
  readonly drop: Drop;
  private strip: HTMLElement;
  private cards: HTMLElement[] = [];
  private gold: boolean[] = [];
  private raf = 0;
  private startPerf: number;
  private duration: number;
  private offsetFrac: number;
  private lastIdx = -1;
  private done = false;
  private sfx: Sfx | null;
  private onDone?: (late: boolean) => void;

  constructor(opt: ReelOptions) {
    this.drop = opt.drop;
    this.startPerf = opt.startPerf;
    this.duration = opt.duration;
    this.sfx = opt.sfx ?? null;
    this.onDone = opt.onDone;
    const small = !!opt.small;

    const winSkin = skinById(opt.drop.skin)!;
    const tiers = caseContents(opt.drop.case);
    const r = rng(opt.drop.id * 7919 + opt.drop.seed);
    this.strip = h("div", { class: "kisten-strip" });
    for (let i = 0; i < REEL_CARDS; i++) {
      let skin: Skin;
      if (i === WIN_INDEX) skin = winSkin;
      else {
        let x = r();
        let rar = 0;
        for (let k = 0; k < FILLER.length; k++) {
          if (x < FILLER[k]) {
            rar = k;
            break;
          }
          x -= FILLER[k];
        }
        const pool = tiers[rar];
        skin = pool[Math.floor(r() * pool.length)];
      }
      const isGold = skin.rarity >= 4;
      const card = cardEl(skin, isGold, small);
      this.cards.push(card);
      this.gold.push(isGold);
      this.strip.append(card);
    }
    // Nicht genau mittig stehen bleiben: ±40 % der Kartenbreite
    this.offsetFrac = (r() - 0.5) * 0.8;

    this.el = h(
      "div",
      { class: `kisten-reel${small ? " kisten-reel-sm" : ""}` },
      this.strip,
      h("div", { class: "kisten-marker", "aria-hidden": "true" }),
    );
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Sofort ans Ende springen */
  skip(): void {
    if (this.done) return;
    this.startPerf = performance.now() - this.duration;
    // sofort ans Ende (nicht erst im nächsten Bild) → `finished` stimmt direkt danach
    cancelAnimationFrame(this.raf);
    this.frame();
  }

  get finished(): boolean {
    return this.done;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.onDone = undefined;
  }

  private frame = (): void => {
    const now = performance.now();
    const cw = this.cards[1]?.offsetLeft - this.cards[0]?.offsetLeft;
    const vw = this.el.clientWidth;
    if (!cw || !vw) {
      // noch nicht im DOM / unsichtbar → später nochmal; abgelaufene Walzen trotzdem beenden
      if (now >= this.startPerf + this.duration && !this.done) this.finish(now - (this.startPerf + this.duration) > 400);
      else this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const target = WIN_INDEX * cw + cw / 2 + this.offsetFrac * cw * 0.9 - vw / 2;
    const t = Math.min(1, Math.max(0, (now - this.startPerf) / this.duration));
    const x = target * ease(t);
    this.strip.style.transform = `translate3d(${-x.toFixed(1)}px,0,0)`;

    const idx = Math.floor((x + vw / 2) / cw);
    if (idx !== this.lastIdx) {
      if (this.lastIdx >= 0 && t > 0 && t < 1) {
        this.sfx?.tick(t);
        if (this.gold[idx]) this.sfx?.sparkle();
      }
      this.lastIdx = idx;
    }

    if (t >= 1) {
      this.finish(now - (this.startPerf + this.duration) > 400);
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private finish(late: boolean): void {
    if (this.done) return;
    this.done = true;
    const win = this.cards[WIN_INDEX];
    win.classList.add("kisten-win");
    // Mythisch: goldene Karte wird zum echten Messer
    if (this.gold[WIN_INDEX]) {
      const skin = skinById(this.drop.skin)!;
      const real = cardEl(skin, false, this.el.classList.contains("kisten-reel-sm"));
      real.classList.add("kisten-win");
      win.replaceWith(real);
      this.cards[WIN_INDEX] = real;
    }
    this.el.classList.add("kisten-reel-done");
    this.onDone?.(late);
    this.onDone = undefined;
  }
}
