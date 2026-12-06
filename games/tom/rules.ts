/**
 * „Schlag den Tom“ – reine Regel-Helfer, genutzt von Server UND Client.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */

/** Spielfeld: 3 × 3 Löcher */
export const COLS = 3;
export const ROWS = 3;
export const HOLES = COLS * ROWS;

/** Wählbare Rundenzeiten (Sekunden) */
export const DURATIONS = [30, 45, 60] as const;
export type Duration = (typeof DURATIONS)[number];
export const DEFAULT_DURATION: Duration = 45;

/** Countdown „3 – 2 – 1“ vor dem Start (ms) */
export const COUNTDOWN_MS = 3000;
/** So weit im Voraus verrät der Server kommende Toms (ms) – mehr kann ein Cheat-Skript nicht sehen. */
export const LOOKAHEAD_MS = 2500;
/** Treffer dürfen so viel nach dem Abtauchen noch ankommen (Netzwerk-Laufzeit) */
export const LATE_GRACE_MS = 450;
/** … und so viel zu früh (Uhren-Ungenauigkeit) */
export const EARLY_GRACE_MS = 150;
/** Nach Rundenende wird noch so lange auf späte Treffer gewartet */
export const END_GRACE_MS = 600;
/** Anti-Cheat: höchstens so viele Taps pro Sekunde und Spieler */
export const MAX_TAPS_PER_SEC = 10;

export type Kind = "normal" | "gold" | "bomb";

/** Punkte pro Tom-Sorte */
export const POINTS: Record<Kind, number> = { normal: 1, gold: 3, bomb: -2 };

/** Ein Auftauchen eines Toms. `at` = Serverzeit (ms), `dur` = Sichtbarkeit (ms). */
export interface Spawn {
  id: number;
  hole: number;
  kind: Kind;
  at: number;
  dur: number;
}

/** Statistik eines Spielers (öffentlich – fürs Live-Ranking und die Siegerehrung). */
export interface Stats {
  score: number;
  /** getroffene gute Toms (normal + gold) */
  hits: number;
  golds: number;
  /** getroffene Bomben-Toms */
  bombs: number;
  /** Taps ins Leere */
  misses: number;
  combo: number;
  maxCombo: number;
}

export function emptyStats(): Stats {
  return { score: 0, hits: 0, golds: 0, bombs: 0, misses: 0, combo: 0, maxCombo: 0 };
}

/** Wertet einen Treffer aus (verändert `s`). Liefert die Punkte-Änderung. */
export function scoreHit(s: Stats, kind: Kind): number {
  const delta = POINTS[kind];
  s.score += delta;
  if (kind === "bomb") {
    s.bombs++;
    s.combo = 0;
  } else {
    s.hits++;
    if (kind === "gold") s.golds++;
    s.combo++;
    s.maxCombo = Math.max(s.maxCombo, s.combo);
  }
  return delta;
}

/** Tap ins Leere: Kombo weg. */
export function scoreMiss(s: Stats): void {
  s.misses++;
  s.combo = 0;
}

/** Trefferquote in Prozent: gute Treffer / alle Taps */
export function accuracy(s: Stats): number {
  const taps = s.hits + s.bombs + s.misses;
  return taps === 0 ? 0 : Math.round((s.hits / taps) * 100);
}

/** Ranking: Punkte, dann Treffer, dann weniger Fehlschläge */
export function compareStats(a: Stats, b: Stats): number {
  return b.score - a.score || b.hits - a.hits || a.misses + a.bombs - (b.misses + b.bombs);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Erzeugt den kompletten Ablauf einer Runde – für alle Spieler gleich.
 * Mit der Zeit: kürzere Sichtbarkeit, kürzere Pausen, öfter mehrere Toms gleichzeitig.
 * In einem Loch ist immer höchstens ein Tom.
 */
export function makeSchedule(random: () => number, startAt: number, durationMs: number): Spawn[] {
  const spawns: Spawn[] = [];
  const freeAt: number[] = new Array(HOLES).fill(0);
  let t = 350;
  let id = 0;
  while (t < durationMs - 700) {
    const p = t / durationMs;
    let count = 1;
    if (random() < 0.06 + p * 0.3) count++;
    if (p > 0.6 && random() < 0.12) count++;
    for (let k = 0; k < count; k++) {
      const free: number[] = [];
      for (let hIdx = 0; hIdx < HOLES; hIdx++) if (freeAt[hIdx] <= t) free.push(hIdx);
      if (free.length === 0) break;
      const hole = free[Math.floor(random() * free.length)];
      const r = random();
      const kind: Kind = r < 0.08 ? "gold" : p > 0.08 && r < 0.21 ? "bomb" : "normal";
      const base = lerp(1250, 680, p);
      const factor = kind === "gold" ? 0.6 : kind === "bomb" ? 1.15 : 1;
      const dur = Math.round(Math.min(base * factor, durationMs - t));
      spawns.push({ id: id++, hole, kind, at: startAt + Math.round(t), dur });
      freeAt[hole] = t + dur + 250;
    }
    t += lerp(820, 400, p) * (0.7 + random() * 0.6);
  }
  return spawns;
}

/** Ist der Spawn zum (Server-)Zeitpunkt `now` treffbar (inkl. Toleranzen)? */
export function hittable(s: Spawn, now: number): boolean {
  return now >= s.at - EARLY_GRACE_MS && now <= s.at + s.dur + LATE_GRACE_MS;
}

// ------------------------------------------------------------------ Foto

/** Größte erlaubte Bild-Daten-URL (Zeichen). Passt sicher in eine WebSocket-Nachricht (64 KB). */
export const MAX_PHOTO_CHARS = 60_000;
/** Kantenlänge, auf die der Browser das Foto verkleinert */
export const PHOTO_SIZE = 256;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Die ersten Bytes eines Base64-Strings dekodieren (ohne atob – rein). */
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
 * Prüft ein hochgeladenes Foto (Daten-URL). Rückgabe: Fehlertext oder null.
 * Erlaubt: JPEG, PNG, WebP – geprüft am Typ UND an den „magischen“ ersten Bytes.
 */
export function photoError(data: unknown): string | null {
  if (typeof data !== "string") return "Kein Bild";
  if (data.length > MAX_PHOTO_CHARS) return "Bild ist zu groß";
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
