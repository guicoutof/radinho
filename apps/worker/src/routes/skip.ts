// Votação para pular (seção 7.6 do LLD).

import { SkipVoteBodySchema } from "@radinho/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { requireSession } from "../auth/middleware.ts";
import { errorJson } from "../errors.ts";
import { getRoom } from "../room/stub.ts";

export const skipRoutes = new Hono<AppEnv>().post("/", requireSession, async (c) => {
  const parsed = SkipVoteBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return errorJson(c, "BAD_REQUEST");

  const result = await getRoom(c.env).voteSkip(c.get("sessionId"), parsed.data.queueItemId);
  if (!result.ok) return errorJson(c, result.code);
  return c.json(result.value);
});
