// Fila (seções 5.4, 5.5, 6 e 7.4 do LLD).
//
// Fluxo do POST: extrai o videoId → o Room confere rate limit e regras da sala
// → YouTube (1 unidade de cota) → regras do vídeo → o Room insere.

import { extractVideoId, isVideoId } from "@radinho/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { requireSession } from "../auth/middleware.ts";
import { errorJson } from "../errors.ts";
import { logEvent, shortSid } from "../log.ts";
import { getRoom } from "../room/stub.ts";
import { getVideos } from "../youtube/client.ts";
import { validateVideo } from "../youtube/validate.ts";

const MAX_URL_LENGTH = 2048;

type ParsedBody = { videoId: string } | { error: "BAD_REQUEST" | "INVALID_URL" };

/** Aceita `{ url }` (link ou ID) ou `{ videoId }`. */
function parseEnqueueBody(json: unknown): ParsedBody {
  if (typeof json !== "object" || json === null) return { error: "BAD_REQUEST" };
  const body = json as Record<string, unknown>;

  if (typeof body.url === "string") {
    if (body.url.length > MAX_URL_LENGTH) return { error: "INVALID_URL" };
    const videoId = extractVideoId(body.url);
    return videoId ? { videoId } : { error: "INVALID_URL" };
  }
  if (typeof body.videoId === "string") {
    return isVideoId(body.videoId) ? { videoId: body.videoId } : { error: "INVALID_URL" };
  }
  return { error: "BAD_REQUEST" };
}

export const queueRoutes = new Hono<AppEnv>()
  .use(requireSession)

  .post("/", async (c) => {
    const sessionId = c.get("sessionId");
    const reject = (code: Parameters<typeof errorJson>[1]) => {
      logEvent("queue.rejected", { sessionId: shortSid(sessionId), code });
      return errorJson(c, code);
    };

    const parsed = parseEnqueueBody(await c.req.json().catch(() => null));
    if ("error" in parsed) return reject(parsed.error);

    const room = getRoom(c.env);
    const precheck = await room.precheckEnqueue(sessionId, parsed.videoId);
    if (!precheck.ok) return reject(precheck.code);

    const [video] = await getVideos([parsed.videoId], c.env.YT_API_KEY);
    const invalid = validateVideo(video);
    if (invalid || !video) return reject(invalid ?? "VIDEO_NOT_FOUND");

    const result = await room.enqueue(sessionId, video);
    if (!result.ok) return reject(result.code);
    return c.json(result.value, 201);
  })

  .delete("/:id", async (c) => {
    const result = await getRoom(c.env).removeItem(c.get("sessionId"), c.req.param("id"));
    if (!result.ok) return errorJson(c, result.code);
    return c.body(null, 204);
  });
