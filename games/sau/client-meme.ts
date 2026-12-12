/**
 * „Unter aller Sau“ – Darstellung der Karten: Fragekarte (schwarz), Antwortkarte (weiß),
 * Meme mit Bildunterschrift. Nur DOM, keine Spiellogik.
 *
 * Farben: Die Karten sind bewusst „Schwarz auf Weiß“ bzw. „Weiß auf Schwarz“ (wie gedruckte
 * Spielkarten) und die Meme-Schrift weiß mit schwarzem Rand (wie jedes Meme) – das ist
 * Bildinhalt, kein UI. Deshalb hier die Farbwörter black/white statt Variablen.
 */
import { h } from "../../client/dom";
import { BLANK, memeUrl } from "../../shared/kiste";
import type { Answer, Played, Question } from "./rules";

export const MEME_CSS = `
.sau-qcard { position: relative; border-radius: var(--radius-lg); padding: var(--space-4) var(--space-4) var(--space-5);
  background: color-mix(in srgb, black 90%, var(--fun-6)); color: white; box-shadow: var(--shadow);
  font-weight: 800; font-size: clamp(1.1rem, 5vw, 1.35rem); line-height: 1.35; overflow-wrap: anywhere; }
.sau-qcard::after { content: "🐷 Unter aller Sau"; position: absolute; right: var(--space-3); bottom: var(--space-2);
  font-size: .65rem; font-weight: 700; letter-spacing: .06em; opacity: .55; }
.sau-blank { display: inline-block; min-width: 4.5em; border-bottom: 3px solid currentColor; margin: 0 .1em; opacity: .7; }
.sau-fill { color: var(--fun-3); text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 3px; }
.sau-fill.joker { color: var(--fun-2); }
.sau-under { display: grid; gap: var(--space-2); margin-top: var(--space-3); }
.sau-under .sau-fill { display: block; font-size: 1.05em; }
.sau-qcard .sau-memeimg { margin-top: var(--space-3); }

.sau-meme { position: relative; border-radius: var(--radius-lg); overflow: hidden; background: black; box-shadow: var(--shadow);
  display: grid; place-items: center; min-height: 140px; }
.sau-meme img { display: block; width: 100%; max-height: 62dvh; object-fit: contain; }
.sau-cap { position: absolute; left: 4%; right: 4%; bottom: 4%; text-align: center; color: white; text-transform: uppercase;
  font-family: Impact, "Anton", "Arial Black", "Helvetica Neue", var(--font); font-weight: 900;
  font-size: clamp(1.05rem, 6.2vw, 2rem); line-height: 1.08; letter-spacing: .01em; overflow-wrap: anywhere;
  text-shadow: 2px 2px 0 black, -2px 2px 0 black, 2px -2px 0 black, -2px -2px 0 black, 0 2px 0 black, 2px 0 0 black,
    0 -2px 0 black, -2px 0 0 black, 0 0 10px black; }
.sau-cap.empty { opacity: .55; }

.sau-memeimg { border-radius: var(--radius); overflow: hidden; background: black; }
.sau-memeimg img { display: block; width: 100%; max-height: 46dvh; object-fit: contain; }
.sau-missing { display: grid; place-items: center; min-height: 100px; color: white; opacity: .7; font-size: .9rem; padding: var(--space-3); }

.sau-acard { position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: var(--space-2);
  min-height: 112px; padding: var(--space-3); border-radius: var(--radius); background: white; color: black;
  border: 2px solid color-mix(in srgb, black 12%, white); box-shadow: var(--shadow); text-align: left;
  font: inherit; font-weight: 750; font-size: .98rem; line-height: 1.25; overflow-wrap: break-word; hyphens: auto; }
.sau-acard small { font-size: .62rem; font-weight: 700; opacity: .45; letter-spacing: .05em; }
.sau-acard.meme { padding: 0; overflow: hidden; background: black; min-height: 112px; justify-content: center; }
.sau-acard.meme img { width: 100%; height: 100%; max-height: 180px; object-fit: cover; display: block; }
.sau-acard.cap { background: color-mix(in srgb, var(--fun-3) 45%, white); border-color: var(--fun-3); }
.sau-acard.joker { background: color-mix(in srgb, var(--fun-3) 30%, white); border-style: dashed; border-color: var(--fun-2); }
`;

/** Meme-Bild; fehlt es (Imgflip weg, gelöscht), erscheint ein Platzhalter statt eines kaputten Bildes. */
export function memeImg(ref: string, alt = "Meme"): HTMLElement {
  const wrap = h("div", { class: "sau-memeimg" });
  const img = h("img", { src: memeUrl(ref), alt, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => wrap.replaceChildren(h("div", { class: "sau-missing" }, "🖼️ Bild nicht gefunden")));
  wrap.append(img);
  return wrap;
}

const cleanEnd = (t: string) => t.replace(/[.!]+$/, "");

function fillSpan(p: Played): HTMLElement {
  if ("meme" in p) return h("span", { class: "sau-fill" }, "⬇️ Bild");
  return h("span", { class: `sau-fill${p.joker ? " joker" : ""}` }, cleanEnd(p.text));
}

/** Fragekarte, optional mit eingesetzten Antworten. */
export function questionEl(q: Question, filled: Played[] | null = null): HTMLElement {
  if ("meme" in q) {
    const el = h("div", { class: "sau-meme" });
    const img = memeImg(q.meme);
    img.classList.remove("sau-memeimg");
    el.append(img);
    const cap = filled?.[0];
    el.append(
      cap && !("meme" in cap)
        ? h("div", { class: "sau-cap" }, cap.text)
        : h("div", { class: "sau-cap empty" }, "Deine Antwort hier"),
    );
    return el;
  }
  const card = h("div", { class: "sau-qcard" });
  const parts = q.text.split(BLANK);
  card.append(parts[0]);
  for (let i = 1; i < parts.length; i++) {
    const p = filled?.[i - 1];
    card.append(p ? fillSpan(p) : h("span", { class: "sau-blank" }), parts[i]);
  }
  if (q.blanks === 0 && filled?.length) {
    card.append(h("div", { class: "sau-under" }, filled.filter((p) => !("meme" in p)).map(fillSpan)));
  }
  for (const p of filled ?? []) if ("meme" in p) card.append(memeImg(p.meme));
  return card;
}

/** Inhalt einer Antwortkarte (für Hand und Listen). */
export function answerEl(card: Answer | Played, tag = "Unter aller Sau"): HTMLElement {
  if ("meme" in card) {
    const el = h("div", { class: "sau-acard meme" });
    const img = h("img", { src: memeUrl(card.meme), alt: "Meme", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => el.replaceChildren(h("div", { class: "sau-missing" }, "🖼️ Bild fehlt")));
    el.append(img);
    return el;
  }
  if ("joker" in card && !("text" in card)) {
    return h("div", { class: "sau-acard joker" }, h("span", null, "✍️ Joker – schreib selbst was Schlimmes"), h("small", null, tag));
  }
  const cap = "cap" in card && !!card.cap;
  return h(
    "div",
    { class: `sau-acard${"joker" in card && card.joker ? " joker" : ""}${cap ? " cap" : ""}` },
    h("span", null, card.text),
    h("small", null, cap ? "🖼️ Bildunterschrift" : tag),
  );
}
