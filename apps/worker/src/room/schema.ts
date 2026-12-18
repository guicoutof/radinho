// Migrações do SQLite do Room (seção 7.1 do LLD).
//
// Regras: nunca editar uma migração que já foi para produção. Para mudar o
// esquema, adicione um item novo no fim da lista.

export const MIGRATIONS: readonly string[] = [
  // 1: esquema inicial
  `
  CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,
    nickname    TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );

  CREATE TABLE videos (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    channel     TEXT NOT NULL,
    thumb_url   TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    fetched_at  INTEGER NOT NULL
  );

  CREATE TABLE queue_items (
    id                TEXT PRIMARY KEY,
    video_id          TEXT NOT NULL REFERENCES videos(id),
    session_id        TEXT NOT NULL REFERENCES sessions(id),
    nickname_snapshot TEXT NOT NULL,
    status            TEXT NOT NULL CHECK (status IN ('pending','playing','played','skipped','removed')),
    enqueued_at       INTEGER NOT NULL,
    started_at        INTEGER,
    ended_at          INTEGER
  );
  CREATE INDEX idx_queue_status  ON queue_items (status, id);
  CREATE INDEX idx_queue_video   ON queue_items (video_id, started_at);
  CREATE INDEX idx_queue_session ON queue_items (session_id, status);

  CREATE TABLE skip_votes (
    queue_item_id TEXT NOT NULL,
    session_id    TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    PRIMARY KEY (queue_item_id, session_id)
  );

  CREATE TABLE room_state (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    current_item_id TEXT,
    rev             INTEGER NOT NULL
  );
  INSERT INTO room_state (id, current_item_id, rev) VALUES (1, NULL, 0);

  CREATE TABLE search_cache (
    query        TEXT PRIMARY KEY,
    results_json TEXT NOT NULL,
    fetched_at   INTEGER NOT NULL
  );

  CREATE TABLE counters (
    key          TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count        INTEGER NOT NULL
  );
  `,
  // 2: chat
  `
  CREATE TABLE chat_messages (
    id                TEXT PRIMARY KEY,
    session_id        TEXT NOT NULL,
    nickname_snapshot TEXT NOT NULL,
    text              TEXT NOT NULL,
    sent_at           INTEGER NOT NULL
  );
  CREATE INDEX idx_chat_sent_at ON chat_messages (sent_at);
  `,
];

const SCHEMA_VERSION_KEY = "schema_version";

/**
 * Aplica as migrações pendentes, cada uma numa transação junto com a
 * atualização da versão. Retorna a versão final.
 */
export function migrate(storage: DurableObjectStorage): number {
  const sql = storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");

  const row = sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", SCHEMA_VERSION_KEY).toArray()[0];
  let version = row ? Number(row.value) : 0;

  while (version < MIGRATIONS.length) {
    const next = version + 1;
    const migration = MIGRATIONS[version]!;
    storage.transactionSync(() => {
      sql.exec(migration);
      sql.exec(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        SCHEMA_VERSION_KEY,
        String(next),
      );
    });
    version = next;
  }

  return version;
}
