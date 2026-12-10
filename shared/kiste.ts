/**
 * Meme-Kiste – EINE gemeinsame, dauerhafte Sammlung für alle mit Konto:
 * hochgeladene Meme-Bilder und eigene Karten (Fragen/Antworten) für „Unter aller Sau“.
 *
 * Gespeichert im Directory (Tabellen kiste_memes / kiste_cards, Schema v5).
 * Diese Datei ist rein (kein DOM, keine Cloudflare-APIs) und wird von Worker,
 * Spiel-Logik und Frontend genutzt.
 *
 * Meme-Verweise („MemeRef“) – so stehen Bilder im Spielzustand, nie als Bilddaten:
 *   "k:<id>"         → Bild aus der Kiste:   GET /api/kiste/meme/<id>
 *   "i:<datei>"      → Imgflip-Vorlage:      https://i.imgflip.com/<datei>  (vom Browser direkt geladen)
 */

/** Größte erlaubte Bild-Daten-URL beim Hochladen (Zeichen, ≈ 150 KB Bild) */
export const MEME_MAX_CHARS = 200_000;
/** Längste Kante, auf die der Browser vor dem Hochladen verkleinert */
export const MEME_MAX_EDGE = 720;
/** Obergrenzen der Kiste (Schutz des Speichers) */
export const KISTE_MAX_MEMES = 3000;
export const KISTE_MAX_CARDS = 5000;
export const CARD_MAX_LEN = 140;
export const MEME_TITLE_MAX = 60;

/** Lücke in Fragekarten */
export const BLANK = "___";

export type CardKind = "q" | "a";

export interface KisteMeme {
  id: string;
  title: string;
  by: string;
  at: number;
}
export interface KisteCard {
  id: string;
  kind: CardKind;
  text: string;
  by: string;
  at: number;
}
export interface KisteList {
  memes: KisteMeme[];
  cards: KisteCard[];
}
/** Eine Imgflip-Vorlage (GET /api/kiste/imgflip) */
export interface ImgflipMeme {
  ref: string;
  name: string;
}

const KISTE_ID = /^[A-Za-z0-9]{8,16}$/;
const IMGFLIP_FILE = /^[A-Za-z0-9]{2,16}\.(?:jpg|jpeg|png|gif)$/;

export function isKisteId(id: unknown): id is string {
  return typeof id === "string" && KISTE_ID.test(id);
}

/** Ist das ein gültiger Meme-Verweis ("k:<id>" oder "i:<datei>")? */
export function isMemeRef(ref: unknown): ref is string {
  if (typeof ref !== "string") return false;
  if (ref.startsWith("k:")) return KISTE_ID.test(ref.slice(2));
  if (ref.startsWith("i:")) return IMGFLIP_FILE.test(ref.slice(2));
  return false;
}

/** URL eines Meme-Verweises (für <img src>) */
export function memeUrl(ref: string): string {
  if (ref.startsWith("i:")) return `https://i.imgflip.com/${ref.slice(2)}`;
  return `/api/kiste/meme/${ref.slice(2)}`;
}

/** Imgflip-URL → Verweis (oder null, wenn die URL nicht passt) */
export function imgflipRef(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const m = /^https:\/\/i\.imgflip\.com\/([A-Za-z0-9]{2,16}\.(?:jpg|jpeg|png|gif))$/.exec(url);
  return m ? `i:${m[1]}` : null;
}

/** Text einer Karte säubern: Steuerzeichen raus, Leerraum zusammenfassen, Länge begrenzen. */
export function cleanCardText(raw: unknown, max = CARD_MAX_LEN): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/_{3,}/g, BLANK)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Wie viele Lücken hat eine Frage? (0 = Antwort kommt hinten dran; max. 2) */
export function blanksOf(text: string): number {
  return text.split(BLANK).length - 1;
}

/** Fehlertext für eine neue Karte oder null */
export function cardError(kind: unknown, text: string): string | null {
  if (kind !== "q" && kind !== "a") return "Unbekannte Kartenart";
  if (text.length < 2) return "Karte ist zu kurz";
  if (kind === "q" && blanksOf(text) > 2) return "Höchstens 2 Lücken (___) pro Frage";
  if (kind === "a" && text.includes(BLANK)) return "Antworten haben keine Lücken";
  return null;
}

// ------------------------------------------------------------------ Bild-Prüfung

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeHead(b64: string, bytes: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < b64.length && out.length < bytes; i += 4) {
    const n =
      (B64.indexOf(b64[i]) << 18) |
      (B64.indexOf(b64[i + 1]) << 12) |
      ((B64.indexOf(b64[i + 2]) & 63) << 6) |
      (B64.indexOf(b64[i + 3]) & 63);
    out.push((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  return out.slice(0, bytes);
}

/**
 * Prüft ein hochgeladenes Meme (Daten-URL). Rückgabe: Fehlertext oder null.
 * Erlaubt: JPEG, PNG, WebP – geprüft am Typ UND an den ersten Bytes.
 */
export function memeImageError(data: unknown): string | null {
  if (typeof data !== "string") return "Kein Bild";
  if (data.length > MEME_MAX_CHARS) return "Bild ist zu groß";
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!m) return "Ungültiges Bildformat";
  const b64 = m[2];
  if (b64.length % 4 !== 0 || b64.length < 64) return "Ungültiges Bild";
  const b = decodeHead(b64, 12);
  const ok =
    m[1] === "jpeg"
      ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      : m[1] === "png"
        ? b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
        : String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  return ok ? null : "Bildinhalt passt nicht zum Format";
}
