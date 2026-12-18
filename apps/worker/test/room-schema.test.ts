import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { Room } from "../src/room/room.ts";
import { MIGRATIONS, migrate } from "../src/room/schema.ts";

function freshRoom(name: string) {
  return env.ROOM.get(env.ROOM.idFromName(name));
}

describe("migrações do Room", () => {
  it("cria todas as tabelas da seção 7.1", async () => {
    await runInDurableObject(freshRoom("schema-tables"), async (_room: Room, state) => {
      const tables = state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .toArray()
        .map((r) => r.name);
      expect(tables).toEqual(
        expect.arrayContaining([
          "chat_messages",
          "counters",
          "meta",
          "queue_items",
          "room_state",
          "search_cache",
          "sessions",
          "skip_votes",
          "videos",
        ]),
      );
    });
  });

  it("grava a versão e não reaplica migrações já feitas", async () => {
    await runInDurableObject(freshRoom("schema-idempotent"), async (_room: Room, state) => {
      expect(migrate(state.storage)).toBe(MIGRATIONS.length);
      expect(migrate(state.storage)).toBe(MIGRATIONS.length);
      const rows = state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM room_state").one();
      expect(rows.n).toBe(1);
    });
  });

  it("recusa status inválido em queue_items", async () => {
    await runInDurableObject(freshRoom("schema-check"), async (_room: Room, state) => {
      const sql = state.storage.sql;
      sql.exec("INSERT INTO sessions VALUES ('s1', 'Ana', 0)");
      sql.exec("INSERT INTO videos VALUES ('dQw4w9WgXcQ', 't', 'c', 'u', 1000, 0)");
      expect(() =>
        sql.exec("INSERT INTO queue_items VALUES ('q1', 'dQw4w9WgXcQ', 's1', 'Ana', 'tocando', 0, NULL, NULL)"),
      ).toThrow();
    });
  });
});

describe("Room.getSnapshot", () => {
  it("retorna a sala vazia", async () => {
    const snapshot = await freshRoom("snapshot-empty").getSnapshot();
    expect(snapshot).toMatchObject({ rev: 0, nowPlaying: null, queue: [], skip: null, listeners: 0 });
  });

  it("lista os itens pendentes em ordem e a faixa atual", async () => {
    const stub = freshRoom("snapshot-items");
    await runInDurableObject(stub, async (_room: Room, state) => {
      const sql = state.storage.sql;
      sql.exec("INSERT INTO sessions VALUES ('s1', 'Ana', 0)");
      sql.exec("INSERT INTO videos VALUES ('aaaaaaaaaaa', 'A', 'Canal', 'thumb-a', 60000, 0)");
      sql.exec("INSERT INTO videos VALUES ('bbbbbbbbbbb', 'B', 'Canal', 'thumb-b', 90000, 0)");
      sql.exec("INSERT INTO videos VALUES ('ccccccccccc', 'C', 'Canal', 'thumb-c', 30000, 0)");
      sql.exec("INSERT INTO queue_items VALUES ('01A', 'aaaaaaaaaaa', 's1', 'Ana', 'playing', 1, 5000, NULL)");
      sql.exec("INSERT INTO queue_items VALUES ('01C', 'ccccccccccc', 's1', 'Ana', 'pending', 3, NULL, NULL)");
      sql.exec("INSERT INTO queue_items VALUES ('01B', 'bbbbbbbbbbb', 's1', 'Ana', 'pending', 2, NULL, NULL)");
      sql.exec("UPDATE room_state SET current_item_id = '01A', rev = 7 WHERE id = 1");
    });

    const snapshot = await stub.getSnapshot();
    expect(snapshot.rev).toBe(7);
    expect(snapshot.nowPlaying).toMatchObject({ id: "01A", videoId: "aaaaaaaaaaa", startedAt: 5000 });
    expect(snapshot.queue.map((q) => q.id)).toEqual(["01B", "01C"]);
    expect(snapshot.skip).toMatchObject({ votes: 0 });
  });
});
