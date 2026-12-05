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
  const mod = await import(`../games/${gameId}/client.ts`);
  return mod.default;
}
