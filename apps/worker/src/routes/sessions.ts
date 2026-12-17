// Sessões anônimas (seção 7 do HLD, seções 5.3 e 6 do LLD).

import { RenameBodySchema, type CreateSessionResponse, type RenameResponse } from "@radinho/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { requireSession } from "../auth/middleware.ts";
import { signToken } from "../auth/token.ts";
import { errorJson } from "../errors.ts";
import { logEvent, shortSid } from "../log.ts";
import { generateNickname } from "../nickname/generator.ts";
import { getRoom } from "../room/stub.ts";

export const sessionRoutes = new Hono<AppEnv>()
  .post("/", async (c) => {
    const sessionId = crypto.randomUUID();
    const nickname = generateNickname();
    const token = await signToken(sessionId, c.env.SESSION_HMAC_KEY);

    await getRoom(c.env).createSession(sessionId, nickname);
    logEvent("session.created", { sessionId: shortSid(sessionId) });

    const body: CreateSessionResponse = { token, sessionId, nickname };
    return c.json(body, 201);
  })

  .patch("/me", requireSession, async (c) => {
    const json: unknown = await c.req.json().catch(() => undefined);
    if (json === undefined) return errorJson(c, "BAD_REQUEST");

    const parsed = RenameBodySchema.safeParse(json);
    if (!parsed.success) return errorJson(c, "INVALID_NICKNAME");

    const { nickname } = parsed.data;
    await getRoom(c.env).renameSession(c.get("sessionId"), nickname);

    const body: RenameResponse = { nickname };
    return c.json(body);
  });
