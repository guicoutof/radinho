// Cota de busca (seção 7.7 do LLD).
//
// A cota de busca do YouTube zera à meia-noite do horário do Pacífico, então o
// contador diário usa a data em America/Los_Angeles.

import { SEARCH_DAILY_BUDGET, SEARCH_PER_SESSION_PER_HOUR } from "@radinho/shared";
import { hitRateLimit } from "./rate-limit.ts";

const HOUR_MS = 60 * 60 * 1000;
const PACIFIC = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Data no horário do Pacífico, no formato YYYY-MM-DD. */
export function pacificDate(now: number): string {
  return PACIFIC.format(now);
}

const dayKey = (now: number) => `search:day:${pacificDate(now)}`;

export function searchesUsedToday(sql: SqlStorage, now: number): number {
  const row = sql.exec<{ count: number }>("SELECT count FROM counters WHERE key = ?", dayKey(now)).toArray()[0];
  return row?.count ?? 0;
}

export function remainingToday(sql: SqlStorage, now: number): number {
  return Math.max(0, SEARCH_DAILY_BUDGET - searchesUsedToday(sql, now));
}

export type ReserveResult = { ok: true; remainingToday: number } | { ok: false; code: "RATE_LIMITED" | "SEARCH_QUOTA_EXHAUSTED" };

/** Reserva uma busca para a sessão, se ainda houver cota no dia e na hora. */
export function reserveSearch(sql: SqlStorage, sessionId: string, now: number): ReserveResult {
  if (remainingToday(sql, now) === 0) return { ok: false, code: "SEARCH_QUOTA_EXHAUSTED" };
  if (!hitRateLimit(sql, `search:s:${sessionId}`, HOUR_MS, SEARCH_PER_SESSION_PER_HOUR, now)) {
    return { ok: false, code: "RATE_LIMITED" };
  }
  sql.exec(
    `INSERT INTO counters (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET count = count + 1`,
    dayKey(now),
    now,
  );
  return { ok: true, remainingToday: remainingToday(sql, now) };
}

/** O Google avisou que a cota acabou: marca o dia como esgotado. */
export function markExhausted(sql: SqlStorage, now: number): void {
  sql.exec(
    `INSERT INTO counters (key, window_start, count) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET count = excluded.count`,
    dayKey(now),
    now,
    SEARCH_DAILY_BUDGET,
  );
}
