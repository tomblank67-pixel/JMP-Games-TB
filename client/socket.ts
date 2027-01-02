/**
 * WebSocket mit automatischem Reconnect – genutzt für Räume UND den Hub (Freunde/Gruppen).
 *
 * - Heartbeat: alle 20 s "ping"; kommt 10 s lang gar nichts zurück, gilt die
 *   Verbindung als tot und wird neu aufgebaut (typisch bei Handys im Funkloch).
 *   Akku: Alle Verbindungen pingen im SELBEN Takt (das Funkmodul wacht nur einmal auf), wer eben
 *   erst Daten bekam, pingt gar nicht, und im Hintergrund wird nur jedes dritte Mal gepingt.
 * - Bei Rückkehr in den Tab / Netz wieder da: sofort prüfen bzw. neu verbinden.
 * - Close-Codes in `fatalCodes` beenden die Verbindung endgültig (kein Reconnect).
 */
import { PING, PONG } from "../shared/protocol";

export type ConnectionStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface SocketHandlers {
  onMessage(data: string): void;
  onStatus?(status: ConnectionStatus): void;
  /** Verbindung endgültig beendet (kein Reconnect) */
  onFatal?(code: number, reason: string): void;
}

const PING_EVERY_MS = 20_000;
const HIDDEN_PING_FACTOR = 3;
const PONG_TIMEOUT_MS = 10_000;
/** Ohne Netz oder im Hintergrund nur selten neu versuchen – `wake` verbindet sofort, sobald es wieder geht */
const SLOW_RETRY_MS = 30_000;

/** Gemeinsamer Takt für die Pings aller offenen Verbindungen */
const beating = new Set<() => void>();
let beatTimer = 0;
let beats = 0;
function startBeat(fn: () => void): void {
  beating.add(fn);
  beatTimer ||= window.setInterval(() => {
    if (document.hidden && ++beats % HIDDEN_PING_FACTOR) return;
    for (const beat of [...beating]) beat();
  }, PING_EVERY_MS);
}
function stopBeat(fn: () => void): void {
  if (!beating.delete(fn) || beating.size) return;
  clearInterval(beatTimer);
  beatTimer = 0;
}

export class ReconnectingSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private reconnectTimer?: number;
  private lastMessage = 0;
  private pongTimer?: number;

  constructor(
    /** Wird bei jedem (Re-)Connect neu aufgerufen → aktuelle Parameter */
    private url: () => string,
    private handlers: SocketHandlers,
    private fatalCodes: Set<number>,
  ) {
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    this.connect();
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(data: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(data);
    return true;
  }

  /** Verbindung dauerhaft schließen. */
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
    this.handlers.onStatus?.(this.attempt === 0 ? "connecting" : "reconnecting");
    const ws = new WebSocket(this.url());
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.handlers.onStatus?.("open");
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastMessage = performance.now();
      clearTimeout(this.pongTimer); // jede Nachricht beweist: Verbindung lebt
      if (ev.data === PONG || typeof ev.data !== "string") return;
      this.handlers.onMessage(ev.data);
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return; // veraltete Verbindung
      this.ws = null;
      this.stopHeartbeat();
      if (this.stopped) return;
      if (this.fatalCodes.has(ev.code)) {
        this.stopped = true;
        this.handlers.onStatus?.("closed");
        this.handlers.onFatal?.(ev.code, ev.reason);
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    clearTimeout(this.reconnectTimer);
    this.handlers.onStatus?.("reconnecting");
    // 0,3 s, 1 s, 2 s, 4 s, dann max. 5 s
    const normal = Math.min(5000, this.attempt === 0 ? 300 : 1000 * 2 ** (this.attempt - 1));
    const slow = this.attempt > 2 && (document.hidden || !navigator.onLine);
    const delay = slow ? SLOW_RETRY_MS : normal;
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
    startBeat(this.beat);
  }

  private stopHeartbeat(): void {
    stopBeat(this.beat);
    clearTimeout(this.pongTimer);
  }

  private beat = (): void => {
    // Gerade erst etwas empfangen (z. B. Spielstand) → die Verbindung lebt, kein Ping nötig
    if (performance.now() - this.lastMessage > PING_EVERY_MS / 2) this.ping();
  };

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

export function wsUrl(path: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${path}`;
}
