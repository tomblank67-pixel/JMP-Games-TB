/**
 * Directory – EIN zentrales Durable Object (SQLite) für alles Account-bezogene:
 *   Benutzer, Login-Sessions, Freunde, Freundschaftsanfragen, Gruppen,
 *   Online-Status und Push-Nachrichten (Einladungen) über den Hub-WebSocket.
 *
 * Der Worker reicht /api/auth/*, /api/me, /api/friends/*, /api/groups*, /api/invite
 * und /ws/hub unverändert hierher durch (siehe src/index.ts).
 *
 * Gleiches Muster wie bei den Räumen: Nach jeder Änderung bekommt jeder betroffene,
 * eingeloggte Browser seinen kompletten `HubState` neu (Snapshot statt Diff).
 */
import { DurableObject } from "cloudflare:workers";
import { getGame } from "../games/registry";
import {
  GROUP_MAX_MEMBERS,
  cleanGroupName,
  normalizeUsername,
  DELETE_CONFIRM_WORD,
  avatarOf,
  isAvatar,
  randomAvatar,
  passwordError,
  usernameError,
  type Contact,
  type GroupGame,
  type GroupInfo,
  type HubMessage,
  type HubState,
  type UserInfo,
} from "../shared/account";
import {
  KISTE_MAX_CARDS,
  KISTE_MAX_MEMES,
  MEME_TITLE_MAX,
  cardError,
  cleanCardText,
  isKisteId,
  memeImageError,
  type KisteList,
} from "../shared/kiste";
import { PING, PONG, cleanName, isValidCode, normalizeCode } from "../shared/protocol";
import type { Env } from "./env";
import { createRoom, roomStub } from "./rooms";

/** Name der einzigen Directory-Instanz */
export const DIRECTORY_NAME = "global";

const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * PBKDF2-Iterationen. Bewusst moderat, weil der kostenlose Workers-Plan nur sehr wenig
 * CPU-Zeit pro Anfrage erlaubt. Die Zahl wird pro Hash gespeichert → später erhöhbar.
 */
const PBKDF2_ITERATIONS = 10_000;
const LOGIN_MAX_FAILS = 10;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
/** Code für „nicht eingeloggt“ beim Hub-WebSocket → Client verbindet nicht neu */
export const HUB_CLOSE_UNAUTHORIZED = 4401;

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  pw_hash: string;
  avatar: string | null;
  [key: string]: SqlStorageValue;
}

interface GroupRow {
  id: string;
  name: string;
  owner_id: string;
  current_game: string | null;
  [key: string]: SqlStorageValue;
}

interface HubAttachment {
  /** null = Gast (nicht angemeldet) – zählt nur für „online auf der Plattform“ */
  userId: string | null;
  sid: string | null; // Hash der Session → beim Logout gezielt schließen
  /** Zufällige Browser-ID (localStorage) – mehrere Tabs zählen als EIN Besucher */
  visitor: string;
}

/** Tag aller Hub-Sockets (für die Online-Zählung) */
const HUB_ALL = "hub";

export class Directory extends DurableObject<Env> {
  private sql: SqlStorage;
  private failedLogins = new Map<string, { count: number; until: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    this.migrate();
  }

  // ================================================================ Schema

  private migrate(): void {
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
    const row = this.sql.exec("SELECT value FROM meta WHERE key = 'schema'").toArray()[0];
    const version = row ? Number(row.value) : 0;

    if (version < 1) {
      const statements = [
        `CREATE TABLE users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          pw_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL)`,
        `CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL)`,
        `CREATE INDEX sessions_user ON sessions(user_id)`,
        // Freundschaft in BEIDE Richtungen gespeichert → einfache Abfragen
        `CREATE TABLE friends (
          user_id TEXT NOT NULL,
          friend_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, friend_id))`,
        `CREATE TABLE friend_requests (
          from_id TEXT NOT NULL,
          to_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (from_id, to_id))`,
        `CREATE INDEX friend_requests_to ON friend_requests(to_id)`,
        `CREATE TABLE groups (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          current_game TEXT,
          created_at INTEGER NOT NULL)`,
        `CREATE TABLE group_members (
          group_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          joined_at INTEGER NOT NULL,
          PRIMARY KEY (group_id, user_id))`,
        `CREATE INDEX group_members_user ON group_members(user_id)`,
      ];
      this.ctx.storage.transactionSync(() => {
        for (const s of statements) this.sql.exec(s);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '1')");
      });
    }

    if (version < 2) {
      // Wie oft wurde welches Spiel gestartet? → Sortierung „Beliebt“ auf der Startseite
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS game_plays (
          game_id TEXT PRIMARY KEY,
          plays INTEGER NOT NULL DEFAULT 0,
          last_played INTEGER NOT NULL DEFAULT 0)`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '2')");
      });
    }
    if (version < 3) {
      // Profilbilder: jedes bestehende Konto bekommt ein zufälliges Tier
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE users ADD COLUMN avatar TEXT");
        for (const r of this.sql.exec("SELECT id FROM users").toArray()) {
          this.sql.exec("UPDATE users SET avatar = ? WHERE id = ?", randomAvatar(Math.random()), String(r.id));
        }
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '3')");
      });
    }
    if (version < 4) {
      // Sicherheitsnetz: wirklich JEDES Konto ohne gültiges Profilbild bekommt ein zufälliges
      this.ctx.storage.transactionSync(() => {
        for (const r of this.sql.exec("SELECT id, avatar FROM users").toArray()) {
          if (!isAvatar(r.avatar)) {
            this.sql.exec("UPDATE users SET avatar = ? WHERE id = ?", randomAvatar(Math.random()), String(r.id));
          }
        }
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '4')");
      });
    }
    if (version < 5) {
      // Meme-Kiste („Unter aller Sau“): gemeinsame Memes + eigene Karten aller Konten
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS kiste_memes (
          id TEXT PRIMARY KEY,
          data TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          by_id TEXT,
          by_name TEXT NOT NULL,
          created_at INTEGER NOT NULL)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS kiste_cards (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          text TEXT NOT NULL,
          by_id TEXT,
          by_name TEXT NOT NULL,
          created_at INTEGER NOT NULL)`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '5')");
      });
    }
    // Spätere Änderungen: `if (version < 6) { … ; schema = 6 }` – nie alte Blöcke ändern.
  }

  // ================================================================ Spielstatistik (RPC)

  /** Vom GameRoom aufgerufen, wenn eine Partie startet (auch bei „Nochmal spielen“). */
  async recordPlay(gameId: string): Promise<void> {
    if (!getGame(gameId)) return;
    this.sql.exec(
      `INSERT INTO game_plays (game_id, plays, last_played) VALUES (?, 1, ?)
       ON CONFLICT(game_id) DO UPDATE SET plays = plays + 1, last_played = excluded.last_played`,
      gameId,
      Date.now(),
    );
  }

  /** Anzahl gestarteter Partien pro Spiel – für GET /api/games/popular */
  async gamePlays(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const r of this.sql.exec("SELECT game_id, plays FROM game_plays").toArray()) {
      out[String(r.game_id)] = Number(r.plays);
    }
    return out;
  }

  // ================================================================ HTTP

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (path === "/ws/hub") return this.hubConnect(request);

    // CSRF-Schutz: schreibende Anfragen nur von der eigenen Seite
    if (method !== "GET" && !sameOrigin(request)) return json({ error: "Ungültige Herkunft" }, 403);

    try {
      if (method === "POST" && path === "/api/auth/register") return await this.register(request);
      if (method === "POST" && path === "/api/auth/login") return await this.login(request);
      if (method === "POST" && path === "/api/auth/logout") return this.logout(request);
      if (method === "GET" && path === "/api/me") return await this.me(request);
      // Meme-Kiste lesen: auch für Gäste (der Host einer Partie kann Gast sein)
      if (method === "GET" && path === "/api/kiste") return this.kisteList();
      const memeGet = path.match(/^\/api\/kiste\/meme\/([A-Za-z0-9]+)$/);
      if (method === "GET" && memeGet) return this.kisteMeme(memeGet[1]);

      const me = await this.requireUser(request);
      const body = method === "POST" ? await readBody(request) : {};

      if (method === "POST" && path === "/api/me") return this.updateMe(me, body);
      if (method === "POST" && path === "/api/me/delete") return await this.deleteAccount(me, body);
      if (method === "POST" && path === "/api/friends/request") return this.friendRequest(me, body);
      if (method === "POST" && path === "/api/friends/accept") return this.friendAccept(me, body);
      if (method === "POST" && path === "/api/friends/decline") return this.friendDecline(me, body);
      if (method === "POST" && path === "/api/friends/remove") return this.friendRemove(me, body);
      if (method === "POST" && path === "/api/invite") return await this.invite(me, body);
      if (method === "POST" && path === "/api/groups") return this.groupCreate(me, body);
      if (method === "POST" && path === "/api/kiste/meme") return this.kisteAddMeme(me, body);
      if (method === "POST" && path === "/api/kiste/card") return this.kisteAddCard(me, body);
      if (method === "POST" && path === "/api/kiste/delete") return this.kisteDelete(body);

      const g = path.match(/^\/api\/groups\/([A-Za-z0-9]+)\/(add|remove|rename|play)$/);
      if (g && method === "POST") {
        const [, groupId, action] = g;
        if (action === "add") return this.groupAdd(me, groupId, body);
        if (action === "remove") return this.groupRemove(me, groupId, body);
        if (action === "rename") return this.groupRename(me, groupId, body);
        if (action === "play") return await this.groupPlay(me, groupId, body);
      }
      return json({ error: "Nicht gefunden" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Serverfehler" }, 500);
    }
  }

  // ================================================================ Auth

  private async register(request: Request): Promise<Response> {
    const body = await readBody(request);
    const username = normalizeUsername(body.username);
    const err = usernameError(username) ?? passwordError(body.password);
    if (err) throw new HttpError(400, err);
    if (this.findUserByName(username)) throw new HttpError(409, "Benutzername ist schon vergeben");

    const user: UserInfo = {
      id: randomId(12),
      username,
      displayName: cleanName(body.displayName) || cleanName(body.username) || username,
      avatar: randomAvatar(Math.random()),
    };
    const pwHash = await hashPassword(body.password as string);
    this.sql.exec(
      "INSERT INTO users (id, username, display_name, pw_hash, created_at, avatar) VALUES (?, ?, ?, ?, ?, ?)",
      user.id,
      user.username,
      user.displayName,
      pwHash,
      Date.now(),
      user.avatar,
    );
    return this.startSession(user, 201);
  }

  private async login(request: Request): Promise<Response> {
    const body = await readBody(request);
    const username = normalizeUsername(body.username);
    const now = Date.now();
    const fails = this.failedLogins.get(username);
    if (fails && fails.count >= LOGIN_MAX_FAILS && fails.until > now) {
      throw new HttpError(429, "Zu viele Versuche – bitte in 15 Minuten nochmal");
    }
    const row = this.findUserByName(username);
    const ok = row && typeof body.password === "string" && (await verifyPassword(body.password, row.pw_hash));
    if (!row || !ok) {
      const f = fails && fails.until > now ? fails : { count: 0, until: 0 };
      this.failedLogins.set(username, { count: f.count + 1, until: now + LOGIN_LOCK_MS });
      throw new HttpError(401, "Benutzername oder Passwort falsch");
    }
    this.failedLogins.delete(username);
    this.sql.exec("DELETE FROM sessions WHERE expires_at < ?", now);
    return this.startSession(toUser(row), 200);
  }

  private async startSession(user: UserInfo, status: number): Promise<Response> {
    const token = randomHex(32);
    this.sql.exec(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
      await sha256(token),
      user.id,
      Date.now() + SESSION_TTL_MS,
    );
    const res = json({ user, state: this.stateFor(user.id) }, status);
    res.headers.append("set-cookie", sessionCookie(token, SESSION_TTL_MS));
    return res;
  }

  /**
   * Konto endgültig löschen (DSGVO: Recht auf Löschung). Zur Bestätigung muss der Nutzer
   * „SCHADE“ eintippen (kein Passwort – das hat man vielleicht vergessen; angemeldet ist man ja).
   * Entfernt Nutzer, Sessions, Freundschaften, Anfragen und Gruppen-Mitgliedschaften
   * (Gruppen ohne Mitglieder verschwinden, sonst übernimmt das älteste Mitglied).
   */
  private async deleteAccount(me: UserInfo, body: Record<string, unknown>): Promise<Response> {
    const confirm = typeof body.confirm === "string" ? body.confirm.trim().toUpperCase() : "";
    if (confirm !== DELETE_CONFIRM_WORD) throw new HttpError(400, `Bitte „${DELETE_CONFIRM_WORD}“ eintippen`);

    // Wer danach eine geänderte Liste sehen muss (vor dem Löschen merken)
    const affected = new Set(this.contactsOf(me.id));
    for (const r of this.sql.exec("SELECT from_id, to_id FROM friend_requests WHERE from_id = ? OR to_id = ?", me.id, me.id)) {
      affected.add(String(r.from_id));
      affected.add(String(r.to_id));
    }
    affected.delete(me.id);

    this.ctx.storage.transactionSync(() => {
      const groupIds = this.sql
        .exec("SELECT group_id FROM group_members WHERE user_id = ?", me.id)
        .toArray()
        .map((r) => String(r.group_id));
      this.sql.exec("DELETE FROM group_members WHERE user_id = ?", me.id);
      for (const groupId of groupIds) {
        const rest = this.memberIds(groupId);
        if (rest.length === 0) this.sql.exec("DELETE FROM groups WHERE id = ?", groupId);
        else this.sql.exec("UPDATE groups SET owner_id = ? WHERE id = ? AND owner_id = ?", rest[0], groupId, me.id);
      }
      this.sql.exec("DELETE FROM friends WHERE user_id = ? OR friend_id = ?", me.id, me.id);
      this.sql.exec("DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?", me.id, me.id);
      this.sql.exec("DELETE FROM sessions WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM users WHERE id = ?", me.id);
      // Beiträge zur Meme-Kiste bleiben (gehören der Runde), aber ohne Bezug zur Person
      this.sql.exec("UPDATE kiste_memes SET by_id = NULL, by_name = 'Gelöschtes Konto' WHERE by_id = ?", me.id);
      this.sql.exec("UPDATE kiste_cards SET by_id = NULL, by_name = 'Gelöschtes Konto' WHERE by_id = ?", me.id);
    });
    // Offene Hubs dieses Kontos (alle Geräte) schließen → Browser verbinden sich als Gast neu
    for (const ws of this.ctx.getWebSockets(me.id)) closeQuietly(ws, 1000, "Konto gelöscht");
    this.notify([...affected]);
    const res = json({ ok: true });
    res.headers.append("set-cookie", sessionCookie("", 0));
    return res;
  }

  private async logout(request: Request): Promise<Response> {
    const token = readCookie(request, SESSION_COOKIE);
    if (token) {
      const hash = await sha256(token);
      const row = this.sql.exec("SELECT user_id FROM sessions WHERE token_hash = ?", hash).toArray()[0];
      this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", hash);
      if (row) {
        const userId = String(row.user_id);
        for (const ws of this.ctx.getWebSockets(userId)) {
          if ((ws.deserializeAttachment() as HubAttachment | null)?.sid === hash) closeQuietly(ws, 1000, "Abgemeldet");
        }
        this.presenceChanged(userId);
      }
    }
    const res = json({ ok: true });
    res.headers.append("set-cookie", sessionCookie("", 0));
    return res;
  }

  private async me(request: Request): Promise<Response> {
    const session = await this.sessionUser(request);
    if (!session) return json({ user: null, state: null });
    const res = json({ user: session.user, state: this.stateFor(session.user.id) });
    // Gleitende Gültigkeit: bei Nutzung verlängern
    if (session.expiresAt - Date.now() < SESSION_TTL_MS / 2) {
      this.sql.exec("UPDATE sessions SET expires_at = ? WHERE token_hash = ?", Date.now() + SESSION_TTL_MS, session.hash);
      res.headers.append("set-cookie", sessionCookie(session.token, SESSION_TTL_MS));
    }
    return res;
  }

  /** Profil ändern: Anzeigename und/oder Profilbild (je nachdem, was mitkommt). */
  private updateMe(me: UserInfo, body: Record<string, unknown>): Response {
    if (body.displayName === undefined && body.avatar === undefined) throw new HttpError(400, "Nichts zu ändern");
    if (body.displayName !== undefined) {
      const name = cleanName(body.displayName);
      if (!name) throw new HttpError(400, "Name darf nicht leer sein");
      this.sql.exec("UPDATE users SET display_name = ? WHERE id = ?", name, me.id);
    }
    if (body.avatar !== undefined) {
      if (!isAvatar(body.avatar)) throw new HttpError(400, "Unbekanntes Profilbild");
      this.sql.exec("UPDATE users SET avatar = ? WHERE id = ?", body.avatar, me.id);
    }
    this.notify([me.id, ...this.contactsOf(me.id)]);
    return json({ ok: true });
  }

  private async sessionUser(
    request: Request,
  ): Promise<{ user: UserInfo; hash: string; token: string; expiresAt: number } | null> {
    const token = readCookie(request, SESSION_COOKIE);
    if (!token || token.length !== 64) return null;
    const hash = await sha256(token);
    const row = this.sql
      .exec(
        `SELECT u.id, u.username, u.display_name, u.pw_hash, u.avatar, s.expires_at FROM sessions s
         JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
        hash,
      )
      .toArray()[0] as (UserRow & { expires_at: number }) | undefined;
    if (!row || row.expires_at < Date.now()) return null;
    return { user: toUser(row), hash, token, expiresAt: row.expires_at };
  }

  private async requireUser(request: Request): Promise<UserInfo> {
    const s = await this.sessionUser(request);
    if (!s) throw new HttpError(401, "Bitte zuerst anmelden");
    return s.user;
  }

  // ================================================================ Meme-Kiste

  /** Alle Memes (ohne Bilddaten) und Karten – neueste zuerst. */
  private kisteList(): Response {
    const list: KisteList = {
      memes: this.sql
        .exec("SELECT id, title, by_name, created_at FROM kiste_memes ORDER BY created_at DESC")
        .toArray()
        .map((r) => ({ id: String(r.id), title: String(r.title), by: String(r.by_name), at: Number(r.created_at) })),
      cards: this.sql
        .exec("SELECT id, kind, text, by_name, created_at FROM kiste_cards ORDER BY created_at DESC")
        .toArray()
        .map((r) => ({
          id: String(r.id),
          kind: r.kind === "q" ? "q" : "a",
          text: String(r.text),
          by: String(r.by_name),
          at: Number(r.created_at),
        })),
    };
    return json(list);
  }

  /** Bild eines Memes ausliefern (ID ist zufällig, Inhalt ändert sich nie → lange cachen). */
  private kisteMeme(id: string): Response {
    if (!isKisteId(id)) return json({ error: "Nicht gefunden" }, 404);
    const row = this.sql.exec("SELECT data FROM kiste_memes WHERE id = ?", id).toArray()[0];
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(row?.data ?? ""));
    if (!m) return json({ error: "Nicht gefunden" }, 404);
    const bin = atob(m[2]);
    const body = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) body[i] = bin.charCodeAt(i);
    return new Response(body, {
      headers: {
        "content-type": m[1],
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  }

  private kisteAddMeme(me: UserInfo, body: Record<string, unknown>): Response {
    const err = memeImageError(body.data);
    if (err) throw new HttpError(400, err);
    const count = Number(this.sql.exec("SELECT COUNT(*) AS n FROM kiste_memes").one().n);
    if (count >= KISTE_MAX_MEMES) throw new HttpError(409, "Die Kiste ist voll – lösch erst ein paar alte Memes");
    const id = randomId(12);
    this.sql.exec(
      "INSERT INTO kiste_memes (id, data, title, by_id, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      body.data as string,
      cleanCardText(body.title, MEME_TITLE_MAX),
      me.id,
      me.displayName,
      Date.now(),
    );
    return json({ ok: true, id }, 201);
  }

  private kisteAddCard(me: UserInfo, body: Record<string, unknown>): Response {
    const text = cleanCardText(body.text);
    const err = cardError(body.kind, text);
    if (err) throw new HttpError(400, err);
    const count = Number(this.sql.exec("SELECT COUNT(*) AS n FROM kiste_cards").one().n);
    if (count >= KISTE_MAX_CARDS) throw new HttpError(409, "Die Kiste ist voll – lösch erst ein paar alte Karten");
    const dupe = this.sql
      .exec("SELECT 1 FROM kiste_cards WHERE kind = ? AND lower(text) = lower(?)", body.kind as string, text)
      .toArray().length;
    if (dupe) throw new HttpError(409, "Diese Karte gibt es schon");
    const id = randomId(12);
    this.sql.exec(
      "INSERT INTO kiste_cards (id, kind, text, by_id, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      body.kind as string,
      text,
      me.id,
      me.displayName,
      Date.now(),
    );
    return json({ ok: true, id }, 201);
  }

  /** Löschen darf jedes Konto (so abgesprochen: gemeinsame Kiste der Freundesrunde). */
  private kisteDelete(body: Record<string, unknown>): Response {
    if (!isKisteId(body.id)) throw new HttpError(400, "Ungültige ID");
    if (body.what === "meme") this.sql.exec("DELETE FROM kiste_memes WHERE id = ?", body.id);
    else if (body.what === "card") this.sql.exec("DELETE FROM kiste_cards WHERE id = ?", body.id);
    else throw new HttpError(400, "Was soll gelöscht werden?");
    return json({ ok: true });
  }

  // ================================================================ Freunde

  private friendRequest(me: UserInfo, body: Record<string, unknown>): Response {
    const target = this.findUserByName(normalizeUsername(body.username));
    if (!target) throw new HttpError(404, "Diesen Benutzernamen gibt es nicht");
    if (target.id === me.id) throw new HttpError(400, "Das bist du selbst 🙂");
    if (this.areFriends(me.id, target.id)) throw new HttpError(409, "Ihr seid schon befreundet");

    // Hat der andere mich schon angefragt? → direkt befreunden
    const reverse = this.sql
      .exec("SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?", target.id, me.id)
      .toArray().length;
    if (reverse) {
      this.makeFriends(me.id, target.id);
      return json({ ok: true, status: "friends" });
    }
    this.sql.exec(
      "INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)",
      me.id,
      target.id,
      Date.now(),
    );
    this.notify([me.id, target.id]);
    return json({ ok: true, status: "requested" });
  }

  private friendAccept(me: UserInfo, body: Record<string, unknown>): Response {
    const from = String(body.userId ?? "");
    const exists = this.sql
      .exec("SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?", from, me.id)
      .toArray().length;
    if (!exists) throw new HttpError(404, "Anfrage nicht gefunden");
    this.makeFriends(me.id, from);
    return json({ ok: true });
  }

  private friendDecline(me: UserInfo, body: Record<string, unknown>): Response {
    const from = String(body.userId ?? "");
    this.sql.exec("DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?", from, me.id);
    this.notify([me.id, from]);
    return json({ ok: true });
  }

  /** Freund entfernen ODER eigene offene Anfrage zurückziehen */
  private friendRemove(me: UserInfo, body: Record<string, unknown>): Response {
    const other = String(body.userId ?? "");
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)",
        me.id,
        other,
        other,
        me.id,
      );
      this.sql.exec("DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?", me.id, other);
    });
    this.notify([me.id, other]);
    return json({ ok: true });
  }

  private makeFriends(a: string, b: string): void {
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("INSERT OR IGNORE INTO friends VALUES (?, ?, ?)", a, b, now);
      this.sql.exec("INSERT OR IGNORE INTO friends VALUES (?, ?, ?)", b, a, now);
      this.sql.exec(
        "DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)",
        a,
        b,
        b,
        a,
      );
    });
    this.notify([a, b]);
  }

  private areFriends(a: string, b: string): boolean {
    return this.sql.exec("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?", a, b).toArray().length > 0;
  }

  // ================================================================ Einladungen

  /** Freund (oder Gruppenmitglied) in einen Raum einladen – kommt als Popup bei ihm an. */
  private async invite(me: UserInfo, body: Record<string, unknown>): Promise<Response> {
    const target = String(body.userId ?? "");
    const code = normalizeCode(String(body.code ?? ""));
    if (!isValidCode(code)) throw new HttpError(400, "Ungültiger Raumcode");
    if (!this.contactsOf(me.id).includes(target)) throw new HttpError(403, "Nur Freunde und Gruppenmitglieder");
    if (!this.isOnline(target)) throw new HttpError(409, "Ist gerade nicht online");
    const info = await roomStub(this.env, code).info();
    const game = info && getGame(info.gameId);
    if (!info || !game) throw new HttpError(404, "Raum nicht gefunden");
    this.push(target, {
      type: "invite",
      from: me,
      gameName: game.meta.name,
      gameIcon: game.meta.icon,
      path: `/spiel/${game.meta.id}/${code}`,
    });
    return json({ ok: true });
  }

  // ================================================================ Gruppen

  private groupCreate(me: UserInfo, body: Record<string, unknown>): Response {
    const name = cleanGroupName(body.name);
    if (!name) throw new HttpError(400, "Gruppenname fehlt");
    const id = randomId(10);
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("INSERT INTO groups (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)", id, name, me.id, now);
      this.sql.exec("INSERT INTO group_members VALUES (?, ?, ?)", id, me.id, now);
    });
    this.notify([me.id]);
    return json({ ok: true, id }, 201);
  }

  /** Mitglied hinzufügen: jedes Mitglied darf eigene Freunde hinzufügen. */
  private groupAdd(me: UserInfo, groupId: string, body: Record<string, unknown>): Response {
    this.requireMember(groupId, me.id);
    const target = String(body.userId ?? "");
    if (!this.areFriends(me.id, target)) throw new HttpError(403, "Du kannst nur eigene Freunde hinzufügen");
    if (this.isMember(groupId, target)) throw new HttpError(409, "Ist schon in der Gruppe");
    if (this.memberIds(groupId).length >= GROUP_MAX_MEMBERS) throw new HttpError(409, "Gruppe ist voll");
    this.sql.exec("INSERT INTO group_members VALUES (?, ?, ?)", groupId, target, Date.now());
    this.notifyGroup(groupId);
    return json({ ok: true });
  }

  /** Mitglied entfernen (nur Ersteller) oder selbst austreten. */
  private groupRemove(me: UserInfo, groupId: string, body: Record<string, unknown>): Response {
    const group = this.requireMember(groupId, me.id);
    const target = String(body.userId ?? me.id);
    if (target !== me.id && group.owner_id !== me.id) throw new HttpError(403, "Nur der Ersteller kann Mitglieder entfernen");
    const before = this.memberIds(groupId);
    this.sql.exec("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", groupId, target);
    const rest = this.memberIds(groupId);
    if (rest.length === 0) {
      this.sql.exec("DELETE FROM groups WHERE id = ?", groupId);
    } else if (group.owner_id === target) {
      this.sql.exec("UPDATE groups SET owner_id = ? WHERE id = ?", rest[0], groupId); // Ältestes Mitglied übernimmt
    }
    this.notify(before);
    return json({ ok: true });
  }

  private groupRename(me: UserInfo, groupId: string, body: Record<string, unknown>): Response {
    this.requireMember(groupId, me.id);
    const name = cleanGroupName(body.name);
    if (!name) throw new HttpError(400, "Gruppenname fehlt");
    this.sql.exec("UPDATE groups SET name = ? WHERE id = ?", name, groupId);
    this.notifyGroup(groupId);
    return json({ ok: true });
  }

  /** Spiel in der Gruppe starten: Raum anlegen + alle Online-Mitglieder holen. */
  private async groupPlay(me: UserInfo, groupId: string, body: Record<string, unknown>): Promise<Response> {
    const group = this.requireMember(groupId, me.id);
    const game = getGame(String(body.gameId ?? ""));
    if (!game) throw new HttpError(404, "Unbekanntes Spiel");
    const room = await createRoom(this.env, game.meta.id, groupId, body.token);
    if (!room.ok) throw new HttpError(room.status, room.error);

    const current: GroupGame = {
      code: room.code,
      gameId: game.meta.id,
      gameName: game.meta.name,
      gameIcon: game.meta.icon,
      startedBy: me.displayName,
      startedAt: Date.now(),
    };
    this.sql.exec("UPDATE groups SET current_game = ? WHERE id = ?", JSON.stringify(current), groupId);
    for (const id of this.memberIds(groupId)) {
      if (id === me.id) continue;
      this.push(id, {
        type: "groupGame",
        groupId,
        groupName: group.name,
        from: me,
        gameName: game.meta.name,
        gameIcon: game.meta.icon,
        path: room.path,
      });
    }
    this.notifyGroup(groupId);
    return json({ ok: true, code: room.code, path: room.path }, 201);
  }

  private requireMember(groupId: string, userId: string): GroupRow {
    const group = this.sql.exec("SELECT * FROM groups WHERE id = ?", groupId).toArray()[0] as GroupRow | undefined;
    if (!group || !this.isMember(groupId, userId)) throw new HttpError(404, "Gruppe nicht gefunden");
    return group;
  }

  private isMember(groupId: string, userId: string): boolean {
    return (
      this.sql.exec("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", groupId, userId).toArray()
        .length > 0
    );
  }

  private memberIds(groupId: string): string[] {
    return this.sql
      .exec("SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at", groupId)
      .toArray()
      .map((r) => String(r.user_id));
  }

  private notifyGroup(groupId: string): void {
    this.notify(this.memberIds(groupId));
  }

  // ================================================================ Hub-WebSocket

  private async hubConnect(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Erwarte WebSocket", { status: 426 });
    // Schutz gegen Cross-Site-WebSocket-Hijacking (Cookies werden mitgeschickt!)
    if (!sameOrigin(request)) return new Response("Ungültige Herkunft", { status: 403 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const rawVisitor = new URL(request.url).searchParams.get("v") ?? "";
    const visitor = /^[a-zA-Z0-9_-]{8,40}$/.test(rawVisitor) ? rawVisitor : crypto.randomUUID();
    const session = await this.sessionUser(request);
    if (!session) {
      // Gast: bekommt nur die Online-Zahl (Konto-Funktionen gibt es nur mit Login)
      this.ctx.acceptWebSocket(server, [HUB_ALL]);
      server.serializeAttachment({ userId: null, sid: null, visitor } satisfies HubAttachment);
      server.send(JSON.stringify({ type: "guest" } satisfies HubMessage));
      this.onlineChanged(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    const userId = session.user.id;
    const wasOnline = this.isOnline(userId);
    this.ctx.acceptWebSocket(server, [userId, HUB_ALL]);
    server.serializeAttachment({ userId, sid: session.hash, visitor } satisfies HubAttachment);
    server.send(JSON.stringify({ type: "state", state: this.stateFor(userId) } satisfies HubMessage));
    if (!wasOnline) this.notify(this.contactsOf(userId));
    this.onlineChanged(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === PING) ws.send(PONG); // Fallback; normalerweise antwortet die Auto-Response
    // Aktionen laufen über HTTP – der Hub ist nur für Push vom Server.
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    closeQuietly(ws, code === 1005 || code === 1006 ? 1000 : code, "bye");
    const att = ws.deserializeAttachment() as HubAttachment | null;
    if (att?.userId) this.presenceChanged(att.userId);
    this.onlineChanged();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011);
  }

  private presenceChanged(userId: string): void {
    if (!this.isOnline(userId)) this.notify(this.contactsOf(userId));
  }

  // ================================================================ Online-Zahl (alle Besucher)

  /** Zuletzt verschickte Zahl (geht beim Schlafen verloren → dann einfach neu senden) */
  private lastOnline = -1;

  /** Besucher mit offenem Hub: angemeldete Nutzer nach Konto, Gäste nach Browser-ID. */
  private onlineCount(): number {
    const seen = new Set<string>();
    for (const ws of this.ctx.getWebSockets(HUB_ALL)) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const att = ws.deserializeAttachment() as HubAttachment | null;
      if (att) seen.add(att.userId ? `u:${att.userId}` : `v:${att.visitor}`);
    }
    return seen.size;
  }

  /** Zahl an alle schicken, wenn sie sich geändert hat; `fresh` bekommt sie immer. */
  private onlineChanged(fresh?: WebSocket): void {
    const count = this.onlineCount();
    const msg = JSON.stringify({ type: "online", count } satisfies HubMessage);
    if (count === this.lastOnline) {
      if (fresh) sendQuietly(fresh, msg);
      return;
    }
    this.lastOnline = count;
    for (const ws of this.ctx.getWebSockets(HUB_ALL)) {
      if (ws.readyState === WebSocket.OPEN) sendQuietly(ws, msg);
    }
  }

  // ================================================================ Zustand & Versand

  private isOnline(userId: string): boolean {
    return this.ctx.getWebSockets(userId).some((ws) => ws.readyState === WebSocket.OPEN);
  }

  /** Alle, deren Online-Status/Name ich sehen kann: Freunde + Mitglieder meiner Gruppen */
  private contactsOf(userId: string): string[] {
    return this.sql
      .exec(
        `SELECT friend_id AS id FROM friends WHERE user_id = ?
         UNION
         SELECT m2.user_id AS id FROM group_members m1
           JOIN group_members m2 ON m2.group_id = m1.group_id
          WHERE m1.user_id = ? AND m2.user_id != ?`,
        userId,
        userId,
        userId,
      )
      .toArray()
      .map((r) => String(r.id));
  }

  private stateFor(userId: string): HubState {
    const meRow = this.sql.exec("SELECT * FROM users WHERE id = ?", userId).toArray()[0] as UserRow;
    const contact = (r: Record<string, SqlStorageValue>): Contact => ({
      ...toUser(r as UserRow),
      online: this.isOnline(String(r.id)),
    });
    const users = (q: string, ...args: SqlStorageValue[]) =>
      this.sql.exec(q, ...args).toArray().map((r) => toUser(r as UserRow));

    const friends = this.sql
      .exec(
        `SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = ? ORDER BY lower(u.display_name)`,
        userId,
      )
      .toArray()
      .map(contact)
      .sort((a, b) => Number(b.online) - Number(a.online));

    const groups: GroupInfo[] = (
      this.sql
        .exec(
          `SELECT g.* FROM group_members m JOIN groups g ON g.id = m.group_id
            WHERE m.user_id = ? ORDER BY lower(g.name)`,
          userId,
        )
        .toArray() as GroupRow[]
    ).map((g) => ({
      id: g.id,
      name: g.name,
      ownerId: g.owner_id,
      currentGame: g.current_game ? (JSON.parse(g.current_game) as GroupGame) : null,
      members: this.sql
        .exec(
          `SELECT u.* FROM group_members m JOIN users u ON u.id = m.user_id
            WHERE m.group_id = ? ORDER BY m.joined_at`,
          g.id,
        )
        .toArray()
        .map(contact),
    }));

    return {
      me: toUser(meRow),
      friends,
      incoming: users(
        `SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = ? ORDER BY r.created_at`,
        userId,
      ),
      outgoing: users(
        `SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.created_at`,
        userId,
      ),
      groups,
    };
  }

  /** Jedem genannten Nutzer, der online ist, seinen aktuellen HubState senden. */
  private notify(userIds: string[]): void {
    for (const id of new Set(userIds)) {
      const sockets = this.ctx.getWebSockets(id).filter((ws) => ws.readyState === WebSocket.OPEN);
      if (!sockets.length) continue;
      const msg = JSON.stringify({ type: "state", state: this.stateFor(id) } satisfies HubMessage);
      for (const ws of sockets) sendQuietly(ws, msg);
    }
  }

  private push(userId: string, msg: HubMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets(userId)) sendQuietly(ws, data);
  }

  private findUserByName(username: string): UserRow | undefined {
    if (!username) return undefined;
    return this.sql.exec("SELECT * FROM users WHERE username = ?", username).toArray()[0] as UserRow | undefined;
  }
}

// ================================================================ Hilfsfunktionen

function toUser(r: UserRow): UserInfo {
  return { id: r.id, username: r.username, displayName: r.display_name, avatar: avatarOf(r.id, r.avatar) };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = await request.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** true, wenn kein Origin-Header da ist (z. B. Skripte) oder er zur eigenen Seite passt. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function sessionCookie(token: string, maxAgeMs: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

function closeQuietly(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, reason);
  } catch {
    /* schon zu */
  }
}

function sendQuietly(ws: WebSocket, data: string): void {
  try {
    ws.send(data);
  } catch {
    /* Verbindung weg */
  }
}

const ID_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomId(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
}

function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

/** Format: pbkdf2$<iterationen>$<salt-hex>$<hash-hex> */
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, iter, saltHex, hashHex] = stored.split("$");
  if (algo !== "pbkdf2") return false;
  const actual = new Uint8Array(await pbkdf2(password, fromHex(saltHex), Number(iter)));
  const expected = fromHex(hashHex);
  return actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected);
}
