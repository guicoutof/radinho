// Durable Object `Room`: fonte de verdade da rádio (seção 7 do LLD).
//
// Esquema SQL, snapshot, sessões, fila, máquina de estados da reprodução,
// alarm, WebSocket, votação para pular e busca.
//
// Os métodos RPC retornam `RoomResult` em vez de lançar erros: um erro lançado
// por RPC chega ao Worker sem as propriedades próprias (como `code`).

import { DurableObject } from "cloudflare:workers";
import {
  CHAT_HISTORY,
  CHAT_PER_SESSION_PER_WINDOW,
  CHAT_RETENTION_MS,
  CHAT_WINDOW_MS,
  ChatTextSchema,
  type ChatMessage,
  ENQUEUE_PER_SESSION_PER_MIN,
  HISTORY_RETENTION_MS,
  LISTENER_NAMES_MAX,
  MAX_PENDING_PER_SESSION,
  SEARCH_CACHE_TTL_MS,
  SKIP_RATIO,
  START_DELAY_FROM_IDLE_MS,
  START_DELAY_NEXT_MS,
  WS_CLOSE_POLICY,
  WS_CLOSE_UNAUTHORIZED,
  ClientMessageSchema,
  type ErrorCode,
  type Listener,
  type NowPlaying,
  type QueueItem,
  type RoomSnapshot,
  type ServerMessage,
  type SkipVoteResponse,
  type VideoMeta,
  type VideoSummary,
} from "@radinho/shared";
import { logEvent, shortSid } from "../log.ts";
import { countMessage, listenerSessionIds, newAttachment, openSockets, readAttachment } from "./presence.ts";
import { hitRateLimit } from "./rate-limit.ts";
import { RoomRepo } from "./repo.ts";
import { markExhausted, remainingToday, reserveSearch, type ReserveResult } from "./search-quota.ts";
import { migrate } from "./schema.ts";
import { UlidFactory } from "./ulid.ts";

export type RoomResult<T = void> = { ok: true; value: T } | { ok: false; code: ErrorCode };

const ok = <T>(value: T): RoomResult<T> => ({ ok: true, value });
const fail = (code: ErrorCode): RoomResult<never> => ({ ok: false, code });

/** Tolerância do alarm: o Cloudflare pode disparar alguns ms antes. */
const ALARM_EARLY_TOLERANCE_MS = 50;
const ENQUEUE_WINDOW_MS = 60_000;
/** Contadores com janela mais antiga que isso são apagados na limpeza. */
const COUNTERS_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
/** Header interno com o sessionId validado pelo Worker. */
export const SESSION_HEADER = "X-Session-Id";
const MAX_CLIENT_MESSAGE_BYTES = 1024;

type NowPlayingReason = "started" | "ended" | "skipped";

export class Room extends DurableObject<Env> {
  private readonly repo: RoomRepo;
  private readonly ulid = new UlidFactory();
  private readonly disconnected = new WeakSet<WebSocket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.repo = new RoomRepo(ctx.storage.sql);
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage);
    });
  }

  // ---------- sessões ----------

  /** O Worker já validou o apelido. */
  createSession(sessionId: string, nickname: string): void {
    this.repo.insertSession(sessionId, nickname, Date.now());
  }

  /** O Worker já validou o apelido. Avisa os ouvintes da troca. */
  renameSession(sessionId: string, nickname: string): void {
    if (this.repo.getNickname(sessionId) === nickname) return;
    this.repo.upsertNickname(sessionId, nickname, Date.now());
    this.broadcast({ type: "user.nickname_changed", data: { sessionId, nickname } });
  }

  // ---------- fila ----------

  /**
   * Chamado pelo Worker antes de consultar o YouTube, para não gastar cota com
   * pedidos que a sala recusaria. Conta a tentativa no rate limit.
   */
  precheckEnqueue(sessionId: string, videoId: string): RoomResult {
    const now = Date.now();
    if (this.repo.getNickname(sessionId) === null) return fail("UNAUTHORIZED");
    if (!hitRateLimit(this.ctx.storage.sql, `enqueue:${sessionId}`, ENQUEUE_WINDOW_MS, ENQUEUE_PER_SESSION_PER_MIN, now)) {
      return fail("RATE_LIMITED");
    }
    const code = this.checkQueueRules(sessionId, videoId);
    return code ? fail(code) : ok(undefined);
  }

  /** Seção 7.4. O Worker já validou o vídeo (seção 5.5) e chamou `precheckEnqueue`. */
  async enqueue(sessionId: string, video: VideoMeta): Promise<RoomResult<QueueItem>> {
    const nickname = this.repo.getNickname(sessionId);
    if (nickname === null) return fail("UNAUTHORIZED");

    // As regras rodam de novo: o estado pode ter mudado durante a chamada ao YouTube.
    const code = this.checkQueueRules(sessionId, video.id);
    if (code) return fail(code);

    const { ids } = await this.insertMany(sessionId, nickname, [video]);
    return ok(this.repo.getItem(ids[0]!)!);
  }

  /**
   * Chamado pelo Worker antes de ler a playlist no YouTube. Conta como uma
   * tentativa no rate limit e recusa quem já está no limite de pendentes.
   */
  precheckPlaylist(sessionId: string): RoomResult {
    const now = Date.now();
    if (this.repo.getNickname(sessionId) === null) return fail("UNAUTHORIZED");
    if (!hitRateLimit(this.ctx.storage.sql, `enqueue:${sessionId}`, ENQUEUE_WINDOW_MS, ENQUEUE_PER_SESSION_PER_MIN, now)) {
      return fail("RATE_LIMITED");
    }
    if (this.repo.countPendingBy(sessionId) >= MAX_PENDING_PER_SESSION) return fail("QUEUE_LIMIT_REACHED");
    return ok(undefined);
  }

  /**
   * Adiciona as faixas de uma playlist, na ordem dela. O Worker já filtrou os
   * vídeos pelas regras da seção 5.5. As faixas que já estão na fila são
   * puladas.
   */
  async enqueuePlaylist(
    sessionId: string,
    videos: readonly VideoMeta[],
  ): Promise<RoomResult<{ added: number; limitReached: boolean }>> {
    const nickname = this.repo.getNickname(sessionId);
    if (nickname === null) return fail("UNAUTHORIZED");

    const accepted: VideoMeta[] = [];
    const seen = new Set<string>();
    let pending = this.repo.countPendingBy(sessionId);
    let limitReached = false;
    for (const video of videos) {
      if (pending >= MAX_PENDING_PER_SESSION) {
        limitReached = true;
        break;
      }
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      if (this.checkQueueRules(sessionId, video.id)) continue;
      accepted.push(video);
      pending++;
    }

    if (accepted.length > 0) await this.insertMany(sessionId, nickname, accepted);
    logEvent("queue.playlist_enqueued", {
      sessionId: shortSid(sessionId),
      added: accepted.length,
      offered: videos.length,
    });
    return ok({ added: accepted.length, limitReached });
  }

  /** Insere os vídeos numa transação, avisa os ouvintes e começa a tocar se a rádio estava em silêncio. */
  private async insertMany(
    sessionId: string,
    nickname: string,
    videos: readonly VideoMeta[],
  ): Promise<{ ids: string[] }> {
    const now = Date.now();
    const { ids, rev, queue } = this.ctx.storage.transactionSync(() => {
      const ids = videos.map((video) => {
        const id = this.ulid.next(now);
        this.repo.upsertVideo(video, now);
        this.repo.insertItem({ id, videoId: video.id, sessionId, nickname, enqueuedAt: now });
        return id;
      });
      return { ids, rev: this.repo.bumpRev(), queue: this.repo.listPending() };
    });

    for (const video of videos) logEvent("queue.enqueued", { sessionId: shortSid(sessionId), videoId: video.id });
    this.broadcast({ type: "queue.updated", data: { rev, queue } });

    if (this.repo.getCurrentId() === null) await this.startNext(START_DELAY_FROM_IDLE_MS, "started");
    return { ids };
  }

  /** Remove todos os itens pendentes da sessão ("Limpar minha lista"). */
  clearMine(sessionId: string): RoomResult<{ removed: number }> {
    const result = this.ctx.storage.transactionSync(() => {
      const removed = this.repo.removePendingBy(sessionId, Date.now());
      if (removed === 0) return { removed, update: null };
      return { removed, update: { rev: this.repo.bumpRev(), queue: this.repo.listPending() } };
    });
    if (result.update) {
      logEvent("queue.cleared", { sessionId: shortSid(sessionId), removed: result.removed });
      this.broadcast({ type: "queue.updated", data: result.update });
    }
    return ok({ removed: result.removed });
  }

  /** Remove um item próprio que ainda não começou a tocar. */
  removeItem(sessionId: string, itemId: string): RoomResult {
    const item = this.repo.getItemOwnership(itemId);
    if (!item) return fail("NOT_FOUND");
    if (item.sessionId !== sessionId) return fail("FORBIDDEN");
    if (item.status !== "pending") return fail("NOT_PENDING");

    const { rev, queue } = this.ctx.storage.transactionSync(() => {
      this.repo.markEnded(itemId, "removed", Date.now());
      return { rev: this.repo.bumpRev(), queue: this.repo.listPending() };
    });
    this.broadcast({ type: "queue.updated", data: { rev, queue } });
    return ok(undefined);
  }

  private checkQueueRules(sessionId: string, videoId: string): ErrorCode | null {
    if (this.repo.isVideoActive(videoId)) return "DUPLICATE_IN_QUEUE";
    if (this.repo.countPendingBy(sessionId) >= MAX_PENDING_PER_SESSION) return "QUEUE_LIMIT_REACHED";
    return null;
  }

  // ---------- votação para pular (seção 7.6) ----------

  async voteSkip(sessionId: string, queueItemId: string): Promise<RoomResult<SkipVoteResponse>> {
    const currentId = this.repo.getCurrentId();
    if (currentId === null || currentId !== queueItemId) return fail("NOT_CURRENT_TRACK");

    // Quem adicionou a faixa pula sozinho, mesmo sem estar ouvindo.
    if (this.repo.getItemOwner(currentId) === sessionId) {
      const required = requiredVotes(this.listenerSessionIds().length);
      await this.finishCurrent("skipped");
      logEvent("skip.by_owner", { sessionId: shortSid(sessionId) });
      return ok({ skipped: true, votes: 0, required });
    }

    // Sem esta regra, os votos poderiam passar do número de ouvintes.
    const listeners = this.listenerSessionIds();
    if (!listeners.includes(sessionId)) return fail("NOT_LISTENING");

    if (!this.repo.insertVote(currentId, sessionId, Date.now())) return fail("ALREADY_VOTED");

    const tally = await this.evaluateSkip();
    return ok(tally);
  }

  /**
   * Conta os votos de quem ainda está ouvindo e pula se chegou ao necessário.
   * Roda depois de um voto e sempre que alguém entra ou sai, porque o número
   * de votos necessários muda com o de ouvintes.
   */
  private async evaluateSkip(closing?: WebSocket): Promise<SkipVoteResponse> {
    const currentId = this.repo.getCurrentId();
    const listeners = this.listenerSessionIds(closing);
    const required = requiredVotes(listeners.length);
    if (currentId === null) return { skipped: false, votes: 0, required };

    const votes = this.repo.countVotesFrom(currentId, listeners);
    if (votes > 0 && votes >= required) {
      logEvent("skip.by_vote", { itemId: currentId, votes, required });
      await this.finishCurrent("skipped");
      return { skipped: true, votes, required };
    }

    if (listeners.length > 0) {
      const rev = this.repo.bumpRev();
      this.broadcast(
        { type: "skip.votes_updated", data: { rev, queueItemId: currentId, votes, required } },
        closing,
      );
    }
    return { skipped: false, votes, required };
  }

  // ---------- busca (seção 7.7) ----------

  /** Resultados guardados há menos de 24 h para o termo já normalizado, ou null. */
  searchCached(query: string): VideoSummary[] | null {
    const row = this.ctx.storage.sql
      .exec<{ results_json: string; fetched_at: number }>(
        "SELECT results_json, fetched_at FROM search_cache WHERE query = ?",
        query,
      )
      .toArray()[0];
    if (!row || Date.now() - row.fetched_at >= SEARCH_CACHE_TTL_MS) return null;
    try {
      return JSON.parse(row.results_json) as VideoSummary[];
    } catch {
      return null;
    }
  }

  storeSearch(query: string, results: VideoSummary[]): void {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO search_cache (query, results_json, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(query) DO UPDATE SET results_json = excluded.results_json, fetched_at = excluded.fetched_at`,
      query,
      JSON.stringify(results),
      now,
    );
    this.ctx.storage.sql.exec("DELETE FROM search_cache WHERE fetched_at < ?", now - SEARCH_CACHE_TTL_MS);
  }

  reserveSearch(sessionId: string): ReserveResult {
    return reserveSearch(this.ctx.storage.sql, sessionId, Date.now());
  }

  searchRemainingToday(): number {
    return remainingToday(this.ctx.storage.sql, Date.now());
  }

  /** O Google respondeu que a cota acabou antes do nosso contador. */
  markSearchExhausted(): void {
    markExhausted(this.ctx.storage.sql, Date.now());
  }

  // ---------- reprodução (seção 7.3) ----------

  /** Pega o próximo item pendente, ou deixa a rádio em silêncio se a fila estiver vazia. */
  private async startNext(delayMs: number, reason: NowPlayingReason): Promise<void> {
    const now = Date.now();

    const result = this.ctx.storage.transactionSync(() => {
      const next = this.repo.firstPending();
      let endsAt: number | null = null;

      if (next) {
        const startedAt = now + delayMs;
        this.repo.markPlaying(next.id, startedAt);
        this.repo.setCurrent(next.id);
        endsAt = startedAt + next.durationMs;
      } else {
        this.repo.setCurrent(null);
      }
      this.repo.cleanup(now - HISTORY_RETENTION_MS, now - COUNTERS_RETENTION_MS);

      // Um rev por evento: o cliente descarta eventos com rev já visto.
      const nowPlayingRev = this.repo.bumpRev();
      const queueRev = next ? this.repo.bumpRev() : null;
      return {
        endsAt,
        nowPlaying: this.repo.getNowPlaying(),
        nowPlayingRev,
        queueRev,
        queue: next ? this.repo.listPending() : [],
      };
    });

    if (result.endsAt !== null) {
      await this.ctx.storage.setAlarm(result.endsAt);
    } else {
      await this.ctx.storage.deleteAlarm();
    }

    this.broadcast({
      type: "now_playing.changed",
      data: { rev: result.nowPlayingRev, nowPlaying: result.nowPlaying, reason },
    });
    if (result.queueRev !== null) {
      this.broadcast({ type: "queue.updated", data: { rev: result.queueRev, queue: result.queue } });
    }
    logNowPlaying(result.nowPlaying);
  }

  /** Encerra a faixa atual e segue para a próxima. */
  private async finishCurrent(status: "played" | "skipped"): Promise<void> {
    const endedId = this.ctx.storage.transactionSync(() => {
      const id = this.repo.getCurrentId();
      if (id === null) return null;
      this.repo.markEnded(id, status, Date.now());
      this.repo.deleteVotes(id);
      return id;
    });
    if (endedId === null) return;

    logEvent(status === "played" ? "track.ended" : "track.skipped", { itemId: endedId });
    await this.startNext(START_DELAY_NEXT_MS, status === "played" ? "ended" : "skipped");
  }

  /**
   * Idempotente: o Cloudflare pode repetir um alarm que falhou, e um alarm
   * antigo pode sobrar depois de uma troca de faixa.
   */
  override async alarm(): Promise<void> {
    const current = this.repo.getCurrentTiming();
    if (!current) return;

    const endsAt = current.startedAt + current.durationMs;
    if (Date.now() >= endsAt - ALARM_EARLY_TOLERANCE_MS) {
      await this.finishCurrent("played");
    } else {
      await this.ctx.storage.setAlarm(endsAt);
    }
  }

  // ---------- estado ----------

  getSnapshot(): RoomSnapshot {
    const listenerIds = this.listenerSessionIds();
    const nowPlaying = this.repo.getNowPlaying();

    return {
      rev: this.repo.getRev(),
      serverTime: Date.now(),
      nowPlaying,
      queue: this.repo.listPending(),
      skip: nowPlaying
        ? {
            votes: this.repo.countVotesFrom(nowPlaying.id, listenerIds),
            required: requiredVotes(listenerIds.length),
          }
        : null,
      listeners: listenerIds.length,
      listenerNames: this.listenerNames(listenerIds),
      chat: this.repo.listChat(CHAT_HISTORY),
    };
  }

  // ---------- WebSocket (seções 7.5 e 8) ----------

  /**
   * Upgrade de WebSocket. O Worker já validou o token e repassa o `sessionId`
   * no header interno `X-Session-Id`.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Esperado WebSocket", { status: 426 });
    }
    const sessionId = request.headers.get(SESSION_HEADER);
    if (!sessionId) return new Response("Sem sessão", { status: 400 });

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];

    // Token válido, mas a sessão não existe nesta sala: o cliente cria outra.
    if (this.repo.getNickname(sessionId) === null) {
      server.accept();
      server.close(WS_CLOSE_UNAUTHORIZED, "unauthorized");
      return new Response(null, { status: 101, webSocket: client });
    }

    const wasListening = this.listenerSessionIds().includes(sessionId);
    this.ctx.acceptWebSocket(server, [sessionId]);
    server.serializeAttachment(newAttachment(sessionId, Date.now()));

    server.send(JSON.stringify({ type: "state.snapshot", data: this.getSnapshot() } satisfies ServerMessage));
    if (!wasListening) {
      this.broadcastPresence();
      // Mais ouvintes: o número de votos necessários pode subir.
      if (this.repo.getCurrentId() !== null) await this.evaluateSkip();
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (!countMessage(ws, Date.now())) {
      ws.close(WS_CLOSE_POLICY, "too many messages");
      return;
    }
    // Mensagens inválidas são ignoradas (seção 8).
    if (typeof message !== "string" || message.length > MAX_CLIENT_MESSAGE_BYTES) return;
    let json: unknown;
    try {
      json = JSON.parse(message);
    } catch {
      return;
    }
    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) return;

    switch (parsed.data.type) {
      case "time.ping":
        this.send(ws, { type: "time.pong", data: { t0: parsed.data.data.t0, serverTime: Date.now() } });
        break;
      case "chat.send": {
        const sessionId = readAttachment(ws)?.sessionId;
        if (!sessionId) return;
        const result = this.sendChat(sessionId, parsed.data.data.text);
        if (!result.ok) this.send(ws, { type: "chat.error", data: { code: result.code } });
        break;
      }
    }
  }

  // ---------- chat ----------

  /** Grava a mensagem e envia para todos (inclusive quem mandou). */
  sendChat(sessionId: string, rawText: string): { ok: true } | { ok: false; code: "INVALID_CHAT_MESSAGE" | "RATE_LIMITED" } {
    const text = ChatTextSchema.safeParse(rawText);
    if (!text.success) return { ok: false, code: "INVALID_CHAT_MESSAGE" };
    const nickname = this.repo.getNickname(sessionId);
    if (nickname === null) return { ok: false, code: "INVALID_CHAT_MESSAGE" };

    const now = Date.now();
    if (!hitRateLimit(this.ctx.storage.sql, `chat:${sessionId}`, CHAT_WINDOW_MS, CHAT_PER_SESSION_PER_WINDOW, now)) {
      return { ok: false, code: "RATE_LIMITED" };
    }

    const message: ChatMessage = { id: this.ulid.next(now), sessionId, nickname, text: text.data, sentAt: now };
    this.ctx.storage.transactionSync(() => {
      this.repo.insertChat(message);
      this.repo.deleteChatBefore(now - CHAT_RETENTION_MS);
    });
    logEvent("chat.sent", { sessionId: shortSid(sessionId), length: message.text.length });
    this.broadcast({ type: "chat.message", data: message });
    return { ok: true };
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // Responde ao Close para completar o fechamento.
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
      else ws.close();
    } catch {
      // Já fechado.
    }
    await this.onDisconnect(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.onDisconnect(ws);
  }

  private async onDisconnect(ws: WebSocket): Promise<void> {
    // webSocketClose e webSocketError podem chegar os dois para a mesma conexão.
    if (this.disconnected.has(ws)) return;
    this.disconnected.add(ws);

    const sessionId = readAttachment(ws)?.sessionId;
    // Outra aba da mesma pessoa continua aberta: o número de ouvintes não mudou.
    if (sessionId && this.listenerSessionIds(ws).includes(sessionId)) return;
    this.broadcastPresence(ws);
    // Menos ouvintes: o número de votos necessários pode cair e a faixa ser pulada.
    if (this.repo.getCurrentId() !== null) await this.evaluateSkip(ws);
  }

  private broadcastPresence(closing?: WebSocket): void {
    const ids = this.listenerSessionIds(closing);
    this.broadcast(
      { type: "presence.count", data: { listeners: ids.length, listenerNames: this.listenerNames(ids) } },
      closing,
    );
  }

  /** Apelidos dos primeiros ouvintes, até LISTENER_NAMES_MAX. */
  private listenerNames(ids: readonly string[]): Listener[] {
    return this.repo.getNicknames(ids.slice(0, LISTENER_NAMES_MAX));
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Conexão fechando. O webSocketClose cuida da limpeza.
    }
  }

  /** Envia a mensagem para todas as conexões abertas. */
  private broadcast(message: ServerMessage, closing?: WebSocket): void {
    const text = JSON.stringify(message);
    for (const ws of openSockets(this.ctx, closing)) {
      try {
        ws.send(text);
      } catch {
        // Conexão fechando. O webSocketClose cuida da limpeza.
      }
    }
  }

  private listenerSessionIds(closing?: WebSocket): string[] {
    return listenerSessionIds(this.ctx, closing);
  }
}

/** Votos necessários para pular (seção 7.6). Com 0 ouvintes, ninguém pula por voto. */
export function requiredVotes(listeners: number): number {
  return listeners > 0 ? Math.ceil(listeners * SKIP_RATIO) : Number.MAX_SAFE_INTEGER;
}

function logNowPlaying(nowPlaying: NowPlaying | null): void {
  if (nowPlaying) {
    logEvent("track.started", { itemId: nowPlaying.id, videoId: nowPlaying.videoId, startedAt: nowPlaying.startedAt });
  } else {
    logEvent("room.idle");
  }
}
