// Busca no YouTube com cache e cota (seção 7.7 do LLD).
//
// Fluxo: normaliza o termo → cache de 24 h (não gasta cota nem conta no rate
// limit) → reserva de cota → search.list + videos.list → guarda → responde.

import { SearchQuerySchema, type SearchResponse, type VideoMeta, type VideoSummary } from "@radinho/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { requireSession } from "../auth/middleware.ts";
import { AppError, errorJson } from "../errors.ts";
import { logEvent, shortSid } from "../log.ts";
import { getRoom } from "../room/stub.ts";
import { searchVideos } from "../youtube/client.ts";
import { validateVideo } from "../youtube/validate.ts";

/** Minúsculas, sem espaços nas pontas e com espaços simples. */
export function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ");
}

function toSummary(v: VideoMeta): VideoSummary {
  return { videoId: v.id, title: v.title, channel: v.channel, thumbUrl: v.thumbUrl, durationMs: v.durationMs };
}

export const searchRoutes = new Hono<AppEnv>().get("/", requireSession, async (c) => {
  const parsed = SearchQuerySchema.safeParse({ q: c.req.query("q") ?? "" });
  if (!parsed.success) return errorJson(c, "BAD_REQUEST", "Digite o que você quer buscar.");

  const query = normalizeQuery(parsed.data.q);
  const sessionId = c.get("sessionId");
  const room = getRoom(c.env);

  const cached = await room.searchCached(query);
  if (cached) {
    logEvent("search.cache_hit", { sessionId: shortSid(sessionId) });
    const body: SearchResponse = { results: cached, remainingToday: await room.searchRemainingToday() };
    return c.json(body);
  }

  const reserved = await room.reserveSearch(sessionId);
  if (!reserved.ok) {
    if (reserved.code === "SEARCH_QUOTA_EXHAUSTED") logEvent("search.quota_exhausted");
    return errorJson(c, reserved.code);
  }

  logEvent("search.youtube_call", { sessionId: shortSid(sessionId), remainingToday: reserved.remainingToday });
  let videos: VideoMeta[];
  try {
    videos = await searchVideos(query, c.env.YT_API_KEY);
  } catch (err) {
    if (err instanceof AppError && err.code === "SEARCH_QUOTA_EXHAUSTED") {
      await room.markSearchExhausted();
      logEvent("search.quota_exhausted", { source: "google" });
    }
    throw err;
  }

  // Só ficam os vídeos que poderiam entrar na fila (seção 5.5).
  const results = videos.filter((v) => validateVideo(v) === null).map(toSummary);
  await room.storeSearch(query, results);

  const body: SearchResponse = { results, remainingToday: reserved.remainingToday };
  return c.json(body);
});
