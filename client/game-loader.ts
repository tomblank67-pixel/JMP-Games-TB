/**
 * Lädt die UI eines Spiels: games/<id>/client.ts
 *
 * esbuild erkennt das Muster im dynamischen Import und bündelt automatisch
 * JEDE games/<ordner>/client.ts als eigenes, nachladbares Stück.
 * → Für die Client-Seite ist keine Registrierung nötig.
 */
import type { GameUIFactory } from "../games/client-types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadGameUI(gameId: string): Promise<GameUIFactory<any, any>> {
  if (!/^[a-z0-9_-]+$/i.test(gameId)) throw new Error("Ungültige Spiel-ID");
  try {
    const mod = await import(`../games/${gameId}/client.ts`);
    return mod.default;
  } catch (e) {
    // Typischer Fall: Die Seite ist seit vor einem Update offen (z. B. Safari-Tab im
    // Hintergrund) und sucht die Spiel-Datei unter ihrem alten Namen. → Einmal neu laden,
    // dann gibt es die aktuellen Dateien. Schutz gegen Endlosschleife: höchstens 1× pro Minute.
    if (reloadOnce()) return new Promise(() => {}); // Seite lädt gleich neu
    throw e;
  }
}

const RELOAD_KEY = "jmp.reload-after-update";

function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}
