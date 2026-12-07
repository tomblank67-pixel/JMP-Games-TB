/**
 * „Strich-Imposter“ – reine Regel-Helfer, genutzt von Server UND Client.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 */

/** Zeichenfläche: quadratisch, Koordinaten 0..BOARD (ganze Zahlen) */
export const BOARD = 1000;
/** Höchstens so viele Punkte pro Strich (der Client vereinfacht vorher) */
export const MAX_POINTS = 400;
/** Wie oft reihum gezeichnet wird */
export const ROUNDS = 2;

/** Zeit zum Ansehen der Karte */
export const REVEAL_MS = 60_000;
/** Zeit pro Strich – danach wird der Spieler übersprungen */
export const TURN_MS = 60_000;
/** Zeit zum Abstimmen – wer bis dahin nicht abgestimmt hat, enthält sich */
export const VOTE_MS = 90_000;
/** Zeit für den Rateversuch des Imposters */
export const GUESS_MS = 60_000;

/** Punkte: Imposter gewinnt → nur er; Mitspieler gewinnen → jeder von ihnen */
export const POINTS_IMPOSTER = 2;
export const POINTS_CREW = 1;

/** Höchstlänge des Rateversuchs (Zeichen) */
export const MAX_GUESS = 40;

// ------------------------------------------------------------------ Striche

/** Prüft einen Strich (flaches Array [x0, y0, x1, y1, …]). Rückgabe: Fehlertext oder null. */
export function strokeError(pts: unknown): string | null {
  if (!Array.isArray(pts)) return "Ungültiger Strich";
  if (pts.length < 2 || pts.length % 2 !== 0) return "Ungültiger Strich";
  if (pts.length > MAX_POINTS * 2) return "Strich ist zu lang";
  for (const v of pts) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > BOARD) return "Ungültiger Strich";
  }
  return null;
}

/** Senkrechter Abstand² von P zur Strecke AB */
function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/** Ramer-Douglas-Peucker auf einem flachen Punkt-Array */
function rdp(pts: number[], eps: number): number[] {
  const n = pts.length / 2;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const eps2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1;
    let bestD = eps2;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(pts[2 * i], pts[2 * i + 1], pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}

/**
 * Macht aus rohen Fingerpunkten einen gültigen Strich: auf ganze Zahlen im Feld runden,
 * doppelte Punkte weg, vereinfachen – so lange, bis höchstens MAX_POINTS übrig sind.
 */
export function simplifyStroke(raw: number[]): number[] {
  const clean: number[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const x = Math.round(Math.max(0, Math.min(BOARD, raw[i])));
    const y = Math.round(Math.max(0, Math.min(BOARD, raw[i + 1])));
    const n = clean.length;
    if (n && clean[n - 2] === x && clean[n - 1] === y) continue;
    clean.push(x, y);
  }
  if (clean.length === 0) return clean;
  let eps = 1.5;
  let out = rdp(clean, eps);
  while (out.length > MAX_POINTS * 2) {
    eps *= 1.6;
    out = rdp(clean, eps);
  }
  return out;
}

/** Gesamtlänge eines Strichs (in Feld-Einheiten) – z. B. für die Zeichen-Animation */
export function strokeLength(pts: number[]): number {
  let len = 0;
  for (let i = 2; i + 1 < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

// ------------------------------------------------------------------ Raten

/** Vereinheitlicht einen Begriff: klein, Umlaute ausgeschrieben, ohne Artikel/Sonderzeichen. */
export function normalizeTerm(s: string): string {
  let t = s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
  t = t.replace(/^(der|die|das|ein|eine|einen|ne|n)\s+/, "");
  return t.replace(/[^a-z0-9]/g, "");
}

/** Levenshtein-Distanz (klein gehalten: bricht ab, sobald `max` überschritten ist) */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Wie viele Tippfehler bei dieser Wortlänge noch als richtig zählen */
export function tolerance(len: number): number {
  return len <= 3 ? 0 : len <= 8 ? 1 : 2;
}

/**
 * Ist `guess` eine der akzeptierten Schreibweisen (tolerant)?
 * `reserved` = Schreibweisen ANDERER Begriffe: Trifft der Tipp genau so einen,
 * zählt er als falsch (sonst wäre z. B. „Kirche“ ein Tippfehler von „Kirsche“).
 */
export function guessMatches(guess: string, accepted: string[], reserved: string[] = []): boolean {
  const g = normalizeTerm(guess);
  if (!g) return false;
  const targets = accepted.map(normalizeTerm);
  if (targets.includes(g)) return true;
  if (reserved.some((r) => normalizeTerm(r) === g)) return false;
  return targets.some((n) => editDistance(g, n, tolerance(n.length)) <= tolerance(n.length));
}
