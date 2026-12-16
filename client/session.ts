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
import { h, modal, toast } from "./dom";
import { navigate } from "./main";
import { getVisitorId, setName, type PendingReset } from "./storage";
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

/**
 * Passwort vergessen: fragt nach, ob ein Freund den Code bestätigt hat.
 * Bei „done“ ist man danach direkt angemeldet.
 */
export async function checkReset(r: PendingReset): Promise<"pending" | "done" | "gone"> {
  const res = await post<{ status: "pending" | "done" | "gone"; user?: UserInfo; state?: HubState }>(
    "/api/auth/reset/status",
    { id: r.id, secret: r.secret },
  );
  if (res.status === "done" && res.user && res.state) apply(res.user, res.state);
  return res.status;
}

/** Wie viele Dinge auf mich warten (Freundschaftsanfragen + Freunde, die Passwort-Hilfe brauchen) */
export function pendingCount(state: HubState | null): number {
  if (!state) return 0;
  const now = Date.now();
  return state.incoming.length + state.resetRequests.filter((r) => r.expiresAt > now).length;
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
  } else if (msg.type === "resetRequest") {
    if (location.pathname !== "/freunde") resetPopup(msg.from);
  } else if (msg.type === "resetWarning") {
    resetWarning();
  } else if (msg.type === "trump") {
    const text = `🎉 ${msg.from.displayName} hat eine Trumpfwaffe gezogen: ${msg.item} (Nr. ${msg.serial} von ${msg.limit})!`;
    const wait = Math.min(15_000, Math.max(0, (Number(msg.showAt) || 0) - Date.now()));
    setTimeout(() => toast(text, 6000), wait);
  } else if (msg.type === "groupDeleted") {
    toast(`${msg.by} hat die Gruppe „${msg.groupName}“ gelöscht`);
  } else if (msg.type === "joinAnswer") {
    toast(msg.text);
    if (!msg.accepted) emit(); // „Gefragt …“-Knöpfe zurücksetzen
    // Angenommen → direkt in den Raum (man hat ja selbst gefragt)
    if (msg.accepted && msg.path && location.pathname !== msg.path) navigate(msg.path);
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

/** Ein Freund hat sein Passwort vergessen → zur Freunde-Seite, dort Code eintippen */
function resetPopup(from: UserInfo): void {
  closeInvite?.();
  const close = modal(
    h(
      "div",
      { class: "card stack center invite" },
      h("div", { class: "invite-avatar" }, avatarImg(from, 72)),
      h("p", { class: "label" }, "🔑 Passwort-Hilfe"),
      h("p", { class: "h2" }, `${from.displayName} hat das Passwort vergessen`),
      h("p", { class: "muted small" }, "Du kannst helfen: Lass dir den Code sagen und bestätige ihn."),
      h(
        "button",
        {
          class: "btn btn-primary btn-lg",
          type: "button",
          onclick: () => {
            close();
            navigate("/freunde");
          },
        },
        "Ansehen",
      ),
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Später"),
    ),
  );
  closeInvite = close;
}

/** Für MEIN Konto wurde ein neues Passwort angefordert – war ich das? */
function resetWarning(): void {
  closeInvite?.();
  const close = modal(
    h(
      "div",
      { class: "card stack center" },
      h("p", { class: "label" }, "🔑 Sicherheit"),
      h("p", { class: "h2" }, "Neues Passwort angefordert"),
      h(
        "p",
        { class: "muted small" },
        "Jemand hat für dein Konto „Passwort vergessen“ gestartet. Ein Freund muss es noch bestätigen.",
      ),
      h("button", { class: "btn btn-lg", type: "button", onclick: () => close() }, "Das war ich"),
      h(
        "button",
        {
          class: "btn btn-danger-ghost",
          type: "button",
          onclick: async () => {
            close();
            try {
              await post("/api/me/reset-cancel");
              toast("Anfrage abgebrochen – dein Passwort bleibt");
            } catch (err) {
              toast((err as Error).message);
            }
          },
        },
        "Das war ich nicht – abbrechen",
      ),
    ),
  );
  closeInvite = close;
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
