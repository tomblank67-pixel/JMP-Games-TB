/**
 * Accounts, Freunde, Gruppen: Typen + Regeln, die Worker UND Frontend nutzen.
 */

export interface UserInfo {
  id: string;
  username: string;
  displayName: string;
  /** Profilbild (Schlüssel aus AVATARS) – nur im Hub (Freunde, Gruppen, Konto), nie in Spielen */
  avatar: AvatarId;
}

// ------------------------------------------------------------ Profilbilder

/** Tier-Profilbilder: Datei public/avatars/<id>.webp, Name für Auswahl/Alt-Text */
export const AVATARS = [
  ["kuh", "Kuh"],
  ["schwein", "Schwein"],
  ["schaf", "Schaf"],
  ["huhn", "Huhn"],
  ["pferd", "Pferd"],
  ["ente", "Ente"],
  ["ziege", "Ziege"],
  ["gans", "Gans"],
  ["katze", "Katze"],
  ["hund", "Hund"],
  ["schildkroete", "Schildkröte"],
  ["frosch", "Frosch"],
  ["fuchs", "Fuchs"],
  ["wolf", "Wolf"],
  ["eichhoernchen", "Eichhörnchen"],
  ["igel", "Igel"],
] as const;
export type AvatarId = (typeof AVATARS)[number][0];

const AVATAR_IDS: readonly string[] = AVATARS.map(([id]) => id);

export function isAvatar(v: unknown): v is AvatarId {
  return typeof v === "string" && AVATAR_IDS.includes(v);
}

/** Zufälliges Profilbild (`random` in [0,1)) */
export function randomAvatar(random: number): AvatarId {
  return AVATARS[Math.floor(random * AVATARS.length) % AVATARS.length][0];
}

/** Gültiges Profilbild oder ein festes, aus der ID abgeleitetes (falls in der DB noch keins steht) */
export function avatarOf(id: string, stored: unknown): AvatarId {
  if (isAvatar(stored)) return stored;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[h % AVATARS.length][0];
}

export function avatarUrl(avatar: AvatarId): string {
  return `/avatars/${avatar}.webp`;
}

export function avatarName(avatar: AvatarId): string {
  return AVATARS.find(([id]) => id === avatar)?.[1] ?? "";
}

export interface Contact extends UserInfo {
  online: boolean;
  /** Welches Spiel die Person gerade spielt (nur wenn online) – ohne Raumcode */
  playing: Activity | null;
}

/** „Spielt gerade …“ – mitspielen geht nur per Anfrage, die der Host annimmt */
export interface Activity {
  gameId: string;
  gameName: string;
  gameIcon: string;
  /** Raum wartet noch auf Spieler und ist nicht voll → „Mitspielen?“ möglich */
  joinable: boolean;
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
  /** Rangliste: ein Eintrag pro Mitglied (Reihenfolge egal – sortiert wird im Browser) */
  ranking: RankEntry[];
}

// ------------------------------------------------------------ Siege & Ranglisten

/** Siege/Partien eines Mitglieds – in dieser Gruppe und insgesamt (alle Spiele) */
export interface RankEntry {
  userId: string;
  groupWins: number;
  groupPlayed: number;
  totalWins: number;
  totalPlayed: number;
}

export interface GameStat {
  gameId: string;
  gameName: string;
  gameIcon: string;
  wins: number;
  played: number;
}

/** Eigene Statistik fürs Profil */
export interface MyStats {
  wins: number;
  played: number;
  /** pro Spiel, meiste Siege zuerst */
  byGame: GameStat[];
}

/**
 * Wann zählt eine Partie für Siege/Ranglisten? Nur mit mindestens so vielen echten
 * Mitspielern (Plätzen im Raum) – Partien allein gegen Bots zählen nicht.
 */
export const STATS_MIN_PLAYERS = 2;

// ------------------------------------------------------------ Passwort vergessen (Freund bestätigt)

/** Wie lange eine Anfrage „Passwort vergessen“ offen bleibt */
export const RESET_TTL_MS = 30 * 60 * 1000;
/** So viele falsche Codes, dann verfällt die Anfrage */
export const RESET_MAX_ATTEMPTS = 5;
export const RESET_CODE_LENGTH = 6;

/** Ein Freund hat sein Passwort vergessen und bittet mich, es zu bestätigen */
export interface ResetRequest {
  user: UserInfo;
  expiresAt: number;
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
  /** Freunde, die ihr Passwort vergessen haben und auf meine Bestätigung warten */
  resetRequests: ResetRequest[];
  /** Für MEIN Konto läuft gerade eine Anfrage „Passwort vergessen“ (Ablaufzeit) */
  myReset: number | null;
  stats: MyStats;
}

/** Server → Browser über /ws/hub */
export type HubMessage =
  | { type: "state"; state: HubState }
  /** Wie viele Leute gerade auf der Seite sind (Gäste + Angemeldete) */
  | { type: "online"; count: number }
  /** Hub ohne Login (Gast) – nur Online-Zahl, keine Konto-Daten */
  | { type: "guest" }
  | { type: "invite"; from: UserInfo; gameName: string; gameIcon: string; path: string }
  /** Kistenrausch: ein Kontakt hat eine ◆ Trumpfwaffe gezogen (Nr. serial von limit); erst ab showAt zeigen (Walze) */
  | { type: "trump"; from: UserInfo; item: string; serial: number; limit: number; showAt: number }
  /** Der Ersteller hat eine Gruppe gelöscht, in der ich war */
  | { type: "groupDeleted"; groupName: string; by: string }
  /** Antwort des Hosts auf meine Beitrittsanfrage (angenommen → path = Raum) */
  | { type: "joinAnswer"; accepted: boolean; text: string; path: string | null }
  /** Ein Freund braucht meine Bestätigung für ein neues Passwort → Popup */
  | { type: "resetRequest"; from: UserInfo }
  /** Jemand hat für MEIN Konto ein neues Passwort angefordert → Warnung mit „Abbrechen“ */
  | { type: "resetWarning" }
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
