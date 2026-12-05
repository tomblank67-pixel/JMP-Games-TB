/** Räume anlegen – genutzt vom Worker (POST /api/rooms) und vom Directory (Gruppenspiele). */
import { getGame } from "../games/registry";
import { CODE_ALPHABET, CODE_LENGTH } from "../shared/protocol";
import type { Env } from "./env";

export function roomStub(env: Env, code: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export type CreateRoomResult =
  | { ok: true; code: string; gameId: string; path: string }
  | { ok: false; status: number; error: string };

/**
 * @param hostToken  geheimes Raum-Token des Erstellers (aus seinem Browser) → er wird Host
 */
export async function createRoom(
  env: Env,
  gameId: string,
  groupId: string | null = null,
  hostToken: unknown = null,
): Promise<CreateRoomResult> {
  const token = typeof hostToken === "string" && hostToken.length >= 16 && hostToken.length <= 128 ? hostToken : null;
  const game = getGame(gameId);
  if (!game) return { ok: false, status: 404, error: "Unbekanntes Spiel" };
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    if (await roomStub(env, code).create(code, game.meta.id, groupId, token)) {
      return { ok: true, code, gameId: game.meta.id, path: `/spiel/${game.meta.id}/${code}` };
    }
  }
  return { ok: false, status: 503, error: "Kein freier Raumcode gefunden – bitte nochmal versuchen" };
}
