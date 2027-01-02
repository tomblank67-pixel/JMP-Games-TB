/** WebSocket-Verbindung zu einem Spielraum (mit Reconnect, siehe socket.ts). */
import { CloseCode, type ClientMessage, type RoomSnapshot, type ServerMessage } from "../shared/protocol";
import { activity } from "./power";
import { ReconnectingSocket, wsUrl, type ConnectionStatus } from "./socket";

export type { ConnectionStatus };

export interface ConnectionHandlers {
  onSnapshot(room: RoomSnapshot): void;
  onError(message: string): void;
  onStatus(status: ConnectionStatus): void;
  /** Verbindung endgültig beendet (kein Reconnect), mit Grund */
  onFatal(code: number, reason: string): void;
  /** Echtzeit-Daten eines Mitspielers (siehe ClientMessage "relay") */
  onRelay?(from: string, data: unknown): void;
}

export class RoomConnection {
  private socket: ReconnectingSocket;
  private lastError = "";

  constructor(
    code: string,
    private token: string,
    private name: string,
    private handlers: ConnectionHandlers,
    /** Profilbild für den Wartebereich (bei jedem Verbinden neu gelesen); null = Gast */
    private getAvatar: () => string | null = () => null,
  ) {
    this.socket = new ReconnectingSocket(
      () => {
        const params = new URLSearchParams({ token: this.token, name: this.name });
        const avatar = this.getAvatar();
        if (avatar) params.set("avatar", avatar);
        return wsUrl(`/ws/${encodeURIComponent(code)}?${params}`);
      },
      {
        onMessage: (data) => {
          let msg: ServerMessage;
          try {
            msg = JSON.parse(data);
          } catch {
            return;
          }
          if (msg.type === "snapshot" || msg.type === "relay") activity(msg.type === "snapshot"); // Animationen wach halten
          if (msg.type === "snapshot") handlers.onSnapshot(msg.room);
          else if (msg.type === "relay") handlers.onRelay?.(msg.from, msg.data);
          else if (msg.type === "error") {
            this.lastError = msg.message;
            handlers.onError(msg.message);
          }
        },
        onStatus: handlers.onStatus,
        onFatal: (c, reason) => handlers.onFatal(c, reason || this.lastError),
      },
      new Set<number>(Object.values(CloseCode)),
    );
  }

  send(msg: ClientMessage): boolean {
    const ok = this.socket.send(JSON.stringify(msg));
    if (!ok) this.handlers.onError("Keine Verbindung – Moment…");
    return ok;
  }

  /** Relay senden – still (keine Fehlermeldung, Echtzeit-Daten dürfen verloren gehen). */
  relay(data: unknown, to?: string): void {
    this.socket.send(JSON.stringify({ type: "relay", data, to } satisfies ClientMessage));
  }

  setName(name: string): void {
    this.name = name;
    this.send({ type: "rename", name });
  }

  close(): void {
    this.socket.close();
  }
}
