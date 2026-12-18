// Consultas SQL do Room. Sempre com parâmetros, nunca com concatenação.

import type { ChatMessage, NowPlaying, QueueItem, VideoMeta } from "@radinho/shared";
import { roundRobin } from "./round-robin.ts";

export type ItemStatus = "pending" | "playing" | "played" | "skipped" | "removed";

type QueueRow = {
  id: string;
  video_id: string;
  title: string;
  channel: string;
  thumb_url: string;
  duration_ms: number;
  session_id: string;
  nickname_snapshot: string;
  enqueued_at: number;
  started_at: number | null;
};

const QUEUE_SELECT = `
  SELECT q.id, q.video_id, v.title, v.channel, v.thumb_url, v.duration_ms,
         q.session_id, q.nickname_snapshot, q.enqueued_at, q.started_at
  FROM queue_items q
  JOIN videos v ON v.id = q.video_id
`;

function toQueueItem(row: QueueRow): QueueItem {
  return {
    id: row.id,
    videoId: row.video_id,
    title: row.title,
    channel: row.channel,
    thumbUrl: row.thumb_url,
    durationMs: row.duration_ms,
    addedBy: { sessionId: row.session_id, nickname: row.nickname_snapshot },
    enqueuedAt: row.enqueued_at,
  };
}

export class RoomRepo {
  constructor(private readonly sql: SqlStorage) {}

  insertSession(id: string, nickname: string, now: number): void {
    this.sql.exec("INSERT INTO sessions (id, nickname, created_at) VALUES (?, ?, ?)", id, nickname, now);
  }

  /**
   * Grava o apelido. Cria a sessão se ela não existir no banco, o que pode
   * acontecer com um token válido emitido antes de a sala ser recriada.
   */
  upsertNickname(id: string, nickname: string, now: number): void {
    this.sql.exec(
      `INSERT INTO sessions (id, nickname, created_at) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname`,
      id,
      nickname,
      now,
    );
  }

  /** Apelidos das sessões pedidas, na mesma ordem. Sessões sem registro ficam de fora. */
  getNicknames(ids: readonly string[]): { sessionId: string; nickname: string }[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.sql
      .exec<{ id: string; nickname: string }>(`SELECT id, nickname FROM sessions WHERE id IN (${placeholders})`, ...ids)
      .toArray();
    const byId = new Map(rows.map((r) => [r.id, r.nickname]));
    return ids.flatMap((id) => {
      const nickname = byId.get(id);
      return nickname === undefined ? [] : [{ sessionId: id, nickname }];
    });
  }

  getNickname(id: string): string | null {
    const row = this.sql.exec<{ nickname: string }>("SELECT nickname FROM sessions WHERE id = ?", id).toArray()[0];
    return row ? row.nickname : null;
  }

  // ---------- estado da sala ----------

  getRev(): number {
    return this.sql.exec<{ rev: number }>("SELECT rev FROM room_state WHERE id = 1").one().rev;
  }

  /** Incrementa e retorna a nova versão do estado. */
  bumpRev(): number {
    return this.sql.exec<{ rev: number }>("UPDATE room_state SET rev = rev + 1 WHERE id = 1 RETURNING rev").one().rev;
  }

  getCurrentId(): string | null {
    return this.sql.exec<{ id: string | null }>("SELECT current_item_id AS id FROM room_state WHERE id = 1").one().id;
  }

  setCurrent(itemId: string | null): void {
    this.sql.exec("UPDATE room_state SET current_item_id = ? WHERE id = 1", itemId);
  }

  /** Dados que o alarm precisa para saber se a faixa atual acabou. */
  getCurrentTiming(): { id: string; startedAt: number; durationMs: number } | null {
    const row = this.sql
      .exec<{ id: string; started_at: number | null; duration_ms: number }>(
        `SELECT q.id, q.started_at, v.duration_ms
         FROM room_state s
         JOIN queue_items q ON q.id = s.current_item_id
         JOIN videos v ON v.id = q.video_id
         WHERE s.id = 1`,
      )
      .toArray()[0];
    if (!row || row.started_at === null) return null;
    return { id: row.id, startedAt: row.started_at, durationMs: row.duration_ms };
  }

  // ---------- vídeos ----------

  upsertVideo(video: VideoMeta, now: number): void {
    this.sql.exec(
      `INSERT INTO videos (id, title, channel, thumb_url, duration_ms, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, channel = excluded.channel,
         thumb_url = excluded.thumb_url, duration_ms = excluded.duration_ms, fetched_at = excluded.fetched_at`,
      video.id,
      video.title,
      video.channel,
      video.thumbUrl,
      video.durationMs,
      now,
    );
  }

  // ---------- fila ----------

  /** O vídeo está esperando ou tocando agora. */
  isVideoActive(videoId: string): boolean {
    return (
      this.sql
        .exec("SELECT 1 FROM queue_items WHERE video_id = ? AND status IN ('pending','playing') LIMIT 1", videoId)
        .toArray().length > 0
    );
  }

  countPendingBy(sessionId: string): number {
    return this.sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM queue_items WHERE session_id = ? AND status = 'pending'", sessionId)
      .one().n;
  }

  insertItem(item: { id: string; videoId: string; sessionId: string; nickname: string; enqueuedAt: number }): void {
    this.sql.exec(
      `INSERT INTO queue_items (id, video_id, session_id, nickname_snapshot, status, enqueued_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
      item.id,
      item.videoId,
      item.sessionId,
      item.nickname,
      item.enqueuedAt,
    );
  }

  getItem(id: string): QueueItem | null {
    const row = this.sql.exec<QueueRow>(`${QUEUE_SELECT} WHERE q.id = ?`, id).toArray()[0];
    return row ? toQueueItem(row) : null;
  }

  getItemOwnership(id: string): { sessionId: string; status: ItemStatus } | null {
    const row = this.sql
      .exec<{ session_id: string; status: ItemStatus }>("SELECT session_id, status FROM queue_items WHERE id = ?", id)
      .toArray()[0];
    return row ? { sessionId: row.session_id, status: row.status } : null;
  }

  /** A próxima música pelo rodízio entre pessoas. */
  firstPending(): { id: string; durationMs: number } | null {
    const next = this.listPending()[0];
    return next ? { id: next.id, durationMs: next.durationMs } : null;
  }

  markPlaying(id: string, startedAt: number): void {
    this.sql.exec("UPDATE queue_items SET status = 'playing', started_at = ? WHERE id = ?", startedAt, id);
  }

  markEnded(id: string, status: "played" | "skipped" | "removed", endedAt: number): void {
    this.sql.exec("UPDATE queue_items SET status = ?, ended_at = ? WHERE id = ?", status, endedAt, id);
  }

  /** Registra o voto. Retorna `false` se a sessão já tinha votado nessa faixa. */
  insertVote(queueItemId: string, sessionId: string, now: number): boolean {
    const cursor = this.sql.exec(
      "INSERT OR IGNORE INTO skip_votes (queue_item_id, session_id, created_at) VALUES (?, ?, ?)",
      queueItemId,
      sessionId,
      now,
    );
    return cursor.rowsWritten > 0;
  }

  getItemOwner(id: string): string | null {
    const row = this.sql.exec<{ session_id: string }>("SELECT session_id FROM queue_items WHERE id = ?", id).toArray()[0];
    return row?.session_id ?? null;
  }

  deleteVotes(queueItemId: string): void {
    this.sql.exec("DELETE FROM skip_votes WHERE queue_item_id = ?", queueItemId);
  }

  // ---------- chat ----------

  insertChat(msg: ChatMessage): void {
    this.sql.exec(
      "INSERT INTO chat_messages (id, session_id, nickname_snapshot, text, sent_at) VALUES (?, ?, ?, ?, ?)",
      msg.id,
      msg.sessionId,
      msg.nickname,
      msg.text,
      msg.sentAt,
    );
  }

  /** As últimas `limit` mensagens, da mais antiga para a mais nova. */
  listChat(limit: number): ChatMessage[] {
    return this.sql
      .exec<{ id: string; session_id: string; nickname_snapshot: string; text: string; sent_at: number }>(
        "SELECT id, session_id, nickname_snapshot, text, sent_at FROM chat_messages ORDER BY id DESC LIMIT ?",
        limit,
      )
      .toArray()
      .reverse()
      .map((r) => ({ id: r.id, sessionId: r.session_id, nickname: r.nickname_snapshot, text: r.text, sentAt: r.sent_at }));
  }

  deleteChatBefore(before: number): void {
    this.sql.exec("DELETE FROM chat_messages WHERE sent_at < ?", before);
  }

  /** Apaga o histórico antigo (seção 7.3, passo 5) e contadores vencidos. */
  cleanup(historyBefore: number, countersBefore: number): void {
    this.sql.exec(
      `DELETE FROM skip_votes WHERE queue_item_id IN (
         SELECT id FROM queue_items WHERE status IN ('played','skipped','removed') AND ended_at < ?)`,
      historyBefore,
    );
    this.sql.exec(
      "DELETE FROM queue_items WHERE status IN ('played','skipped','removed') AND ended_at < ?",
      historyBefore,
    );
    this.sql.exec("DELETE FROM counters WHERE window_start < ?", countersBefore);
  }

  getNowPlaying(): NowPlaying | null {
    const row = this.sql
      .exec<QueueRow>(
        `${QUEUE_SELECT} JOIN room_state s ON s.current_item_id = q.id WHERE s.id = 1`,
      )
      .toArray()[0];
    if (!row || row.started_at === null) return null;
    return { ...toQueueItem(row), startedAt: row.started_at };
  }

  /** Os pendentes na ordem em que vão tocar (rodízio entre pessoas, seção 7.4). */
  listPending(): QueueItem[] {
    const pending = this.sql
      .exec<QueueRow>(`${QUEUE_SELECT} WHERE q.status = 'pending' ORDER BY q.id`)
      .toArray()
      .map(toQueueItem)
      .map((item) => ({ ...item, sessionId: item.addedBy.sessionId }));
    return roundRobin(pending, this.lastStartedBySession()).map(({ sessionId: _, ...item }) => item);
  }

  /** Quando cada sessão teve uma música iniciada pela última vez. */
  private lastStartedBySession(): Map<string, number> {
    const rows = this.sql
      .exec<{ session_id: string; last: number }>(
        `SELECT session_id, MAX(started_at) AS last FROM queue_items
         WHERE started_at IS NOT NULL GROUP BY session_id`,
      )
      .toArray();
    return new Map(rows.map((r) => [r.session_id, r.last]));
  }

  /** Marca como removidos todos os pendentes da sessão. Retorna quantos eram. */
  removePendingBy(sessionId: string, endedAt: number): number {
    // `rowsWritten` também conta escritas nos índices, então a contagem vem antes.
    const count = this.countPendingBy(sessionId);
    if (count > 0) {
      this.sql.exec(
        "UPDATE queue_items SET status = 'removed', ended_at = ? WHERE session_id = ? AND status = 'pending'",
        endedAt,
        sessionId,
      );
    }
    return count;
  }

  countVotesFrom(queueItemId: string, sessionIds: readonly string[]): number {
    if (sessionIds.length === 0) return 0;
    const placeholders = sessionIds.map(() => "?").join(",");
    return this.sql
      .exec<{ n: number }>(
        `SELECT COUNT(*) AS n FROM skip_votes WHERE queue_item_id = ? AND session_id IN (${placeholders})`,
        queueItemId,
        ...sessionIds,
      )
      .one().n;
  }
}
