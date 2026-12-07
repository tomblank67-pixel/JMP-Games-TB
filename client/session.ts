/**
 * Login-Zustand im Browser + Hub-WebSocket (/ws/hub).
 *
 * Der Server schickt nach jeder Änderung den kompletten `HubState`
 * (Freunde inkl. online/offline, Anfragen, Gruppen). Views abonnieren
 * Änderungen mit `onSession(fn)` und zeichnen sich dann neu.
 * Einladungen und Gruppenspiele erscheinen global als Popup.
 */
import type { HubMessage, HubState, UserInfo } from "../shared/account";
import { post, request } from "./api";
import { h, modal } from "./dom";
import { navigate } from "./main";
import { getVisitorId, setName } from "./storage";
import { ReconnectingSocket, wsUrl } from "./socket";
import { avatarImg } from "./views/avatar";

/** Muss zu HUB_CLOSE_UNAUTHORIZED in src/directory.ts passen */
const HUB_CLOSE_UNAUTHORIZED = 4401;

export interface Session {
  user: UserInfo | null;
  state: HubState | null;
}

let session: Session = { user: null, state: null };
let hub: ReconnectingSocket | null = null;
const listeners = new Set<(s: Session) => void>();
/** Wie viele Leute gerade auf der Seite sind (null = noch unbekannt) */
let onlineCount: number | null = null;
const onlineListeners = new Set<(n: number | null) => void>();
/** Mit welchem Konto der Hub verbunden ist (null = als Gast) */
let hubUser: string | null = null;
let readyPromise: Promise<void> | null = null;

export function getSession(): Session {
  return session;
}

/** Abonnieren; liefert eine Funktion zum Abbestellen. */
export function onSession(fn: (s: Session) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Wartet, bis der Login-Status einmal geladen ist, und liefert dann den AKTUELLEN Stand
 * (nicht den vom Seitenstart – der Hub kann ihn inzwischen aktualisiert haben).
 */
export function getOnlineCount(): number | null {
  return onlineCount;
}

/** Online-Zahl abonnieren; liefert eine Funktion zum Abbestellen. */
export function onOnlineCount(fn: (n: number | null) => void): () => void {
  onlineListeners.add(fn);
  return () => onlineListeners.delete(fn);
}

export function sessionReady(): Promise<Session> {
  readyPromise ??= request<{ user: UserInfo | null; state: HubState | null }>("/api/me")
    .then((r) => apply(r.user, r.state))
    .catch(() => {
      if (!hub) connectHub(null); // auch ohne /api/me die Online-Zahl zeigen
    });
  return readyPromise.then(() => session);
}

export async function login(username: string, password: string): Promise<void> {
  const r = await post<{ user: UserInfo; state: HubState }>("/api/auth/login", { username, password });
  apply(r.user, r.state);
}

export async function register(username: string, password: string, displayName: string): Promise<void> {
  const r = await post<{ user: UserInfo; state: HubState }>("/api/auth/register", { username, password, displayName });
  apply(r.user, r.state);
}

/** Konto endgültig löschen (Bestätigungswort „SCHADE“). Danach ist man Gast. */
export async function deleteAccount(confirm: string): Promise<void> {
  await post("/api/me/delete", { confirm });
  apply(null, null);
}

export async function logout(): Promise<void> {
  await post("/api/auth/logout").catch(() => {});
  apply(null, null);
}

function apply(user: UserInfo | null, state: HubState | null): void {
  session = { user, state };
  if (user) setName(user.displayName); // Name für Räume = Anzeigename
  // Der Hub läuft immer (auch für Gäste: Online-Zahl). Wechselt das Konto, neu verbinden,
  // damit der Server das neue Login-Cookie sieht.
  const id = user?.id ?? null;
  if (hub && hubUser !== id) {
    hub.close();
    hub = null;
  }
  if (!hub) connectHub(id);
  emit();
}

function emit(): void {
  for (const fn of listeners) fn(session);
}

function connectHub(userId: string | null): void {
  hubUser = userId;
  hub = new ReconnectingSocket(
    () => wsUrl(`/ws/hub?v=${encodeURIComponent(getVisitorId())}`),
    {
      onMessage: (data) => {
        let msg: HubMessage;
        try {
          msg = JSON.parse(data);
        } catch {
          return;
        }
        handleHub(msg);
      },
      onFatal: () => {
        hub = null;
        session = { user: null, state: null };
        emit();
      },
    },
    new Set([HUB_CLOSE_UNAUTHORIZED]),
  );
}

function handleHub(msg: HubMessage): void {
  if (msg.type === "online") {
    onlineCount = msg.count;
    for (const fn of onlineListeners) fn(onlineCount);
  } else if (msg.type === "guest") {
    // Server kennt uns nicht (Cookie abgelaufen o. ä.) → als Gast weiter
    hubUser = null;
    if (session.user) {
      session = { user: null, state: null };
      emit();
    }
  } else if (msg.type === "state") {
    hubUser = msg.state.me.id;
    session = { user: msg.state.me, state: msg.state };
    setName(msg.state.me.displayName);
    emit();
  } else if (msg.type === "invite") {
    invitePopup(msg.from, `${msg.from.displayName} lädt dich ein`, `${msg.gameIcon} ${msg.gameName}`, msg.path);
  } else if (msg.type === "groupGame") {
    // Wer gerade auf der Gruppenseite ist, wird direkt ins Spiel geholt.
    if (location.pathname === `/gruppe/${msg.groupId}`) return navigate(msg.path);
    invitePopup(
      msg.from,
      `${msg.from.displayName} hat in „${msg.groupName}“ ein Spiel gestartet`,
      `${msg.gameIcon} ${msg.gameName}`,
      msg.path,
    );
  }
}

let closeInvite: (() => void) | null = null;

function invitePopup(from: UserInfo, title: string, game: string, path: string): void {
  if (location.pathname === path) return; // schon drin
  closeInvite?.();
  try {
    navigator.vibrate?.(150);
  } catch {
    /* egal */
  }
  const close = modal(
    h(
      "div",
      { class: "card stack center invite" },
      h("div", { class: "invite-avatar" }, avatarImg(from, 72)),
      h("p", { class: "label" }, "Einladung"),
      h("p", { class: "h2" }, title),
      h("p", { class: "invite-game" }, game),
      h(
        "button",
        {
          class: "btn btn-primary btn-lg",
          type: "button",
          onclick: () => {
            close();
            navigate(path);
          },
        },
        "Mitspielen",
      ),
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Später"),
    ),
  );
  closeInvite = close;
}
