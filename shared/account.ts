/**
 * Accounts, Freunde, Gruppen: Typen + Regeln, die Worker UND Frontend nutzen.
 */

export interface UserInfo {
  id: string;
  username: string;
  displayName: string;
}

export interface Contact extends UserInfo {
  online: boolean;
}

export interface GroupGame {
  code: string;
  gameId: string;
  gameName: string;
  gameIcon: string;
  startedBy: string; // displayName
  startedAt: number;
}

export interface GroupInfo {
  id: string;
  name: string;
  ownerId: string;
  members: Contact[];
  /** Zuletzt in dieser Gruppe gestartetes Spiel (zum Nachjoinen) */
  currentGame: GroupGame | null;
}

/**
 * Alles, was ein eingeloggter Spieler über sein Umfeld wissen muss.
 * Wird bei jeder Änderung komplett über den Hub-WebSocket gesendet.
 */
export interface HubState {
  me: UserInfo;
  friends: Contact[];
  /** Freundschaftsanfragen an mich */
  incoming: UserInfo[];
  /** Meine offenen Anfragen */
  outgoing: UserInfo[];
  groups: GroupInfo[];
}

/** Server → Browser über /ws/hub */
export type HubMessage =
  | { type: "state"; state: HubState }
  /** Wie viele Leute gerade auf der Seite sind (Gäste + Angemeldete) */
  | { type: "online"; count: number }
  /** Hub ohne Login (Gast) – nur Online-Zahl, keine Konto-Daten */
  | { type: "guest" }
  | { type: "invite"; from: UserInfo; gameName: string; gameIcon: string; path: string }
  | {
      type: "groupGame";
      groupId: string;
      groupName: string;
      from: UserInfo;
      gameName: string;
      gameIcon: string;
      path: string;
    };

// ------------------------------------------------------------ Regeln

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const GROUP_NAME_MAX = 30;
/** Dieses Wort muss man eintippen, um sein Konto zu löschen. */
export const DELETE_CONFIRM_WORD = "SCHADE";
export const GROUP_MAX_MEMBERS = 30;

/** Benutzername: klein, 3–20 Zeichen aus a–z, 0–9, _ . - */
export function normalizeUsername(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function usernameError(username: string): string | null {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `Benutzername: ${USERNAME_MIN}–${USERNAME_MAX} Zeichen`;
  }
  if (!/^[a-z0-9_.-]+$/.test(username)) return "Benutzername: nur a–z, 0–9, _ . -";
  return null;
}

export function passwordError(password: unknown): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) {
    return `Passwort: mindestens ${PASSWORD_MIN} Zeichen`;
  }
  if (password.length > PASSWORD_MAX) return "Passwort zu lang";
  return null;
}

export function cleanGroupName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f]/g, "").trim().slice(0, GROUP_NAME_MAX);
}
