// Cliente WebSocket (seção 9.2 do LLD).
//
// - Conecta em /api/ws?token=...
// - Reconecta com backoff exponencial de 1 s a 30 s, com jitter de ±20%.
// - Fechamento 4001: a sessão não vale mais. Cria outra e reconecta na hora.
// - Ao abrir: 6 pings de relógio com 300 ms de intervalo, depois 1 por minuto.
// - Repassa as mensagens validadas para quem assinou.

import {
  CLOCK_SYNC_INTERVAL_MS,
  ServerMessageSchema,
  WS_CLOSE_UNAUTHORIZED,
  WS_RECONNECT_JITTER,
  WS_RECONNECT_MAX_MS,
  WS_RECONNECT_MIN_MS,
  type ClientMessage,
  type ServerMessage,
} from "@radinho/shared";
import { clearSession } from "../identity/session.ts";
import { ensureSession } from "../api/http.ts";
import { clock } from "./clock-sync.ts";

const INITIAL_PINGS = 6;
const INITIAL_PING_GAP_MS = 300;

export type ConnectionState = "connecting" | "open" | "closed";

export type WsClientOptions = {
  onMessage: (message: ServerMessage) => void;
  onState: (state: ConnectionState) => void;
};

/** Atraso da tentativa `attempt` (0 = primeira reconexão). */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(WS_RECONNECT_MAX_MS, WS_RECONNECT_MIN_MS * 2 ** attempt);
  const jitter = 1 + (random() * 2 - 1) * WS_RECONNECT_JITTER;
  return Math.round(base * jitter);
}

export class WsClient {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimers: ReturnType<typeof setTimeout>[] = [];
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private unauthorizedStreak = 0;

  constructor(private readonly opts: WsClientOptions) {}

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.ws?.close(1000, "stop");
    this.ws = null;
    this.opts.onState("closed");
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.opts.onState("connecting");

    let token: string;
    try {
      token = (await ensureSession()).token;
    } catch {
      this.scheduleReconnect();
      return;
    }

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/api/ws?token=${encodeURIComponent(token)}`);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.attempt = 0;
      this.opts.onState("open");
      this.startClockSync();
    });

    ws.addEventListener("message", (event) => {
      // Uma mensagem chegou: a conexão foi aceita de verdade, não só aberta e fechada com 4001.
      this.unauthorizedStreak = 0;
      if (typeof event.data !== "string") return;
      let json: unknown;
      try {
        json = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = ServerMessageSchema.safeParse(json);
      if (!parsed.success) return;
      if (parsed.data.type === "time.pong") clock.onPong(parsed.data.data.t0, parsed.data.data.serverTime);
      this.opts.onMessage(parsed.data);
    });

    ws.addEventListener("close", (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearTimers();
      this.opts.onState("closed");
      if (this.stopped) return;

      if (event.code === WS_CLOSE_UNAUTHORIZED) {
        clearSession();
        // Só a primeira recusa reconecta na hora. Se a sessão nova também for
        // recusada, algo está errado no servidor: segue o backoff normal.
        if (this.unauthorizedStreak++ === 0) {
          void this.connect();
          return;
        }
      }
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const delay = backoffDelay(this.attempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }

  private startClockSync(): void {
    clock.reset();
    for (let i = 0; i < INITIAL_PINGS; i++) {
      this.pingTimers.push(setTimeout(() => this.ping(), i * INITIAL_PING_GAP_MS));
    }
    this.pingInterval = setInterval(() => this.ping(), CLOCK_SYNC_INTERVAL_MS);
  }

  /** Envia uma mensagem do chat. Retorna `false` se a conexão não estiver aberta. */
  sendChat(text: string): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.send({ type: "chat.send", data: { text } });
    return true;
  }

  private ping(): void {
    this.send({ type: "time.ping", data: { t0: clock.pingTime() } });
  }

  private send(message: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  private clearTimers(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    for (const t of this.pingTimers) clearTimeout(t);
    this.pingTimers = [];
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.pingInterval = null;
  }
}
