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
  RESET_CODE_LENGTH,
  RESET_MAX_ATTEMPTS,
  RESET_TTL_MS,
  type Activity,
  type Contact,
  type GameStat,
  type GroupGame,
  type GroupInfo,
  type HubMessage,
  type HubState,
  type RankEntry,
  type ResetRequest,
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
import {
  INVENTORY_MAX,
  TRUMPS,
  TRUMP_CHANCE,
  TRUMP_LIMIT,
  caseById,
  fullName,
  isSavedDrop,
  isTrump,
  rollDrop,
  rollOfRarity,
  savedValue,
  sellValue,
  skinById,
  trumpDrop,
  type Drop,
  type SavedDrop,
} from "../games/kisten/items";
import { albumBonus, canClaim, summarize } from "../games/kisten/album";
import { DAILY_BUDGET, DAILY_MIN_GAP_MS, berlinDay, nextReset, spend, type DailyInfo } from "../games/kisten/daily";
import { WHEEL_CONSOLATION_CASE, WHEEL_MAX_ITEMS, WHEEL_MIN_ITEMS, WHEEL_MIN_STAKE, WHEEL_PRIZE_CASE, wheelOutcome } from "../games/kisten/wheel";
import { isDay } from "../games/querbeet/rules";
import { isPisteId, PISTEN } from "../games/alpin/rules";

/** Name der einzigen Directory-Instanz */
export const DIRECTORY_NAME = "global";

/** „Spielt gerade“-Einträge, die so lange nicht erneuert wurden, gelten als veraltet */
const PLAYING_TTL_MS = 12 * 60 * 60 * 1000;

const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * PBKDF2-Iterationen. Bewusst moderat, weil der kostenlose Workers-Plan nur sehr wenig
 * CPU-Zeit pro Anfrage erlaubt. Die Zahl wird pro Hash gespeichert → später erhöhbar.
 */
const PBKDF2_ITERATIONS = 10_000;
const LOGIN_MAX_FAILS = 10;
/** Höchstens so viele gespeicherte Gegenstände pro Konto und Spiel (älteste fliegen raus) */
const GAME_ITEMS_MAX = 300;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
/** „Passwort vergessen“: höchstens so viele Anfragen pro Benutzername und Stunde */
const RESET_MAX_STARTS = 5;
const RESET_START_WINDOW_MS = 60 * 60 * 1000;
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

/** Kistenrausch: Freunde erfahren von einer ◆ Trumpfwaffe erst nach der Walze */
const TRUMP_NEWS_DELAY_MS = 9000;

/** Tag aller Hub-Sockets (für die Online-Zählung) */
const HUB_ALL = "hub";

export class Directory extends DurableObject<Env> {
  private sql: SqlStorage;
  /** Kistenrausch: letzte Tageskiste pro Konto (Drosselung, nur im Speicher) */
  private lastDailyOpen = new Map<string, number>();
  private failedLogins = new Map<string, { count: number; until: number }>();
  private resetStarts = new Map<string, { count: number; until: number }>();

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
      // Siege/Partien pro Konto, Spiel und Gruppe ('' = außerhalb einer Gruppe)
      // + „Passwort vergessen“: ein Freund bestätigt das neue Passwort (eine Anfrage pro Konto)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS game_stats (
          user_id TEXT NOT NULL,
          game_id TEXT NOT NULL,
          group_id TEXT NOT NULL DEFAULT '',
          wins INTEGER NOT NULL DEFAULT 0,
          played INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, game_id, group_id))`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS game_stats_group ON game_stats(group_id)");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS password_resets (
          user_id TEXT PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          code TEXT NOT NULL,
          secret_hash TEXT NOT NULL,
          pw_hash TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          confirmed_by TEXT)`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '5')");
      });
    }
    if (version < 6) {
      // Dauerhafte Spiel-Gegenstände im Konto (GameDefinition.takeSaves), z. B. seltene Drops
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS game_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          game_id TEXT NOT NULL,
          data TEXT NOT NULL,
          created_at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS game_items_user ON game_items(user_id, game_id)");
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '6')");
      });
    }
    if (version < 7) {
      // Kistenrausch: Tagesguthaben pro Konto (ausgegeben am Tag `day`, deutsche Zeit)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_wallets (
          user_id TEXT NOT NULL,
          game_id TEXT NOT NULL,
          day TEXT NOT NULL,
          spent INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, game_id))`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '7')");
      });
    }
    if (version < 8) {
      // Kistenrausch: Sparkonto aus Schnellverkäufen (verfällt nicht, anders als das Tagesbudget)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE daily_wallets ADD COLUMN bank INTEGER NOT NULL DEFAULT 0");
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '8')");
      });
    }
    if (version < 9) {
      // „Spielt gerade …“: in welchem Raum ein Konto gerade verbunden ist (meldet der GameRoom)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS playing (
          user_id TEXT PRIMARY KEY,
          code TEXT NOT NULL,
          game_id TEXT NOT NULL,
          joinable INTEGER NOT NULL,
          updated_at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS playing_code ON playing(code)");
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '9')");
      });
    }
    if (version < 10) {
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
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '10')");
      });
    }
    if (version < 11) {
      // Querbeet: Münzen + gekaufte Lackierungen (garages) und Bestwerte der Tagesstrecke (daily_scores)
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS garages (
          user_id TEXT NOT NULL,
          game_id TEXT NOT NULL,
          coins INTEGER NOT NULL DEFAULT 0,
          data TEXT NOT NULL DEFAULT '{}',
          PRIMARY KEY (user_id, game_id))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_scores (
          game_id TEXT NOT NULL,
          day TEXT NOT NULL,
          user_id TEXT NOT NULL,
          score INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (game_id, day, user_id))`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '11')");
      });
    }
    if (version < 12) {
      // Querbeet: alle Lackierungen sind jetzt frei, Münzen gibt es nicht mehr → gespeicherte Garagen löschen
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM garages WHERE game_id = 'querbeet'");
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '12')");
      });
    }
    if (version < 13) {
      // Kistenrausch 2.0: ◆ Trumpfwaffen – jede Nummer (1 … TRUMP_LIMIT) pro Waffe gibt es nur einmal.
      // Einmalig: Konto „jk420“ bekommt 1.000 Münzen (100.000 Cent) aufs Sparkonto (falls es existiert).
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS trump_items (
          skin TEXT NOT NULL,
          serial INTEGER NOT NULL,
          user_id TEXT NOT NULL,
          found_at INTEGER NOT NULL,
          PRIMARY KEY (skin, serial))`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS trump_items_user ON trump_items(user_id)");
        const jk = this.sql
          .exec("SELECT id FROM users WHERE username = 'jk420' OR lower(display_name) = 'jk420' ORDER BY username = 'jk420' DESC LIMIT 1")
          .toArray()[0];
        if (jk) {
          this.sql.exec(
            `INSERT INTO daily_wallets (user_id, game_id, day, spent, bank) VALUES (?, 'kisten', '', 0, 100000)
             ON CONFLICT(user_id, game_id) DO UPDATE SET bank = bank + 100000`,
            String(jk.id),
          );
        }
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '13')");
      });
    }
    if (version < 14) {
      // Kistenrausch: 📖 Sammelalbum – jeder Skin, den ein Konto je besessen hat (Verkaufen nimmt ihn nicht raus),
      // plus abgeholte Album-Belohnungen. Bestehende Inventare zählen gleich mit.
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS kisten_album (
          user_id TEXT NOT NULL,
          skin TEXT NOT NULL,
          found_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, skin))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS kisten_album_rewards (
          user_id TEXT NOT NULL,
          reward TEXT NOT NULL,
          amount INTEGER NOT NULL,
          claimed_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, reward))`);
        for (const r of this.sql.exec("SELECT user_id, data, created_at FROM game_items WHERE game_id = 'kisten'").toArray()) {
          let skin: unknown = null;
          try {
            skin = (JSON.parse(String(r.data)) as { skin?: unknown })?.skin;
          } catch {
            /* kaputt */
          }
          if (typeof skin !== "string" || !skinById(skin)) continue;
          this.sql.exec(
            "INSERT OR IGNORE INTO kisten_album (user_id, skin, found_at) VALUES (?, ?, ?)",
            String(r.user_id),
            skin,
            Number(r.created_at) || 0,
          );
        }
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '14')");
      });
    }
    if (version < 15) {
      // Alpine Rush: Bestzeit pro Konto und Piste
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`CREATE TABLE IF NOT EXISTS best_times (
          game_id TEXT NOT NULL,
          track TEXT NOT NULL,
          user_id TEXT NOT NULL,
          ms INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (game_id, track, user_id))`);
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '15')");
      });
    }
    if (version < 16) {
      // Einmalig: Konto „Raucher37115“ bekommt 1.000 Münzen (100.000 Cent) aufs Kistenrausch-Sparkonto (falls es existiert).
      this.ctx.storage.transactionSync(() => {
        const user = this.sql
          .exec(
            "SELECT id FROM users WHERE username = 'raucher37115' OR lower(display_name) = 'raucher37115' ORDER BY username = 'raucher37115' DESC LIMIT 1",
          )
          .toArray()[0];
        if (user) {
          this.sql.exec(
            `INSERT INTO daily_wallets (user_id, game_id, day, spent, bank) VALUES (?, 'kisten', '', 0, 100000)
             ON CONFLICT(user_id, game_id) DO UPDATE SET bank = bank + 100000`,
            String(user.id),
          );
        }
        this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '16')");
      });
    }
    // Spätere Änderungen: `if (version < 17) { … ; schema = 17 }` – nie alte Blöcke ändern.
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

  // ================================================================ Spiel-Sammlungen (RPC vom GameRoom)

  /** Gegenstände dauerhaft im Konto ablegen (GameDefinition.takeSaves). */
  async saveGameItems(gameId: string, items: { userId: string; data: string }[]): Promise<void> {
    if (!getGame(gameId)?.takeSaves || !Array.isArray(items)) return;
    this.ctx.storage.transactionSync(() => {
      if (gameId === "kisten") return this.saveKistenPrizes(items);
      if (gameId === "querbeet") return this.saveQuerbeet(items);
      if (gameId === "alpin") return this.saveAlpin(items);
      this.insertGameItems(gameId, items);
    });
  }

  /** Einträge anlegen + Obergrenze durchsetzen (innerhalb einer Transaktion aufrufen). Liefert die neuen IDs. */
  private insertGameItems(gameId: string, items: { userId: string; data: string }[], trim = true): number[] {
    const now = Date.now();
    const touched = new Set<string>();
    const ids: number[] = [];
    for (const it of items.slice(0, 200)) {
      if (typeof it?.userId !== "string" || typeof it.data !== "string" || it.data.length > 2048) continue;
      if (!this.sql.exec("SELECT 1 FROM users WHERE id = ?", it.userId).toArray().length) continue;
      const row = this.sql
        .exec(
          "INSERT INTO game_items (user_id, game_id, data, created_at) VALUES (?, ?, ?, ?) RETURNING id",
          it.userId,
          gameId,
          it.data,
          now,
        )
        .toArray()[0];
      ids.push(Number(row?.id ?? 0));
      touched.add(it.userId);
    }
    // Obergrenze pro Konto und Spiel: älteste fliegen raus
    if (trim) for (const userId of touched) {
      this.sql.exec(
        `DELETE FROM game_items WHERE user_id = ? AND game_id = ? AND id NOT IN
         (SELECT id FROM game_items WHERE user_id = ? AND game_id = ? ORDER BY id DESC LIMIT ?)`,
        userId,
        gameId,
        userId,
        gameId,
        GAME_ITEMS_MAX,
      );
    }
    return ids;
  }

  // ================================================================ Querbeet: Tagesstrecke
  // Bestwerte kommen aus dem Raum (takeSaves → {score, day}). Lackierungen sind frei wählbar;
  // Die Tabelle `garages` (Schema v11) ist seit v12 leer und wird nicht mehr benutzt.

  /** Ergebnisse aus dem Raum: Bestwert der Tagesstrecke merken */
  private saveQuerbeet(items: { userId: string; data: string }[]): void {
    const now = Date.now();
    for (const it of items.slice(0, 200)) {
      if (typeof it?.userId !== "string" || typeof it.data !== "string" || it.data.length > 2048) continue;
      if (!this.sql.exec("SELECT 1 FROM users WHERE id = ?", it.userId).toArray().length) continue;
      let d: { score?: unknown; day?: unknown } = {};
      try {
        d = JSON.parse(it.data) as typeof d;
      } catch {
        continue;
      }
      const score = typeof d.score === "number" && Number.isFinite(d.score) ? Math.max(0, Math.floor(d.score)) : 0;
      if (isDay(d.day) && score > 0) {
        this.sql.exec(
          `INSERT INTO daily_scores (game_id, day, user_id, score, updated_at) VALUES ('querbeet', ?, ?, ?, ?)
           ON CONFLICT(game_id, day, user_id) DO UPDATE SET score = MAX(score, excluded.score), updated_at = excluded.updated_at`,
          d.day,
          it.userId,
          score,
          now,
        );
      }
    }
    // Alte Tage braucht niemand mehr
    this.sql.exec("DELETE FROM daily_scores WHERE day < ?", berlinDay(now - 14 * 24 * 3600 * 1000));
  }

  /** Heutige Tagesrangliste (ich, Freunde, Mitglieder meiner Gruppen) */
  private querbeetInfo(userId: string): Response {
    const day = berlinDay(Date.now());
    const circle = [userId, ...this.contactsOf(userId)];
    const rows = this.sql
      .exec(
        `SELECT u.*, d.score FROM daily_scores d JOIN users u ON u.id = d.user_id
          WHERE d.game_id = 'querbeet' AND d.day = ? AND d.user_id IN (${circle.map(() => "?").join(",")})
          ORDER BY d.score DESC LIMIT 50`,
        day,
        ...circle,
      )
      .toArray();
    const daily = rows.map((r) => ({ ...toUser(r as UserRow), score: Number(r.score), me: r.id === userId }));
    return json({ day, daily });
  }

  // ================================================================ Alpine Rush: Bestzeiten

  /** Ergebnisse aus dem Raum (takeSaves → {piste, ms}): nur die schnellste Zeit pro Piste bleibt */
  private saveAlpin(items: { userId: string; data: string }[]): void {
    for (const it of items.slice(0, 200)) {
      if (typeof it?.userId !== "string" || typeof it.data !== "string" || it.data.length > 2048) continue;
      let d: { piste?: unknown; ms?: unknown } = {};
      try {
        d = JSON.parse(it.data) as typeof d;
      } catch {
        continue;
      }
      if (!isPisteId(d.piste) || typeof d.ms !== "number" || !(d.ms >= PISTEN[d.piste].minMs) || d.ms > 3_600_000) continue;
      if (!this.sql.exec("SELECT 1 FROM users WHERE id = ?", it.userId).toArray().length) continue;
      this.sql.exec(
        `INSERT INTO best_times (game_id, track, user_id, ms, updated_at) VALUES ('alpin', ?, ?, ?, ?)
         ON CONFLICT(game_id, track, user_id) DO UPDATE SET ms = excluded.ms, updated_at = excluded.updated_at WHERE excluded.ms < best_times.ms`,
        d.piste,
        it.userId,
        Math.round(d.ms),
        Date.now(),
      );
    }
  }

  /** Bestzeiten pro Piste (ich, Freunde, Mitglieder meiner Gruppen) */
  private alpinInfo(userId: string): Response {
    const circle = [userId, ...this.contactsOf(userId)];
    const rows = this.sql
      .exec(
        `SELECT u.*, b.track, b.ms FROM best_times b JOIN users u ON u.id = b.user_id
          WHERE b.game_id = 'alpin' AND b.user_id IN (${circle.map(() => "?").join(",")})
          ORDER BY b.ms LIMIT 400`,
        ...circle,
      )
      .toArray();
    return json({ times: rows.map((r) => ({ ...toUser(r as UserRow), piste: String(r.track), ms: Number(r.ms), me: r.id === userId })) });
  }

  // ================================================================ Kistenrausch: Münzen + Inventar
  // Münzen gehören zum Konto, nicht zum Raum → Öffnen, Schnellverkauf und Glücksrad laufen hier
  // (würfeln mit crypto, abbuchen, Items direkt ins Inventar). Regeln/Katalog: games/kisten/*.

  private kistenWallet(userId: string, now: number): { day: string; dailyLeft: number; bank: number } {
    const day = berlinDay(now);
    const row = this.sql
      .exec("SELECT day, spent, bank FROM daily_wallets WHERE user_id = ? AND game_id = 'kisten'", userId)
      .toArray()[0];
    const spent = row && String(row.day) === day ? Number(row.spent) : 0;
    return { day, dailyLeft: Math.max(0, DAILY_BUDGET - spent), bank: row ? Number(row.bank) : 0 };
  }

  private kistenWalletWrite(userId: string, day: string, dailyLeft: number, bank: number): void {
    this.sql.exec(
      `INSERT INTO daily_wallets (user_id, game_id, day, spent, bank) VALUES (?, 'kisten', ?, ?, ?)
       ON CONFLICT(user_id, game_id) DO UPDATE SET day = excluded.day, spent = excluded.spent, bank = excluded.bank`,
      userId,
      day,
      DAILY_BUDGET - dailyLeft,
      bank,
    );
  }

  private kistenItemCount(userId: string): number {
    return Number(
      this.sql.exec("SELECT COUNT(*) AS n FROM game_items WHERE user_id = ? AND game_id = 'kisten'", userId).toArray()[0]?.n ?? 0,
    );
  }

  private kistenInfo(userId: string, now = Date.now()): DailyInfo {
    const w = this.kistenWallet(userId, now);
    return {
      balance: w.dailyLeft + w.bank,
      daily: w.dailyLeft,
      bank: w.bank,
      budget: DAILY_BUDGET,
      resetAt: nextReset(now),
      items: this.kistenItemCount(userId),
      itemsMax: INVENTORY_MAX,
      trumps: this.trumpTaken(),
      album: this.albumSummary(userId),
    };
  }

  // ---------------------------------------------------------------- 📖 Sammelalbum (games/kisten/album.ts)

  /** Skin ins Album (innerhalb der Transaktion). true = war neu. */
  private albumAdd(userId: string, skin: string, now: number): boolean {
    if (this.sql.exec("SELECT 1 FROM kisten_album WHERE user_id = ? AND skin = ?", userId, skin).toArray().length) return false;
    this.sql.exec("INSERT INTO kisten_album (user_id, skin, found_at) VALUES (?, ?, ?)", userId, skin, now);
    return true;
  }

  private albumSkins(userId: string): string[] {
    return this.sql.exec("SELECT skin FROM kisten_album WHERE user_id = ? ORDER BY found_at", userId).toArray().map((r) => String(r.skin));
  }

  private albumSummary(userId: string) {
    const claimed = this.sql.exec("SELECT reward FROM kisten_album_rewards WHERE user_id = ?", userId).toArray().map((r) => String(r.reward));
    return summarize(this.albumSkins(userId), claimed);
  }

  /** POST /api/me/kisten/album/claim {reward} → { reward, amount, ...DailyInfo } – Belohnung aufs Sparkonto */
  private albumClaim(me: UserInfo, body: Record<string, unknown>): Response {
    const reward = typeof body.reward === "string" ? body.reward : "";
    const now = Date.now();
    let amount = 0;
    this.ctx.storage.transactionSync(() => {
      if (!canClaim(this.albumSummary(me.id), reward)) throw new HttpError(400, "Diese Belohnung gibt's (noch) nicht");
      amount = albumBonus(reward);
      this.sql.exec(
        "INSERT INTO kisten_album_rewards (user_id, reward, amount, claimed_at) VALUES (?, ?, ?, ?)",
        me.id,
        reward,
        amount,
        now,
      );
      const w = this.kistenWallet(me.id, now);
      this.kistenWalletWrite(me.id, w.day, w.dailyLeft, w.bank + amount);
    });
    return json({ reward, amount, ...this.kistenInfo(me.id, now) });
  }

  /** ◆ Trumpf: wie viele Exemplare jeder Waffe schon vergeben sind */
  private trumpTaken(): { skin: string; taken: number }[] {
    const counts = new Map<string, number>();
    for (const r of this.sql.exec("SELECT skin, COUNT(*) AS n FROM trump_items GROUP BY skin")) {
      counts.set(String(r.skin), Number(r.n));
    }
    return TRUMPS.map((t) => ({ skin: t.id, taken: counts.get(t.id) ?? 0 }));
  }

  /**
   * ◆ Trumpf ziehen (innerhalb der Transaktion): freie Waffe zufällig, nächste freie Nummer.
   * Liefert null, wenn alle Exemplare vergeben sind.
   */
  private trumpClaim(userId: string, rnd: () => number, now: number): { skin: string; serial: number } | null {
    const free = this.trumpTaken().filter((t) => t.taken < TRUMP_LIMIT);
    if (!free.length) return null;
    const pick = free[Math.min(free.length - 1, Math.floor(rnd() * free.length))];
    const used = new Set(
      this.sql.exec("SELECT serial FROM trump_items WHERE skin = ?", pick.skin).toArray().map((r) => Number(r.serial)),
    );
    let serial = 1;
    while (used.has(serial)) serial++;
    if (serial > TRUMP_LIMIT) return null;
    this.sql.exec("INSERT INTO trump_items (skin, serial, user_id, found_at) VALUES (?, ?, ?, ?)", pick.skin, serial, userId, now);
    return { skin: pick.skin, serial };
  }

  /** Eigene Inventar-Items laden (IDs geprüft, Daten geprüft) */
  private kistenOwnItems(userId: string, ids: unknown, max: number): { id: number; data: SavedDrop }[] {
    if (!Array.isArray(ids) || !ids.length || ids.length > max) throw new HttpError(400, "Ungültige Auswahl");
    const clean = [...new Set(ids)];
    if (clean.length !== ids.length || !clean.every((i) => typeof i === "number" && Number.isInteger(i))) {
      throw new HttpError(400, "Ungültige Auswahl");
    }
    const rows = this.sql
      .exec(
        `SELECT id, data FROM game_items WHERE user_id = ? AND game_id = 'kisten' AND id IN (${clean.map(() => "?").join(",")})`,
        userId,
        ...(clean as number[]),
      )
      .toArray();
    if (rows.length !== clean.length) throw new HttpError(400, "Item nicht (mehr) im Inventar");
    return rows.map((r) => {
      let data: unknown = null;
      try {
        data = JSON.parse(String(r.data));
      } catch {
        /* kaputt */
      }
      if (!isSavedDrop(data)) throw new HttpError(400, "Kaputtes Item");
      return { id: Number(r.id), data };
    });
  }

  private kistenDeleteItems(userId: string, ids: number[]): void {
    this.sql.exec(
      `DELETE FROM game_items WHERE user_id = ? AND game_id = 'kisten' AND id IN (${ids.map(() => "?").join(",")})`,
      userId,
      ...ids,
    );
  }

  private kistenInsert(userId: string, drop: Drop): number {
    const { id: _id, ...data } = drop;
    return this.insertGameItems("kisten", [{ userId, data: JSON.stringify(data) }], false)[0] ?? 0;
  }

  private kistenThrottle(userId: string, now: number): void {
    if (now - (this.lastDailyOpen.get(userId) ?? 0) < DAILY_MIN_GAP_MS) throw new HttpError(429, "Langsam – die Walze dreht noch");
    this.lastDailyOpen.set(userId, now);
  }

  /** Duell-Gewinne (RPC vom Raum): ins Inventar; was über die Obergrenze geht, wird verkauft */
  private saveKistenPrizes(items: { userId: string; data: string }[]): void {
    const now = Date.now();
    for (const it of items.slice(0, 200)) {
      if (typeof it?.userId !== "string" || typeof it.data !== "string" || it.data.length > 2048) continue;
      if (!this.sql.exec("SELECT 1 FROM users WHERE id = ?", it.userId).toArray().length) continue;
      let data: unknown = null;
      try {
        data = JSON.parse(it.data);
      } catch {
        continue;
      }
      if (!isSavedDrop(data)) continue;
      // Gewonnen ist gewonnen: zählt fürs Album, auch wenn es wegen voller Tasche verkauft wird
      this.albumAdd(it.userId, data.skin, now);
      if (this.kistenItemCount(it.userId) < INVENTORY_MAX) {
        this.insertGameItems("kisten", [it], false);
        continue;
      }
      const w = this.kistenWallet(it.userId, now);
      this.kistenWalletWrite(it.userId, w.day, w.dailyLeft, w.bank + sellValue(data));
    }
  }

  /** POST /api/me/kisten/open {case} → { drop, itemId, ...DailyInfo } – jedes Item kommt ins Inventar */
  private kistenOpen(me: UserInfo, body: Record<string, unknown>): Response {
    const c = typeof body.case === "string" ? caseById(body.case) : undefined;
    if (!c) throw new HttpError(400, "Unbekannte Kiste");
    const now = Date.now();
    const w = this.kistenWallet(me.id, now);
    const after = spend(w.dailyLeft, w.bank, c.price);
    if (!after) throw new HttpError(400, "Nicht genug Münzen – verkauf was oder komm morgen wieder!");
    if (this.kistenItemCount(me.id) >= INVENTORY_MAX) {
      throw new HttpError(400, `Inventar voll (${INVENTORY_MAX}) – verkauf oder verwerte erst ein paar Items`);
    }
    this.kistenThrottle(me.id, now);

    const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const dropId = Math.floor(rnd() * 1e9);
    let drop: Drop = rollDrop(c.id, rnd, dropId, now);
    const trumpRoll = rnd() < TRUMP_CHANCE;
    let itemId = 0;
    let fresh = false;
    this.ctx.storage.transactionSync(() => {
      // ◆ Trumpf nur, solange noch ein Exemplar frei ist (sonst bleibt der normale Drop)
      const claim = trumpRoll ? this.trumpClaim(me.id, rnd, now) : null;
      if (claim) drop = trumpDrop(claim.skin, claim.serial, c.id, rnd, dropId, now);
      this.kistenWalletWrite(me.id, w.day, after.dailyLeft, after.bank);
      itemId = this.kistenInsert(me.id, drop);
      fresh = this.albumAdd(me.id, drop.skin, now);
    });
    if (drop.serial) {
      // Alle Kontakte erfahren es (nach dem Walzen-Ende ist es eh kein Geheimnis mehr)
      const skin = skinById(drop.skin);
      for (const id of this.contactsOf(me.id)) {
        // erst zeigen, wenn die Walze beim Finder steht (kein Spoiler am Nachbartisch)
        const showAt = now + TRUMP_NEWS_DELAY_MS;
        this.push(id, { type: "trump", from: me, item: skin ? fullName(skin) : "Trumpfwaffe", serial: drop.serial, limit: TRUMP_LIMIT, showAt });
      }
    }
    return json({ drop, itemId, fresh, ...this.kistenInfo(me.id, now) });
  }

  /** POST /api/me/kisten/sell {ids} → { sold, amount, ...DailyInfo } – Schnellverkauf aufs Sparkonto */
  private kistenSell(me: UserInfo, body: Record<string, unknown>): Response {
    const items = this.kistenOwnItems(me.id, body.ids, INVENTORY_MAX);
    if (items.some((it) => isTrump(it.data.skin))) throw new HttpError(400, "◆ Trumpfwaffen kann man nicht verkaufen");
    const amount = items.reduce((s, it) => s + sellValue(it.data), 0);
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      const w = this.kistenWallet(me.id, now);
      this.kistenDeleteItems(me.id, items.map((i) => i.id));
      this.kistenWalletWrite(me.id, w.day, w.dailyLeft, w.bank + amount);
    });
    return json({ sold: items.length, amount, ...this.kistenInfo(me.id, now) });
  }

  /** POST /api/me/kisten/wheel {ids} → { roll, stake, rarity, drop, itemId, ...DailyInfo } – Glücksrad */
  private kistenWheel(me: UserInfo, body: Record<string, unknown>): Response {
    const items = this.kistenOwnItems(me.id, body.ids, WHEEL_MAX_ITEMS);
    if (items.length < WHEEL_MIN_ITEMS) throw new HttpError(400, `Mindestens ${WHEEL_MIN_ITEMS} Items einwerfen`);
    if (items.some((it) => isTrump(it.data.skin))) throw new HttpError(400, "◆ Trumpfwaffen gehören nicht ins Glücksrad");
    const now = Date.now();
    const stake = items.reduce((s, it) => s + savedValue(it.data), 0);
    if (stake < WHEEL_MIN_STAKE) throw new HttpError(400, "Zu wenig Wert – wirf mehr Items ein");
    const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const roll = rnd();
    const rarity = wheelOutcome(stake, roll);
    const drop = rollOfRarity(rarity > 0 ? WHEEL_PRIZE_CASE : WHEEL_CONSOLATION_CASE, rarity, rnd, Math.floor(rnd() * 1e9), now);
    let itemId = 0;
    let fresh = false;
    this.ctx.storage.transactionSync(() => {
      this.kistenDeleteItems(me.id, items.map((i) => i.id));
      itemId = this.kistenInsert(me.id, drop);
      fresh = this.albumAdd(me.id, drop.skin, now);
    });
    return json({ roll, stake, rarity, drop, itemId, fresh, ...this.kistenInfo(me.id, now) });
  }

  // ================================================================ Spielt gerade (RPC vom GameRoom)

  /**
   * Ein Raum meldet, welche Konten gerade darin verbunden sind (leer = niemand / Raum weg).
   * Kontakte der Betroffenen bekommen ihren HubState neu („Spielt gerade …“).
   */
  async roomPresence(code: string, gameId: string, joinable: boolean, userIds: string[]): Promise<void> {
    if (!isValidCode(code) || !Array.isArray(userIds)) return;
    const game = getGame(gameId);
    const ids = game ? userIds.filter((u) => typeof u === "string").slice(0, 50) : [];
    const before = new Map<string, number>();
    for (const r of this.sql.exec("SELECT user_id, joinable FROM playing WHERE code = ?", code)) {
      before.set(String(r.user_id), Number(r.joinable));
    }
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM playing WHERE code = ?", code);
      for (const id of ids) {
        this.sql.exec(
          "INSERT OR REPLACE INTO playing (user_id, code, game_id, joinable, updated_at) VALUES (?, ?, ?, ?, ?)",
          id,
          code,
          gameId,
          joinable ? 1 : 0,
          now,
        );
      }
    });
    const changed = new Set<string>();
    for (const id of ids) if (before.get(id) !== (joinable ? 1 : 0)) changed.add(id);
    for (const id of before.keys()) if (!ids.includes(id)) changed.add(id);
    const affected: string[] = [];
    for (const id of changed) affected.push(...this.contactsOf(id));
    this.notify(affected);
  }

  /** Antwort des Hosts auf eine Beitrittsanfrage an den Anfragenden weitergeben */
  async joinAnswer(userId: string, accepted: boolean, text: string, path: string | null): Promise<void> {
    if (typeof userId !== "string") return;
    this.push(userId, { type: "joinAnswer", accepted: !!accepted, text: String(text).slice(0, 120), path: accepted ? path : null });
  }

  /** „Mitspielen?“ – Anfrage an den Raum, in dem ein Freund gerade ist. Der Host entscheidet. */
  private async joinRequest(me: UserInfo, body: Record<string, unknown>): Promise<Response> {
    const target = String(body.userId ?? "");
    if (!this.contactsOf(me.id).includes(target)) throw new HttpError(403, "Nur Freunde und Gruppenmitglieder");
    const row = this.activityRow(target);
    if (!row) throw new HttpError(404, "Spielt gerade nicht");
    if (!Number(row.joinable)) throw new HttpError(409, "Das Spiel läuft schon – warte, bis die Runde vorbei ist");
    const error = await roomStub(this.env, String(row.code)).joinRequest({
      userId: me.id,
      name: me.displayName,
      avatar: me.avatar,
    });
    if (error) throw new HttpError(409, error);
    return json({ ok: true });
  }

  /** Aktueller Raum eines Kontos (nur wenn online und frisch gemeldet) */
  private activityRow(userId: string): Record<string, SqlStorageValue> | null {
    if (!this.isOnline(userId)) return null;
    const row = this.sql.exec("SELECT * FROM playing WHERE user_id = ?", userId).toArray()[0];
    return row && Number(row.updated_at) > Date.now() - PLAYING_TTL_MS ? row : null;
  }

  private activityOf(userId: string): Activity | null {
    const row = this.activityRow(userId);
    const game = row && getGame(String(row.game_id));
    if (!row || !game) return null;
    return { gameId: game.meta.id, gameName: game.meta.name, gameIcon: game.meta.icon, joinable: !!Number(row.joinable) };
  }

  // ================================================================ Siege (RPC vom GameRoom)

  /** Konto zum Login-Cookie (für den Raum: wem gehört dieser Platz?) – null = Gast */
  async accountForSession(token: string): Promise<string | null> {
    if (typeof token !== "string" || token.length !== 64) return null;
    const row = this.sql
      .exec("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?", await sha256(token))
      .toArray()[0];
    return row && Number(row.expires_at) > Date.now() ? String(row.user_id) : null;
  }

  /**
   * Ergebnis einer beendeten Partie eintragen: jedes beteiligte Konto +1 Partie,
   * Gewinner +1 Sieg. Partien aus einer Gruppe zählen zusätzlich für deren Rangliste.
   */
  async recordResult(gameId: string, groupId: string | null, entries: { userId: string; won: boolean }[]): Promise<void> {
    if (!getGame(gameId) || !Array.isArray(entries)) return;
    const group = groupId ? this.sql.exec("SELECT id FROM groups WHERE id = ?", groupId).toArray()[0] : undefined;
    const touched: string[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const e of entries.slice(0, 50)) {
        if (typeof e?.userId !== "string" || !this.sql.exec("SELECT 1 FROM users WHERE id = ?", e.userId).toArray().length) {
          continue;
        }
        const gid = group && this.isMember(String(group.id), e.userId) ? String(group.id) : "";
        this.sql.exec(
          `INSERT INTO game_stats (user_id, game_id, group_id, wins, played) VALUES (?, ?, ?, ?, 1)
           ON CONFLICT(user_id, game_id, group_id) DO UPDATE SET wins = wins + excluded.wins, played = played + 1`,
          e.userId,
          gameId,
          gid,
          e.won ? 1 : 0,
        );
        touched.push(e.userId);
      }
    });
    if (!touched.length) return;
    // Profil der Spieler + Ranglisten aller ihrer Gruppen aktualisieren
    this.notify([...touched, ...touched.flatMap((id) => this.contactsOf(id))]);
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
      if (method === "POST" && path === "/api/auth/reset/start") return await this.resetStart(request);
      if (method === "POST" && path === "/api/auth/reset/status") return await this.resetStatus(request);
      if (method === "POST" && path === "/api/auth/reset/cancel") return await this.resetCancel(request);

      const me = await this.requireUser(request);
      const body = method === "POST" ? await readBody(request) : {};

      if (method === "POST" && path === "/api/me") return this.updateMe(me, body);
      if (method === "GET" && path === "/api/me/kisten") return json(this.kistenInfo(me.id));
      if (method === "POST" && path === "/api/me/kisten/open") return this.kistenOpen(me, body);
      if (method === "POST" && path === "/api/me/kisten/sell") return this.kistenSell(me, body);
      if (method === "POST" && path === "/api/me/kisten/wheel") return this.kistenWheel(me, body);
      if (method === "GET" && path === "/api/me/kisten/album") return json({ skins: this.albumSkins(me.id), ...this.kistenInfo(me.id) });
      if (method === "POST" && path === "/api/me/kisten/album/claim") return this.albumClaim(me, body);
      if (method === "GET" && path === "/api/me/querbeet") return this.querbeetInfo(me.id);
      if (method === "GET" && path === "/api/me/alpin") return this.alpinInfo(me.id);
      if (method === "GET" && path === "/api/me/items") return this.gameItems(me, url.searchParams.get("game"));
      if (method === "POST" && path === "/api/me/items/delete") return this.gameItemDelete(me, body);
      if (method === "POST" && path === "/api/me/delete") return await this.deleteAccount(me, body);
      if (method === "POST" && path === "/api/me/reset-cancel") return this.resetOwnerCancel(me);
      if (method === "POST" && path === "/api/friends/reset/confirm") return this.resetConfirm(me, body);
      if (method === "POST" && path === "/api/friends/reset/decline") return this.resetDecline(me, body);
      if (method === "POST" && path === "/api/friends/request") return this.friendRequest(me, body);
      if (method === "POST" && path === "/api/friends/accept") return this.friendAccept(me, body);
      if (method === "POST" && path === "/api/friends/decline") return this.friendDecline(me, body);
      if (method === "POST" && path === "/api/friends/remove") return this.friendRemove(me, body);
      if (method === "POST" && path === "/api/friends/join") return await this.joinRequest(me, body);
      if (method === "POST" && path === "/api/invite") return await this.invite(me, body);
      if (method === "POST" && path === "/api/groups") return this.groupCreate(me, body);
      if (method === "POST" && path === "/api/kiste/meme") return this.kisteAddMeme(me, body);
      if (method === "POST" && path === "/api/kiste/card") return this.kisteAddCard(me, body);
      if (method === "POST" && path === "/api/kiste/delete") return this.kisteDelete(body);

      const g = path.match(/^\/api\/groups\/([A-Za-z0-9]+)\/(add|remove|rename|play|delete)$/);
      if (g && method === "POST") {
        const [, groupId, action] = g;
        if (action === "add") return this.groupAdd(me, groupId, body);
        if (action === "remove") return this.groupRemove(me, groupId, body);
        if (action === "rename") return this.groupRename(me, groupId, body);
        if (action === "play") return await this.groupPlay(me, groupId, body);
        if (action === "delete") return this.groupDelete(me, groupId, body);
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

  private async startSession(user: UserInfo, status: number, extra: Record<string, unknown> = {}): Promise<Response> {
    const token = randomHex(32);
    this.sql.exec(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
      await sha256(token),
      user.id,
      Date.now() + SESSION_TTL_MS,
    );
    const res = json({ ...extra, user, state: this.stateFor(user.id) }, status);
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
      this.sql.exec("DELETE FROM game_stats WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM game_items WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM daily_wallets WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM garages WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM daily_scores WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM best_times WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM kisten_album WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM kisten_album_rewards WHERE user_id = ?", me.id);
      // Trumpf-Nummern des Kontos werden wieder frei (das Item ist ja mit weg)
      this.sql.exec("DELETE FROM trump_items WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM password_resets WHERE user_id = ?", me.id);
      this.sql.exec("DELETE FROM playing WHERE user_id = ?", me.id);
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

  /** GET /api/me/items?game=<id> – gespeicherte Spiel-Gegenstände (neueste zuerst) */
  private gameItems(me: UserInfo, gameId: string | null): Response {
    if (!gameId || !getGame(gameId)) throw new HttpError(400, "Unbekanntes Spiel");
    const items = this.sql
      .exec(
        "SELECT id, data, created_at FROM game_items WHERE user_id = ? AND game_id = ? ORDER BY id DESC",
        me.id,
        gameId,
      )
      .toArray()
      .map((r) => {
        let data: unknown = null;
        try {
          data = JSON.parse(String(r.data));
        } catch {
          /* kaputt → null */
        }
        return { id: Number(r.id), data, createdAt: Number(r.created_at) };
      });
    return json({ items });
  }

  /** POST /api/me/items/delete {id} – einen eigenen Gegenstand entfernen */
  private gameItemDelete(me: UserInfo, body: Record<string, unknown>): Response {
    const id = body.id;
    if (typeof id !== "number" || !Number.isInteger(id)) throw new HttpError(400, "Ungültige ID");
    const row = this.sql.exec("SELECT game_id, data FROM game_items WHERE id = ? AND user_id = ?", id, me.id).toArray()[0];
    // ◆ Trumpf-Nummern sind einmalig → nicht wegwerfbar
    if (row && String(row.game_id) === "kisten" && String(row.data).includes('"skin":"trumpf.')) {
      throw new HttpError(400, "◆ Trumpfwaffen kann man nicht wegwerfen");
    }
    this.sql.exec("DELETE FROM game_items WHERE id = ? AND user_id = ?", id, me.id);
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

  // ================================================================ Passwort vergessen
  //
  // Ablauf: Wer sein Passwort vergessen hat, gibt Benutzername + NEUES Passwort ein und
  // bekommt einen 6-stelligen Code angezeigt. Ein Freund sieht die Anfrage (Hub + Popup)
  // und tippt den Code ein, den er vom Betroffenen selbst gesagt bekommt. Erst dann gilt
  // das neue Passwort; alle alten Sitzungen werden beendet. Der wartende Browser fragt mit
  // einem geheimen Schlüssel nach (`status`) und wird danach direkt angemeldet.

  private async resetStart(request: Request): Promise<Response> {
    const body = await readBody(request);
    const username = normalizeUsername(body.username);
    const pwErr = passwordError(body.password);
    if (pwErr) throw new HttpError(400, pwErr);
    const now = Date.now();
    const starts = this.resetStarts.get(username);
    const s = starts && starts.until > now ? starts : { count: 0, until: now + RESET_START_WINDOW_MS };
    if (s.count >= RESET_MAX_STARTS) throw new HttpError(429, "Zu viele Anfragen – bitte später nochmal");
    this.resetStarts.set(username, { count: s.count + 1, until: s.until });

    const row = this.findUserByName(username);
    if (!row) throw new HttpError(404, "Diesen Benutzernamen gibt es nicht");
    const friendIds = this.friendIds(row.id);
    if (!friendIds.length) {
      throw new HttpError(409, "Dein Konto hat noch keine Freunde, die das bestätigen könnten");
    }

    const id = randomId(16);
    const secret = randomHex(32);
    const code = randomDigits(RESET_CODE_LENGTH);
    const expiresAt = now + RESET_TTL_MS;
    const pwHash = await hashPassword(body.password as string);
    this.sql.exec("DELETE FROM password_resets WHERE expires_at < ?", now);
    this.sql.exec(
      `INSERT OR REPLACE INTO password_resets (user_id, id, code, secret_hash, pw_hash, expires_at, attempts, confirmed_by)
       VALUES (?, ?, ?, ?, ?, ?, 0, NULL)`,
      row.id,
      id,
      code,
      await sha256(secret),
      pwHash,
      expiresAt,
    );
    const user = toUser(row);
    for (const f of friendIds) this.push(f, { type: "resetRequest", from: user });
    this.push(row.id, { type: "resetWarning" }); // falls das Konto noch irgendwo angemeldet ist
    this.notify([row.id, ...friendIds]);
    return json({ id, secret, code, expiresAt }, 201);
  }

  /** Anfrage des wartenden Browsers (id + geheimer Schlüssel) holen – oder null */
  private async resetBySecret(body: Record<string, unknown>) {
    const id = typeof body.id === "string" ? body.id : "";
    const secret = typeof body.secret === "string" ? body.secret : "";
    if (!id || secret.length !== 64) return null;
    const row = this.sql.exec("SELECT * FROM password_resets WHERE id = ?", id).toArray()[0];
    if (!row || row.secret_hash !== (await sha256(secret))) return null;
    return row;
  }

  private async resetStatus(request: Request): Promise<Response> {
    const row = await this.resetBySecret(await readBody(request));
    if (!row) return json({ status: "gone" });
    const userId = String(row.user_id);
    if (row.confirmed_by) {
      this.sql.exec("DELETE FROM password_resets WHERE user_id = ?", userId);
      const user = this.sql.exec("SELECT * FROM users WHERE id = ?", userId).toArray()[0] as UserRow | undefined;
      if (!user) return json({ status: "gone" });
      return this.startSession(toUser(user), 200, { status: "done" });
    }
    if (Number(row.expires_at) < Date.now()) {
      this.sql.exec("DELETE FROM password_resets WHERE user_id = ?", userId);
      this.notify([userId, ...this.friendIds(userId)]);
      return json({ status: "gone" });
    }
    return json({ status: "pending", expiresAt: Number(row.expires_at) });
  }

  private async resetCancel(request: Request): Promise<Response> {
    const row = await this.resetBySecret(await readBody(request));
    if (row) this.dropReset(String(row.user_id));
    return json({ ok: true });
  }

  /** „Das war ich nicht“ – der angemeldete Kontoinhaber bricht eine Anfrage ab */
  private resetOwnerCancel(me: UserInfo): Response {
    this.dropReset(me.id);
    return json({ ok: true });
  }

  /** Freund tippt den Code ein, den er vom Betroffenen bekommen hat */
  private resetConfirm(me: UserInfo, body: Record<string, unknown>): Response {
    const target = String(body.userId ?? "");
    const row = this.openReset(target);
    if (!row || target === me.id || !this.areFriends(me.id, target)) {
      throw new HttpError(404, "Anfrage nicht gefunden oder abgelaufen");
    }
    const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
    if (code !== String(row.code)) {
      const attempts = Number(row.attempts) + 1;
      if (attempts >= RESET_MAX_ATTEMPTS) {
        this.dropReset(target);
        throw new HttpError(400, "Code falsch – die Anfrage wurde abgebrochen");
      }
      this.sql.exec("UPDATE password_resets SET attempts = ? WHERE user_id = ?", attempts, target);
      throw new HttpError(400, `Code falsch – noch ${RESET_MAX_ATTEMPTS - attempts} Versuche`);
    }
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE users SET pw_hash = ? WHERE id = ?", String(row.pw_hash), target);
      this.sql.exec("DELETE FROM sessions WHERE user_id = ?", target);
      // Bleibt kurz liegen, bis der wartende Browser sich die Anmeldung abholt
      this.sql.exec(
        "UPDATE password_resets SET confirmed_by = ?, expires_at = ? WHERE user_id = ?",
        me.id,
        Date.now() + RESET_TTL_MS,
        target,
      );
    });
    const user = this.sql.exec("SELECT username FROM users WHERE id = ?", target).toArray()[0];
    if (user) this.failedLogins.delete(String(user.username));
    // Alte Sitzungen sind ungültig → offene Hubs dieses Kontos schließen (verbinden als Gast neu)
    for (const ws of this.ctx.getWebSockets(target)) closeQuietly(ws, 1000, "Passwort geändert");
    this.notify(this.friendIds(target));
    return json({ ok: true });
  }

  /** Freund lehnt ab („Das war nicht …“) → Anfrage verfällt für alle */
  private resetDecline(me: UserInfo, body: Record<string, unknown>): Response {
    const target = String(body.userId ?? "");
    if (this.openReset(target) && this.areFriends(me.id, target)) this.dropReset(target);
    return json({ ok: true });
  }

  /** Offene (unbestätigte, nicht abgelaufene) Anfrage eines Kontos */
  private openReset(userId: string): Record<string, SqlStorageValue> | undefined {
    return this.sql
      .exec(
        "SELECT * FROM password_resets WHERE user_id = ? AND confirmed_by IS NULL AND expires_at > ?",
        userId,
        Date.now(),
      )
      .toArray()[0];
  }

  private dropReset(userId: string): void {
    this.sql.exec("DELETE FROM password_resets WHERE user_id = ?", userId);
    this.notify([userId, ...this.friendIds(userId)]);
  }

  private friendIds(userId: string): string[] {
    return this.sql
      .exec("SELECT friend_id FROM friends WHERE user_id = ?", userId)
      .toArray()
      .map((r) => String(r.friend_id));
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

  /** Gruppe ganz löschen (nur der Ersteller; Bestätigungswort wie beim Konto). Mitglieder bekommen die neue Liste. */
  private groupDelete(me: UserInfo, groupId: string, body: Record<string, unknown>): Response {
    const group = this.requireMember(groupId, me.id);
    if (group.owner_id !== me.id) throw new HttpError(403, "Nur der Ersteller kann die Gruppe löschen");
    if (String(body.confirm ?? "").trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
      throw new HttpError(400, `Bitte „${DELETE_CONFIRM_WORD}“ eintippen`);
    }
    const members = this.memberIds(groupId);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM group_members WHERE group_id = ?", groupId);
      // Siege aus der Gruppe bleiben im Profil: in „ohne Gruppe“ ('') übernehmen, dann Gruppenzeilen löschen
      this.sql.exec(
        `INSERT INTO game_stats (user_id, game_id, group_id, wins, played)
           SELECT user_id, game_id, '', wins, played FROM game_stats WHERE group_id = ? AND true
         ON CONFLICT(user_id, game_id, group_id) DO UPDATE SET wins = wins + excluded.wins, played = played + excluded.played`,
        groupId,
      );
      this.sql.exec("DELETE FROM game_stats WHERE group_id = ?", groupId);
      this.sql.exec("DELETE FROM groups WHERE id = ?", groupId);
    });
    for (const id of members) {
      if (id !== me.id) this.push(id, { type: "groupDeleted", groupName: group.name, by: me.displayName });
    }
    this.notify(members);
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
    const now = Date.now();
    const meRow = this.sql.exec("SELECT * FROM users WHERE id = ?", userId).toArray()[0] as UserRow;
    const contact = (r: Record<string, SqlStorageValue>): Contact => ({
      ...toUser(r as UserRow),
      online: this.isOnline(String(r.id)),
      playing: this.activityOf(String(r.id)),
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
      ranking: this.ranking(g.id),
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
      resetRequests: this.sql
        .exec(
          `SELECT u.*, r.expires_at FROM friends f
             JOIN password_resets r ON r.user_id = f.friend_id
             JOIN users u ON u.id = r.user_id
            WHERE f.user_id = ? AND r.confirmed_by IS NULL AND r.expires_at > ?
            ORDER BY r.expires_at`,
          userId,
          now,
        )
        .toArray()
        .map((r): ResetRequest => ({ user: toUser(r as UserRow), expiresAt: Number(r.expires_at) })),
      myReset: Number(this.openReset(userId)?.expires_at ?? 0) || null,
      stats: this.statsFor(userId),
    };
  }

  /** Siege/Partien aller Mitglieder einer Gruppe – in der Gruppe und insgesamt */
  private ranking(groupId: string): RankEntry[] {
    return this.sql
      .exec(
        `SELECT m.user_id,
                COALESCE(SUM(CASE WHEN s.group_id = ? THEN s.wins END), 0) AS gw,
                COALESCE(SUM(CASE WHEN s.group_id = ? THEN s.played END), 0) AS gp,
                COALESCE(SUM(s.wins), 0) AS tw,
                COALESCE(SUM(s.played), 0) AS tp
           FROM group_members m LEFT JOIN game_stats s ON s.user_id = m.user_id
          WHERE m.group_id = ?
          GROUP BY m.user_id`,
        groupId,
        groupId,
        groupId,
      )
      .toArray()
      .map((r) => ({
        userId: String(r.user_id),
        groupWins: Number(r.gw),
        groupPlayed: Number(r.gp),
        totalWins: Number(r.tw),
        totalPlayed: Number(r.tp),
      }));
  }

  /** Eigene Siege fürs Profil (alle Spiele, mit und ohne Gruppe) */
  private statsFor(userId: string): HubState["stats"] {
    const byGame: GameStat[] = [];
    for (const r of this.sql.exec(
      "SELECT game_id, SUM(wins) AS w, SUM(played) AS p FROM game_stats WHERE user_id = ? GROUP BY game_id",
      userId,
    )) {
      const game = getGame(String(r.game_id));
      if (!game) continue;
      byGame.push({
        gameId: game.meta.id,
        gameName: game.meta.name,
        gameIcon: game.meta.icon,
        wins: Number(r.w),
        played: Number(r.p),
      });
    }
    byGame.sort((a, b) => b.wins - a.wins || b.played - a.played || a.gameName.localeCompare(b.gameName));
    return {
      wins: byGame.reduce((n, g) => n + g.wins, 0),
      played: byGame.reduce((n, g) => n + g.played, 0),
      byGame,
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

/** Zufällige Ziffernfolge (z. B. Bestätigungscode), ohne Modulo-Verzerrung */
function randomDigits(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      if (b < 250 && out.length < length) out += String(b % 10);
    }
  }
  return out;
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
