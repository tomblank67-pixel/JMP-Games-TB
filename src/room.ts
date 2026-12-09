/**
 * GameRoom – ein Durable Object pro Raum (Schlüssel = Raumcode).
 *
 * - Hält den kompletten Raum- und Spielzustand (nur hier, nie im Browser).
 * - Nutzt die WebSocket Hibernation API: Das Objekt darf „einschlafen“,
 *   während Verbindungen offen bleiben. Beim Aufwachen wird der Zustand
 *   im Konstruktor aus dem (SQLite-)Storage geladen.
 * - Heartbeat (ping/pong) beantwortet Cloudflare automatisch, ohne das Objekt zu wecken.
 */
import { DurableObject } from "cloudflare:workers";
import { getGame } from "../games/registry";
import type { AnyGame, GameContext, GameResult, Player } from "../games/types";
import {
  CloseCode,
  PING,
  PONG,
  RELAY_MAX_BYTES,
  cleanName,
  type ClientMessage,
  type PublicPlayer,
  type RoomPhase,
  type RoomSnapshot,
  type ServerMessage,
} from "../shared/protocol";
import { DIRECTORY_NAME } from "./directory";
import { STATS_MIN_PLAYERS, isAvatar } from "../shared/account";
import type { Env } from "./env";

interface StoredPlayer extends Player {
  /** Geheimes Token aus dem localStorage des Browsers – identifiziert den Spieler beim Reconnect. */
  token: string;
  /** Profilbild für den Wartebereich (null/fehlt = Gast). Vom Browser gemeldet, nur Deko. */
  avatar?: string | null;
  /** Konto hinter diesem Platz (aus dem Login-Cookie) – für Siege und Spiel-Sammlungen, nie an Browser senden */
  userId?: string | null;
}

interface RoomState {
  code: string;
  gameId: string;
  /** Raum wurde aus einer Gruppe heraus gestartet */
  groupId?: string | null;
  /** Token des Erstellers: wird Host, auch wenn andere vor ihm ankommen */
  hostToken?: string | null;
  createdAt: number;
  lastActivity: number;
  phase: RoomPhase;
  hostId: string | null;
  players: StoredPlayer[];
  nextPlayerNum: number;
  /** Spieler der laufenden Partie (fest ab Spielstart) */
  matchPlayers: Player[];
  gameState: unknown;
  result: GameResult | null;
  version: number;
  /** Übertrag aus der letzten Partie (GameDefinition.carryOver), z. B. ein Foto */
  carry?: unknown;
  /** Offene Beitrittsanfragen („Spielt gerade … → Mitspielen?“) – der Host entscheidet */
  joinRequests?: StoredJoinRequest[];
  /** Konten, deren Anfrage der Host abgelehnt hat (keine neue Anfrage in diesem Raum) */
  declined?: string[];
}

interface StoredJoinRequest {
  id: string;
  userId: string;
  name: string;
  avatar: string | null;
}

const JOIN_REQUESTS_MAX = 10;

/** Was an jedem WebSocket hängt (übersteht Hibernation). */
interface SocketAttachment {
  playerId: string;
}

const STORAGE_KEY = "room";
/** Raum wird gelöscht, wenn so lange niemand verbunden war bzw. nichts passiert ist. */
const IDLE_TTL_MS = 6 * 60 * 60 * 1000;

export class GameRoom extends DurableObject<Env> {
  private room: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Heartbeat ohne Aufwachen: Client sendet "ping", Cloudflare antwortet "pong".
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // Zustand laden (läuft auch nach jedem Aufwachen aus der Hibernation).
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>(STORAGE_KEY)) ?? null;
    });
  }

  // ---------------------------------------------------------------- RPC (vom Worker)

  /** Raum anlegen. Liefert false, wenn der Code schon vergeben ist. */
  async create(
    code: string,
    gameId: string,
    groupId: string | null = null,
    hostToken: string | null = null,
  ): Promise<boolean> {
    if (this.room) return false;
    const now = Date.now();
    this.room = {
      code,
      gameId,
      groupId,
      hostToken,
      createdAt: now,
      lastActivity: now,
      phase: "lobby",
      hostId: null,
      players: [],
      nextPlayerNum: 1,
      matchPlayers: [],
      gameState: null,
      result: null,
      version: 0,
    };
    await this.save();
    return true;
  }

  /** Öffentliche Kurzinfo (für "Raum beitreten per Code"). */
  async info(): Promise<{ code: string; gameId: string; phase: RoomPhase; players: number } | null> {
    if (!this.room) return null;
    return {
      code: this.room.code,
      gameId: this.room.gameId,
      phase: this.room.phase,
      players: this.room.players.length,
    };
  }

  /**
   * Datei eines Spiels (GameDefinition.getAsset), z. B. ein hochgeladenes Foto.
   * Nur Bilder; liegt im Spielzustand und verschwindet mit dem Raum.
   */
  async asset(key: string): Promise<{ type: string; body: Uint8Array } | null> {
    const room = this.room;
    if (!room || room.gameState === null || room.gameState === undefined) return null;
    const game = getGame(room.gameId);
    if (!game?.getAsset) return null;
    let url: string | null;
    try {
      url = game.getAsset(room.gameState, key);
    } catch (e) {
      console.error("getAsset", e);
      return null;
    }
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url ?? "");
    if (!m) return null;
    const bin = atob(m[2]);
    const body = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) body[i] = bin.charCodeAt(i);
    return { type: m[1], body };
  }

  /**
   * Beitrittsanfrage eines Freundes (über Directory, „Spielt gerade … → Mitspielen?“).
   * Rückgabe: Fehlertext oder null. Der Host sieht die Anfrage im Wartebereich.
   */
  async joinRequest(req: { userId: string; name: string; avatar: string | null }): Promise<string | null> {
    const room = this.room;
    const game = room && getGame(room.gameId);
    if (!room || !game) return "Raum nicht gefunden";
    if (room.phase !== "lobby") return "Das Spiel läuft schon";
    if (room.players.length >= game.meta.maxPlayers) return "Der Raum ist voll";
    if (room.players.some((p) => p.userId === req.userId)) return "Du bist schon im Raum";
    if (room.declined?.includes(req.userId)) return "Der Host hat deine Anfrage abgelehnt";
    const list = (room.joinRequests ?? []).filter((r) => r.userId !== req.userId);
    if (list.length >= JOIN_REQUESTS_MAX) return "Gerade zu viele Anfragen – versuch es gleich nochmal";
    list.push({
      id: crypto.randomUUID().slice(0, 8),
      userId: req.userId,
      name: cleanName(req.name) || "Freund",
      avatar: isAvatar(req.avatar) ? req.avatar : null,
    });
    room.joinRequests = list;
    await this.touchAndBroadcast();
    return null;
  }

  // ---------------------------------------------------------------- WebSocket-Verbindung

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Erwarte WebSocket", { status: 426 });
    }
    const url = new URL(request.url);
    const token = url.searchParams.get("token") ?? "";
    const name = cleanName(url.searchParams.get("name")) || "Gast";
    const rawAvatar = url.searchParams.get("avatar");
    const avatar = isAvatar(rawAvatar) ? rawAvatar : null;
    // Angemeldet? Dann zählt ein Sieg auf diesem Platz für das Konto (Profil, Ranglisten)
    const userId = await this.accountOf(request);

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    const reject = (code: number, message: string): Response => {
      // Akzeptieren, Fehler senden, schließen – so kann der Browser die Meldung anzeigen.
      server.accept();
      server.send(JSON.stringify({ type: "error", message } satisfies ServerMessage));
      server.close(code, message);
      return new Response(null, { status: 101, webSocket: client });
    };

    const room = this.room;
    if (!room) return reject(CloseCode.ROOM_NOT_FOUND, "Raum nicht gefunden");
    const game = getGame(room.gameId);
    if (!game) return reject(CloseCode.ROOM_NOT_FOUND, "Spiel nicht gefunden");
    if (token.length < 16 || token.length > 128) return reject(CloseCode.BAD_REQUEST, "Ungültiges Token");

    let player = room.players.find((p) => p.token === token);
    if (player) {
      // Reconnect: alte Verbindungen desselben Spielers (z. B. anderer Tab) ersetzen.
      for (const old of this.ctx.getWebSockets(player.id)) {
        try {
          old.close(CloseCode.REPLACED, "In anderem Fenster geöffnet");
        } catch {
          /* schon zu */
        }
      }
      if (name && name !== player.name) player.name = name;
      player.avatar = avatar;
      player.userId = userId;
      if (token === room.hostToken && room.phase === "lobby") room.hostId = player.id;
    } else {
      if (room.phase !== "lobby") return reject(CloseCode.ALREADY_STARTED, "Das Spiel läuft bereits");
      if (room.players.length >= game.meta.maxPlayers) return reject(CloseCode.ROOM_FULL, "Der Raum ist voll");
      player = { id: `p${room.nextPlayerNum++}`, name, seat: room.players.length, token, avatar, userId };
      room.players.push(player);
      if (!room.hostId || token === room.hostToken) room.hostId = player.id;
    }

    // Schon drin → eigene offene Beitrittsanfrage erledigt
    if (userId && room.joinRequests?.length) room.joinRequests = room.joinRequests.filter((r) => r.userId !== userId);

    // Hibernation API: acceptWebSocket statt server.accept(). Tag = Spieler-ID.
    this.ctx.acceptWebSocket(server, [player.id]);
    server.serializeAttachment({ playerId: player.id } satisfies SocketAttachment);

    await this.touchAndBroadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const room = this.room;
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!room || !att || typeof raw !== "string") return;
    if (raw === PING) {
      ws.send(PONG); // Fallback, falls die Auto-Response nicht gegriffen hat
      return;
    }
    if (raw.length > 64 * 1024) return this.sendError(ws, "Nachricht zu groß");

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return this.sendError(ws, "Ungültige Nachricht");
    }
    const game = getGame(room.gameId);
    const me = room.players.find((p) => p.id === att.playerId);
    if (!game || !me) return;

    // Echtzeit-Daten: nur weiterreichen – kein Speichern, kein Snapshot.
    if (msg?.type === "relay") return this.relay(room, me.id, msg, raw.length);

    const error = this.handle(room, game, me, msg, ws);
    if (error) return this.sendError(ws, error);
    await this.touchAndBroadcast();
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye");
    } catch {
      /* schon geschlossen */
    }
    await this.touchAndBroadcast();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011);
  }

  /**
   * Alarm: (1) Zeitlimit des Spiels (nextDeadline → onTimeout),
   * (2) Aufräumen – Raum löschen, wenn lange nichts passiert ist und niemand verbunden ist.
   */
  async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return void (await this.ctx.storage.deleteAll());

    const game = getGame(room.gameId);
    const deadline = game ? this.deadline(room, game) : null;
    if (game?.onTimeout && deadline !== null && Date.now() >= deadline) {
      try {
        room.gameState = game.onTimeout(room.gameState, this.context(room));
        this.checkEnd(room, game);
      } catch (e) {
        console.error("onTimeout", e);
      }
      await this.touchAndBroadcast(); // speichert und plant den nächsten Alarm
      return;
    }

    const idleUntil = room.lastActivity + IDLE_TTL_MS;
    if (Date.now() < idleUntil || this.openSockets().length > 0 || deadline !== null) {
      await this.scheduleAlarm(Math.max(idleUntil, Date.now() + IDLE_TTL_MS / 6));
      return;
    }
    this.lastCode = room.code;
    this.room = null;
    this.reportPresence(null, null); // Freunde sehen niemanden mehr hier spielen
    await this.ctx.storage.deleteAll();
  }

  /** Zeitlimit des laufenden Spiels (oder null). */
  private deadline(room: RoomState, game: AnyGame): number | null {
    if (room.phase !== "playing" || !game.nextDeadline || !game.onTimeout) return null;
    try {
      const d = game.nextDeadline(room.gameState, this.context(room));
      return typeof d === "number" && Number.isFinite(d) ? d : null;
    } catch (e) {
      console.error("nextDeadline", e);
      return null;
    }
  }

  /** Nächsten Alarm setzen: frühestens Spiel-Zeitlimit, sonst Aufräum-Zeitpunkt. */
  private async scheduleAlarm(idleAt: number): Promise<void> {
    const room = this.room;
    if (!room) return;
    const game = getGame(room.gameId);
    const deadline = game ? this.deadline(room, game) : null;
    // Mindestens 1 s Abstand, falls ein Spiel ein Zeitlimit in der Vergangenheit meldet.
    const target = deadline !== null ? Math.max(Math.min(deadline, idleAt), Date.now() + 1000) : idleAt;
    if ((await this.ctx.storage.getAlarm()) !== target) await this.ctx.storage.setAlarm(target);
  }

  // ---------------------------------------------------------------- Spielablauf

  /** Verarbeitet eine Client-Nachricht. Rückgabe: Fehlermeldung oder null. */
  private handle(room: RoomState, game: AnyGame, me: StoredPlayer, msg: ClientMessage, ws: WebSocket): string | null {
    const isHost = room.hostId === me.id;
    switch (msg?.type) {
      case "rename": {
        const name = cleanName(msg.name);
        if (!name) return "Name darf nicht leer sein";
        me.name = name;
        for (const p of room.matchPlayers) if (p.id === me.id) p.name = name;
        return null;
      }
      case "avatar": {
        if (msg.avatar !== null && !isAvatar(msg.avatar)) return "Unbekanntes Profilbild";
        me.avatar = msg.avatar;
        return null;
      }
      case "start": {
        if (!isHost) return "Nur der Host kann starten";
        if (room.phase !== "lobby") return "Spiel läuft bereits";
        if (room.players.length < game.meta.minPlayers) return `Mindestens ${game.meta.minPlayers} Spieler nötig`;
        room.matchPlayers = room.players.map(({ id, name, seat }) => ({ id, name, seat }));
        room.gameState = game.setup(this.context(room));
        room.result = null;
        room.phase = "playing";
        // Offene Beitrittsanfragen erledigen sich – Bescheid geben
        for (const r of room.joinRequests ?? []) this.answerJoin(room, r, false, "Das Spiel hat schon angefangen");
        room.joinRequests = [];
        this.checkEnd(room, game);
        // Für „Beliebt“ mitzählen – im Hintergrund, Fehler egal
        const dir = this.directory();
        this.ctx.waitUntil(dir.recordPlay(game.meta.id).catch(() => {}));
        return null;
      }
      case "move": {
        if (room.phase !== "playing") return "Das Spiel läuft gerade nicht";
        if (!room.matchPlayers.some((p) => p.id === me.id)) return "Du spielst nicht mit";
        const ctx = this.context(room);
        let error: string | null;
        try {
          error = game.validateMove(room.gameState, me.id, msg.move, ctx);
        } catch (e) {
          console.error("validateMove", e);
          return "Ungültiger Zug";
        }
        if (error) return error;
        room.gameState = game.applyMove(room.gameState, me.id, msg.move, ctx);
        this.checkEnd(room, game);
        return null;
      }
      case "backToLobby": {
        if (!isHost) return "Nur der Host kann das";
        if (room.phase !== "finished") return "Das Spiel ist noch nicht vorbei";
        this.toLobby(room, game);
        return null;
      }
      case "endRound": {
        if (!isHost) return "Nur der Host kann das";
        if (room.phase !== "playing") return "Es läuft gerade keine Runde";
        this.toLobby(room, game);
        return null;
      }
      case "joinAnswer": {
        if (!isHost) return "Nur der Host kann das";
        if (room.phase !== "lobby") return "Nur im Wartebereich möglich";
        const req = room.joinRequests?.find((r) => r.id === msg.id);
        if (!req) return "Anfrage nicht mehr da";
        if (msg.accept && room.players.length >= game.meta.maxPlayers) return "Der Raum ist voll";
        room.joinRequests = room.joinRequests!.filter((r) => r !== req);
        if (!msg.accept) room.declined = [...(room.declined ?? []), req.userId].slice(-50);
        this.answerJoin(room, req, msg.accept === true, `${me.name} ${msg.accept ? "lässt dich mitspielen" : "hat abgelehnt"}`);
        return null;
      }
      case "kick": {
        if (!isHost) return "Nur der Host kann Spieler entfernen";
        if (msg.playerId === me.id) return "Du kannst dich nicht selbst entfernen";
        const target = room.players.find((p) => p.id === msg.playerId);
        if (!target) return "Spieler nicht gefunden";
        const inMatch = room.phase === "playing" && room.matchPlayers.some((p) => p.id === target.id);
        this.removePlayer(room, target.id, CloseCode.KICKED, "Vom Host entfernt");
        if (!inMatch) return null;
        if (msg.endRound === true) {
          this.toLobby(room, game); // Runde neu, ohne den Entfernten
        } else if (game.kickMove !== undefined) {
          // Spiel läuft ohne ihn weiter (z. B. zählt als Aufgeben)
          const ctx = this.context(room);
          try {
            if (game.validateMove(room.gameState, target.id, game.kickMove, ctx) === null) {
              room.gameState = game.applyMove(room.gameState, target.id, game.kickMove, ctx);
              this.checkEnd(room, game);
            }
          } catch (e) {
            console.error("kickMove", e);
          }
        }
        // sonst: Platz im Spiel bleibt leer (Zeitlimits/Bots des Spiels übernehmen)
        return null;
      }
      case "leave": {
        if (room.phase !== "lobby") {
          // Während des Spiels bleibt der Platz reserviert (Reconnect möglich).
          ws.close(CloseCode.LEFT, "Raum verlassen");
          return null;
        }
        this.removePlayer(room, me.id, CloseCode.LEFT, "Raum verlassen");
        return null;
      }
      default:
        return "Unbekannte Nachricht";
    }
  }

  /** Partie beenden und zurück in den Wartebereich (Übertrag für „Nochmal spielen“ merken). */
  private toLobby(room: RoomState, game: AnyGame): void {
    room.phase = "lobby";
    try {
      room.carry = game.carryOver && room.gameState != null ? game.carryOver(room.gameState) : null;
    } catch (e) {
      console.error("carryOver", e);
      room.carry = null;
    }
    room.gameState = null;
    room.result = null;
    room.matchPlayers = [];
  }

  /** Antwort auf eine Beitrittsanfrage per Hub an den Anfragenden schicken (im Hintergrund). */
  private answerJoin(room: RoomState, req: StoredJoinRequest, accepted: boolean, text: string): void {
    const path = accepted ? `/spiel/${room.gameId}/${room.code}` : null;
    this.ctx.waitUntil(this.directory().joinAnswer(req.userId, accepted, text, path).catch(() => {}));
  }

  private directory() {
    return this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName(DIRECTORY_NAME));
  }

  /** Zuletzt ans Directory gemeldeter „Spielt gerade“-Stand (nur im Speicher; nach dem Aufwachen einmal neu). */
  private presenceKey: string | null = null;

  /** Welche angemeldeten Spieler gerade verbunden sind → Freunde sehen „Spielt gerade …“. */
  private reportPresence(room: RoomState | null, game: AnyGame | null): void {
    const online = new Set(
      this.openSockets().map((ws) => (ws.deserializeAttachment() as SocketAttachment | null)?.playerId),
    );
    const users = room
      ? [...new Set(room.players.filter((p) => p.userId && online.has(p.id)).map((p) => p.userId!))].sort()
      : [];
    const joinable = !!room && !!game && room.phase === "lobby" && room.players.length < game.meta.maxPlayers;
    const key = `${joinable}|${users.join(",")}`;
    if (key === this.presenceKey) return;
    this.presenceKey = key;
    const code = room?.code ?? this.lastCode;
    if (!code) return;
    this.ctx.waitUntil(
      this.directory()
        .roomPresence(code, room?.gameId ?? "", joinable, users)
        .catch(() => {
          this.presenceKey = null; // beim nächsten Mal erneut versuchen
        }),
    );
  }

  /** Raumcode merken, damit beim Löschen noch abgemeldet werden kann */
  private lastCode: string | null = null;

  /** Relay-Nachricht an andere Teilnehmer der laufenden Partie weiterreichen. */
  private relay(room: RoomState, from: string, msg: { data: unknown; to?: string }, size: number): void {
    if (room.phase !== "playing" || size > RELAY_MAX_BYTES) return;
    if (!room.matchPlayers.some((p) => p.id === from)) return;
    const out = JSON.stringify({ type: "relay", from, data: msg.data } satisfies ServerMessage);
    const targets = typeof msg.to === "string" ? this.ctx.getWebSockets(msg.to) : this.openSockets();
    for (const ws of targets) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att || att.playerId === from || ws.readyState !== WebSocket.OPEN) continue;
      try {
        ws.send(out);
      } catch {
        /* egal – Echtzeit-Daten dürfen verloren gehen */
      }
    }
  }

  private checkEnd(room: RoomState, game: AnyGame): void {
    const result = game.getResult(room.gameState, this.context(room));
    if (result) {
      room.result = result;
      room.phase = "finished";
      this.recordResult(room, game, result);
    }
  }

  /** Siege/Partien der angemeldeten Mitspieler ans Directory melden (im Hintergrund). */
  private recordResult(room: RoomState, game: AnyGame, result: GameResult): void {
    if (room.matchPlayers.length < STATS_MIN_PLAYERS) return; // allein gegen Bots zählt nicht
    const winners = new Set(Array.isArray(result.winners) ? result.winners : []);
    const byUser = new Map<string, boolean>(); // ein Konto auf zwei Plätzen zählt einmal
    for (const mp of room.matchPlayers) {
      const userId = room.players.find((p) => p.id === mp.id)?.userId;
      if (userId) byUser.set(userId, (byUser.get(userId) ?? false) || winners.has(mp.id));
    }
    if (!byUser.size) return;
    const entries = [...byUser].map(([userId, won]) => ({ userId, won }));
    const dir = this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName(DIRECTORY_NAME));
    this.ctx.waitUntil(dir.recordResult(game.meta.id, room.groupId ?? null, entries).catch(() => {}));
  }

  /** Konto-ID zum Login-Cookie `sid` (oder null, auch bei Fehlern) */
  private async accountOf(request: Request): Promise<string | null> {
    const m = /(?:^|;\s*)sid=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("Cookie") ?? "");
    if (!m) return null;
    try {
      const dir = this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName(DIRECTORY_NAME));
      return await dir.accountForSession(m[1]);
    } catch {
      return null;
    }
  }

  private removePlayer(room: RoomState, playerId: string, closeCode: number, reason: string): void {
    room.players = room.players.filter((p) => p.id !== playerId);
    room.players.forEach((p, i) => (p.seat = i));
    if (room.hostId === playerId) room.hostId = room.players[0]?.id ?? null;
    for (const ws of this.ctx.getWebSockets(playerId)) {
      try {
        ws.close(closeCode, reason);
      } catch {
        /* egal */
      }
    }
  }

  /** Einträge fürs Konto (GameDefinition.takeSaves) einsammeln und im Directory speichern. */
  private flushSaves(room: RoomState): void {
    const game = getGame(room.gameId);
    if (!game?.takeSaves || room.gameState === null || room.gameState === undefined) return;
    let saves: { playerId: string; data: unknown }[];
    try {
      saves = game.takeSaves(room.gameState);
    } catch (e) {
      console.error("takeSaves", e);
      return;
    }
    const items: { userId: string; data: string }[] = [];
    for (const s of saves) {
      const userId = room.players.find((p) => p.id === s.playerId)?.userId;
      if (!userId) continue; // Gast → nicht speichern
      const data = JSON.stringify(s.data);
      if (data && data.length <= 2048) items.push({ userId, data });
    }
    if (!items.length) return;
    const dir = this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName(DIRECTORY_NAME));
    this.ctx.waitUntil(dir.saveGameItems(room.gameId, items).catch((e) => console.error("saveGameItems", e)));
  }

  private context(room: RoomState): GameContext {
    return {
      players: room.matchPlayers,
      random: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
      now: () => Date.now(),
      hostId: room.hostId,
      carry: room.carry ?? null,
    };
  }

  // ---------------------------------------------------------------- Versand & Speicher

  private openSockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private snapshotFor(room: RoomState, game: AnyGame, playerId: string): RoomSnapshot {
    const online = new Set(
      this.openSockets().map((ws) => (ws.deserializeAttachment() as SocketAttachment | null)?.playerId),
    );
    const players: PublicPlayer[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      connected: online.has(p.id),
      avatar: p.avatar ?? null,
    }));
    let view: unknown = null;
    if (room.phase !== "lobby" && room.matchPlayers.some((p) => p.id === playerId)) {
      view = game.getView(room.gameState, playerId, this.context(room));
    }
    return {
      code: room.code,
      game: game.meta,
      groupId: room.groupId ?? null,
      phase: room.phase,
      you: playerId,
      hostId: room.hostId,
      players,
      view,
      result: room.result,
      version: room.version,
      kickContinues: game.kickMove !== undefined,
      joinRequests:
        playerId === room.hostId && room.phase === "lobby"
          ? (room.joinRequests ?? []).map(({ id, name, avatar }) => ({ id, name, avatar }))
          : [],
    };
  }

  /** Speichern und jedem Spieler SEINE persönliche Sicht senden. */
  private async touchAndBroadcast(): Promise<void> {
    const room = this.room;
    if (!room) return;
    room.version++;
    room.lastActivity = Date.now();
    this.flushSaves(room);
    await this.save();
    const game = getGame(room.gameId);
    if (!game) return;
    this.reportPresence(room, game);
    for (const ws of this.openSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att) continue;
      const msg: ServerMessage = { type: "snapshot", room: this.snapshotFor(room, game, att.playerId) };
      try {
        ws.send(JSON.stringify(msg));
      } catch {
        /* Verbindung gerade weg – Reconnect holt den Stand */
      }
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    try {
      ws.send(JSON.stringify({ type: "error", message } satisfies ServerMessage));
    } catch {
      /* egal */
    }
  }

  private async save(): Promise<void> {
    if (!this.room) return;
    await this.ctx.storage.put(STORAGE_KEY, this.room);
    await this.scheduleAlarm(this.room.lastActivity + IDLE_TTL_MS);
  }
}
