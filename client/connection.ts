/**
 * WebSocket-Verbindung zu einem Raum – mit automatischem Reconnect.
 *
 * - Heartbeat: alle 15 s "ping"; kommt 10 s lang gar nichts zurück, gilt die
 *   Verbindung als tot und wird neu aufgebaut (typisch bei Handys im Funkloch).
 * - Bei Rückkehr in den Tab / Netz wieder da: sofort prüfen bzw. neu verbinden.
 * - Bei „endgültigen“ Close-Codes (Raum voll, nicht gefunden, …) kein Reconnect.
 */
import { CloseCode, PING, PONG, type ClientMessage, type RoomSnapshot, type ServerMessage } from "../shared/protocol";

export type ConnectionStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface ConnectionHandlers {
  onSnapshot(room: RoomSnapshot): void;
  onError(message: string): void;
  onStatus(status: ConnectionStatus): void;
  /** Verbindung endgültig beendet (kein Reconnect), mit Grund */
  onFatal(code: number, reason: string): void;
}

const PING_EVERY_MS = 15_000;
const PONG_TIMEOUT_MS = 10_000;
const FATAL_CODES = new Set<number>(Object.values(CloseCode));

export class RoomConnection {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private reconnectTimer?: number;
  private pingTimer?: number;
  private pongTimer?: number;
  private lastError = "";

  constructor(
    private code: string,
    private token: string,
    private name: string,
    private handlers: ConnectionHandlers,
  ) {
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    this.connect();
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.handlers.onError("Keine Verbindung – Moment…");
      return false;
    }
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  setName(name: string): void {
    this.name = name;
    this.send({ type: "rename", name });
  }

  /** Verbindung dauerhaft schließen (Raum verlassen / Seite wechseln). */
  close(): void {
    this.stopped = true;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    clearTimeout(this.reconnectTimer);
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, "bye");
  }

  private connect(): void {
    if (this.stopped) return;
    this.handlers.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams({ token: this.token, name: this.name });
    const ws = new WebSocket(`${proto}//${location.host}/ws/${encodeURIComponent(this.code)}?${params}`);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.handlers.onStatus("open");
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      clearTimeout(this.pongTimer); // jede Nachricht beweist: Verbindung lebt
      if (ev.data === PONG) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "snapshot") this.handlers.onSnapshot(msg.room);
      else if (msg.type === "error") {
        this.lastError = msg.message;
        this.handlers.onError(msg.message);
      }
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return; // veraltete Verbindung
      this.ws = null;
      this.stopHeartbeat();
      if (this.stopped) return;
      if (FATAL_CODES.has(ev.code)) {
        this.stopped = true;
        this.handlers.onStatus("closed");
        this.handlers.onFatal(ev.code, ev.reason || this.lastError);
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    clearTimeout(this.reconnectTimer);
    this.handlers.onStatus("reconnecting");
    // 0.3 s, 1 s, 2 s, 4 s, dann max. 5 s
    const delay = Math.min(5000, this.attempt === 0 ? 300 : 1000 * 2 ** (this.attempt - 1));
    this.attempt++;
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }

  /** Sofort neu verbinden statt Backoff abzuwarten (z. B. Netz wieder da). */
  private wake = (): void => {
    if (this.stopped || document.visibilityState === "hidden") return;
    if (!this.ws) {
      clearTimeout(this.reconnectTimer);
      this.attempt = 0;
      this.connect();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.ping(); // prüfen, ob die Verbindung nach dem Standby noch lebt
    }
  };

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => this.ping(), PING_EVERY_MS);
  }

  private stopHeartbeat(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
  }

  private ping(): void {
    const ws = this.ws;
    if (ws?.readyState !== WebSocket.OPEN) return;
    ws.send(PING);
    clearTimeout(this.pongTimer);
    this.pongTimer = window.setTimeout(() => {
      // Keine Antwort → Verbindung tot. Nicht auf das (evtl. nie kommende) close-Event warten.
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopHeartbeat();
      try {
        ws.close();
      } catch {
        /* egal */
      }
      this.scheduleReconnect();
    }, PONG_TIMEOUT_MS);
  }
}
