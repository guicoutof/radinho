import { env, runInDurableObject } from "cloudflare:test";
import type { VideoMeta } from "@radinho/shared";
import type { Room } from "../src/room/room.ts";

let counter = 0;

/** Uma sala nova e isolada para cada teste. */
export function freshRoom(prefix = "test") {
  counter++;
  return env.ROOM.get(env.ROOM.idFromName(`${prefix}-${counter}-${crypto.randomUUID()}`));
}

export type RoomStub = ReturnType<typeof freshRoom>;

/** ID de vídeo válido (11 caracteres) a partir de um número. */
export function videoId(n: number): string {
  return `vid${String(n).padStart(8, "0")}`;
}

export function video(n: number, overrides: Partial<VideoMeta> = {}): VideoMeta {
  return {
    id: videoId(n),
    title: `Música ${n}`,
    channel: "Canal",
    thumbUrl: `https://i.ytimg.com/vi/${videoId(n)}/mqdefault.jpg`,
    durationMs: 180_000,
    embeddable: true,
    isLive: false,
    blockedInBR: false,
    ...overrides,
  };
}

/** Lê dados do SQLite da sala. */
export function query<T extends Record<string, SqlStorageValue>>(stub: RoomStub, sql: string, ...params: SqlStorageValue[]) {
  return runInDurableObject(stub, (_room: Room, state) => state.storage.sql.exec<T>(sql, ...params).toArray());
}

/** Executa SQL na sala (por exemplo, para simular que o tempo passou). */
export function exec(stub: RoomStub, sql: string, ...params: SqlStorageValue[]) {
  return runInDurableObject(stub, (_room: Room, state) => {
    state.storage.sql.exec(sql, ...params);
  });
}

export function getAlarm(stub: RoomStub) {
  return runInDurableObject(stub, (_room: Room, state) => state.storage.getAlarm());
}

export function setAlarm(stub: RoomStub, at: number) {
  return runInDurableObject(stub, (_room: Room, state) => state.storage.setAlarm(at));
}

/** Faz a faixa atual ter começado há mais tempo que a duração dela. */
export function endCurrentTrack(stub: RoomStub) {
  return exec(
    stub,
    `UPDATE queue_items SET started_at = ? - (SELECT duration_ms FROM videos v WHERE v.id = queue_items.video_id) - 1000
     WHERE id = (SELECT current_item_id FROM room_state WHERE id = 1)`,
    Date.now(),
  );
}

/** Zera fila, votos, contadores, conexões e alarm da sala. */
export function resetRoom(stub: RoomStub) {
  return runInDurableObject(stub, async (_room: Room, state) => {
    for (const ws of state.getWebSockets()) {
      try {
        ws.close(1000, "reset");
      } catch {
        // já fechado
      }
    }
    const sql = state.storage.sql;
    sql.exec("DELETE FROM skip_votes");
    sql.exec("DELETE FROM queue_items");
    sql.exec("DELETE FROM counters");
    sql.exec("DELETE FROM chat_messages");
    sql.exec("UPDATE room_state SET current_item_id = NULL WHERE id = 1");
    await state.storage.deleteAlarm();
  });
}
