/** Alles, was im Browser gespeichert wird (localStorage). */
import { cleanName } from "../shared/protocol";

const NAME_KEY = "jmp.name";
const TOKEN_KEY = "jmp.token";

export function getName(): string {
  try {
    return cleanName(localStorage.getItem(NAME_KEY) ?? "");
  } catch {
    return "";
  }
}

export function setName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, cleanName(name));
  } catch {
    /* privater Modus o. ä. */
  }
}

let memoryToken: string | null = null;

/**
 * Geheimes Spieler-Token: identifiziert diesen Browser in allen Räumen
 * (Reconnect nach Verbindungsabbruch / Neuladen). Wird nie anderen Spielern gezeigt.
 */
export function getToken(): string {
  try {
    let t = localStorage.getItem(TOKEN_KEY);
    if (!t || t.length < 16) {
      t = randomToken();
      localStorage.setItem(TOKEN_KEY, t);
    }
    return t;
  } catch {
    return (memoryToken ??= randomToken());
  }
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const VISITOR_KEY = "jmp.visitor";
let memoryVisitor: string | null = null;

/**
 * Zufällige Besucher-ID (NICHT geheim, getrennt vom Token): damit zählt die Online-Anzeige
 * mehrere Tabs desselben Browsers nur einmal.
 */
export function getVisitorId(): string {
  try {
    let v = localStorage.getItem(VISITOR_KEY);
    if (!v || !/^[a-zA-Z0-9_-]{8,40}$/.test(v)) {
      v = randomToken().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
      localStorage.setItem(VISITOR_KEY, v);
    }
    return v;
  } catch {
    return (memoryVisitor ??= randomToken().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32));
  }
}

// ------------------------------------------------------------ Passwort vergessen

const RESET_KEY = "jmp.reset";

/** Laufende Anfrage „Passwort vergessen“ (übersteht Neuladen; Schlüssel ist geheim) */
export interface PendingReset {
  id: string;
  secret: string;
  code: string;
  username: string;
  expiresAt: number;
}

export function getPendingReset(): PendingReset | null {
  try {
    const r = JSON.parse(localStorage.getItem(RESET_KEY) ?? "null") as PendingReset | null;
    if (!r || typeof r.id !== "string" || typeof r.secret !== "string" || !(r.expiresAt > Date.now())) {
      localStorage.removeItem(RESET_KEY);
      return null;
    }
    return r;
  } catch {
    return null;
  }
}

export function setPendingReset(r: PendingReset | null): void {
  try {
    if (r) localStorage.setItem(RESET_KEY, JSON.stringify(r));
    else localStorage.removeItem(RESET_KEY);
  } catch {
    /* privater Modus o. ä. */
  }
}
