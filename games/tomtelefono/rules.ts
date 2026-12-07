/**
 * „TomTelefono“ – reine Regel-Helfer, genutzt von Server UND Client.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */

export type Mode = "klassik" | "chaos" | "daumenkino";
export type Kind = "text" | "draw";

export const MODES: { id: Mode; icon: string; name: string; text: string }[] = [
  { id: "klassik", icon: "📞", name: "Klassik", text: "Abwechselnd Satz schreiben und Bild malen." },
  { id: "chaos", icon: "🌪️", name: "Chaos", text: "Nur 35 s zum Malen, verrückte Start-Ideen sind schon vorgegeben." },
  { id: "daumenkino", icon: "🎞️", name: "Daumenkino", text: "Jeder malt das nächste Bild weiter – am Ende läuft ein Trickfilm." },
];

/** Wählbare Zeichenzeiten in Sekunden (0 = unbegrenzt) */
export const DRAW_TIMES = [45, 60, 90, 0];
/** Wählbare Schreibzeiten in Sekunden */
export const WRITE_TIMES = [30, 45, 60];
/** Zeiten im Chaos-Modus (fest) */
export const CHAOS_DRAW_SEC = 35;
export const CHAOS_WRITE_SEC = 25;
/** Daumenkino: so viele Bilder pro Film (bei wenigen Spielern geht das Album mehrmals herum) */
export const FLIP_MIN_FRAMES = 6;
export const FLIP_MAX_FRAMES = 8;

/** Nach Ablauf der angezeigten Zeit wartet der Server so lange auf automatisch gesendete Entwürfe */
export const GRACE_MS = 3000;
/** Längster Satz */
export const MAX_TEXT = 120;

/** Zeichenfläche (4:3) in Pixeln – so wird gemalt und (ggf. kleiner) gespeichert */
export const CANVAS_W = 640;
export const CANVAS_H = 480;

/**
 * Speicherbudget für ALLE Bilder einer Partie (Zeichen der Daten-URLs). Der ganze Spielzustand
 * liegt in einem Storage-Wert (max. 2 MB) – daraus ergibt sich die Größe pro Bild.
 */
export const IMAGE_BUDGET = 1_450_000;
/** Höchstgröße eines Bildes (Zeichen) – passt sicher in eine WebSocket-Nachricht (64 KB) */
export const MAX_IMAGE_CHARS = 30_000;
export const MIN_IMAGE_CHARS = 9_000;

/** Reaktionen in der Show (fliegen über den Bildschirm, laufen per Relay) */
export const REACTIONS = ["😂", "💀", "🔥", "🎨", "😱", "❤️"];

/** Lustige Absender-Bilder im Gruppenchat (nach Platz in der Reihenfolge) */
export const AVATARS = ["🦊", "🐸", "🐼", "🐙", "🦄", "🐯", "🐨", "🐵", "🐧", "🦁", "🐷", "🐰"];

/**
 * Malfarben. AUSNAHME von der Regel „nur Design-Variablen“: Das sind keine UI-Farben,
 * sondern Farbtöpfe – das Bild muss für alle (Tag/Nacht) gleich aussehen und wird als Pixel
 * gespeichert. Papier ist immer weiß.
 */
export const PALETTE = [
  { c: "#1b1b1f", n: "Schwarz" },
  { c: "#ffffff", n: "Weiß" },
  { c: "#8e8e93", n: "Grau" },
  { c: "#5e3a1a", n: "Braun" },
  { c: "#f9d9bf", n: "Hautton hell" },
  { c: "#e0a479", n: "Hautton mittel" },
  { c: "#a5683c", n: "Hautton dunkel" },
  { c: "#e63946", n: "Rot" },
  { c: "#ff8c1a", n: "Orange" },
  { c: "#ffd60a", n: "Gelb" },
  { c: "#3ddc4b", n: "Neongrün" },
  { c: "#1f8a3a", n: "Grün" },
  { c: "#38c8f5", n: "Hellblau" },
  { c: "#1d4ed8", n: "Blau" },
  { c: "#8338ec", n: "Lila" },
  { c: "#ff2fa8", n: "Neonpink" },
];

/** Pinselgrößen (Durchmesser in Zeichenflächen-Pixeln) */
export const SIZES = [
  { px: 4, n: "Dünn" },
  { px: 10, n: "Mittel" },
  { px: 20, n: "Dick" },
  { px: 38, n: "Marker" },
];

// ------------------------------------------------------------------ Ablauf

/** Wie viele Einträge hat jedes Album? */
export function stepCount(mode: Mode, players: number): number {
  if (mode === "daumenkino") return 1 + Math.max(FLIP_MIN_FRAMES, Math.min(FLIP_MAX_FRAMES, players - 1));
  return players;
}

/** Was wird in Schritt `step` gemacht? */
export function kindAt(mode: Mode, step: number): Kind {
  if (mode === "daumenkino") return step === 0 ? "text" : "draw";
  return step % 2 === 0 ? "text" : "draw";
}

/** Anzahl Zeichnungen der ganzen Partie */
export function drawingCount(mode: Mode, players: number): number {
  let n = 0;
  for (let s = 0; s < stepCount(mode, players); s++) if (kindAt(mode, s) === "draw") n++;
  return n * players;
}

/** Größte erlaubte Bildgröße (Zeichen) für diese Partie */
export function imageLimit(mode: Mode, players: number): number {
  const per = Math.floor(IMAGE_BUDGET / Math.max(1, drawingCount(mode, players)));
  return Math.max(MIN_IMAGE_CHARS, Math.min(MAX_IMAGE_CHARS, per));
}

/** Rotation: Album `album` wird in Schritt `step` vom Spieler an Platz (album + step) % n bearbeitet */
export function workerSeat(album: number, step: number, n: number): number {
  return (album + step) % n;
}

/** Umkehrung: Welches Album bearbeitet Platz `seat` in Schritt `step`? */
export function albumFor(seat: number, step: number, n: number): number {
  return (((seat - step) % n) + n) % n;
}

/** Zeitlimit eines Schritts in Sekunden (0 = unbegrenzt) */
export function stepSeconds(mode: Mode, kind: Kind, drawSec: number, writeSec: number): number {
  if (mode === "chaos") return kind === "draw" ? CHAOS_DRAW_SEC : CHAOS_WRITE_SEC;
  return kind === "draw" ? drawSec : writeSec;
}

/** Satz säubern: Steuerzeichen raus, Leerraum zusammenfassen, kürzen */
export function cleanText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

// ------------------------------------------------------------------ Bilder

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Die ersten `bytes` Bytes einer Base64-Zeichenkette */
function decodeHead(b64: string, bytes: number): number[] {
  const out: number[] = [];
  for (let i = 0; out.length < bytes && i + 3 < b64.length; i += 4) {
    const n =
      ((B64.indexOf(b64[i]) & 63) << 18) |
      ((B64.indexOf(b64[i + 1]) & 63) << 12) |
      ((B64.indexOf(b64[i + 2]) & 63) << 6) |
      (B64.indexOf(b64[i + 3]) & 63);
    out.push((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  return out.slice(0, bytes);
}

/**
 * Prüft eine Zeichnung (Daten-URL). Rückgabe: Fehlertext oder null.
 * Erlaubt: JPEG, PNG, WebP – geprüft am Typ UND an den „magischen“ ersten Bytes.
 */
export function imageError(data: unknown, maxChars: number): string | null {
  if (typeof data !== "string") return "Kein Bild";
  if (data.length > maxChars) return "Bild ist zu groß";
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

/** Kurzer Hash (FNV-1a, 32 Bit) – für Cache-sichere Asset-Schlüssel */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Asset-Schlüssel einer Zeichnung: „a<Album>-<Schritt>-<Hash>“ */
export function imageKey(album: number, step: number, hash: string): string {
  return `a${album}-${step}-${hash}`;
}

export function parseImageKey(key: string): { album: number; step: number; hash: string } | null {
  const m = /^a(\d{1,2})-(\d{1,2})-([0-9a-f]{8})$/.exec(key);
  return m ? { album: Number(m[1]), step: Number(m[2]), hash: m[3] } : null;
}
