// Cliente da YouTube Data API v3 (seção 5.4 do LLD).
//
// A URL das chamadas leva a chave da API, então ela nunca vai para os logs.

import type { VideoMeta } from "@radinho/shared";
import { z } from "zod";
import { AppError } from "../errors.ts";
import { logEvent } from "../log.ts";
import { parseIsoDuration } from "./duration.ts";

const API_BASE = "https://www.googleapis.com/youtube/v3";
const REGION = "BR";
const MAX_IDS_PER_CALL = 50;

const Thumb = z.object({ url: z.string() });

const VideosResponse = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z.object({
          title: z.string(),
          channelTitle: z.string(),
          liveBroadcastContent: z.string().optional(),
          thumbnails: z.object({ medium: Thumb.optional(), default: Thumb.optional() }).optional(),
        }),
        contentDetails: z.object({
          duration: z.string(),
          regionRestriction: z
            .object({ allowed: z.array(z.string()).optional(), blocked: z.array(z.string()).optional() })
            .optional(),
        }),
        status: z.object({ embeddable: z.boolean() }),
      }),
    )
    .default([]),
});

type VideoItem = z.infer<typeof VideosResponse>["items"][number];

/** Busca os metadados de até 50 vídeos (1 unidade de cota). Vídeos inexistentes não aparecem. */
export async function getVideos(ids: readonly string[], apiKey: string): Promise<VideoMeta[]> {
  if (ids.length === 0) return [];
  if (ids.length > MAX_IDS_PER_CALL) throw new Error(`no máximo ${MAX_IDS_PER_CALL} IDs por chamada`);

  const url = new URL(`${API_BASE}/videos`);
  url.searchParams.set("part", "snippet,contentDetails,status");
  url.searchParams.set("id", ids.join(","));
  url.searchParams.set("key", apiKey);

  const json = await callApi(url, "videos.list");
  const parsed = VideosResponse.safeParse(json);
  if (!parsed.success) {
    logEvent("youtube.error", { endpoint: "videos.list", reason: "unexpected_response" });
    throw new AppError("YOUTUBE_UNAVAILABLE");
  }
  return parsed.data.items.map(toVideoMeta);
}

async function callApi(url: URL, endpoint: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  } catch {
    logEvent("youtube.error", { endpoint, reason: "network" });
    throw new AppError("YOUTUBE_UNAVAILABLE");
  }

  if (!res.ok) {
    // O corpo de erro do Google traz o motivo (quotaExceeded, keyInvalid...).
    const reason = await res
      .json()
      .then((b: unknown) => (b as { error?: { errors?: { reason?: string }[] } }).error?.errors?.[0]?.reason)
      .catch(() => undefined);
    logEvent("youtube.error", { endpoint, status: res.status, reason: reason ?? "unknown" });
    throw new AppError("YOUTUBE_UNAVAILABLE");
  }

  return res.json();
}

function toVideoMeta(item: VideoItem): VideoMeta {
  const restriction = item.contentDetails.regionRestriction;
  const blockedInBR =
    (restriction?.blocked?.includes(REGION) ?? false) ||
    (restriction?.allowed !== undefined && !restriction.allowed.includes(REGION));

  return {
    id: item.id,
    title: item.snippet.title,
    channel: item.snippet.channelTitle,
    thumbUrl: item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url ?? "",
    durationMs: parseIsoDuration(item.contentDetails.duration) ?? 0,
    embeddable: item.status.embeddable,
    isLive: (item.snippet.liveBroadcastContent ?? "none") !== "none",
    blockedInBR,
  };
}
