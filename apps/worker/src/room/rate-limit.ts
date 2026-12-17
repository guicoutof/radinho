// Rate limit de janela fixa sobre a tabela `counters` (seção 7.8 do LLD).

/**
 * Registra uma tentativa. Retorna `true` se ela cabe no limite. Tentativas
 * recusadas não contam.
 */
export function hitRateLimit(sql: SqlStorage, key: string, windowMs: number, limit: number, now: number): boolean {
  const row = sql
    .exec<{ window_start: number; count: number }>("SELECT window_start, count FROM counters WHERE key = ?", key)
    .toArray()[0];

  if (!row || now - row.window_start >= windowMs) {
    sql.exec(
      `INSERT INTO counters (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1`,
      key,
      now,
    );
    return true;
  }

  if (row.count >= limit) return false;
  sql.exec("UPDATE counters SET count = count + 1 WHERE key = ?", key);
  return true;
}
