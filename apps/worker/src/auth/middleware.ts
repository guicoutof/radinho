import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../app-env.ts";
import { errorJson } from "../errors.ts";
import { verifyToken } from "./token.ts";

const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/** Exige `Authorization: Bearer <token>` válido e coloca `sessionId` no contexto. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const match = BEARER.exec(c.req.header("Authorization") ?? "");
  const payload = match ? await verifyToken(match[1]!, c.env.SESSION_HMAC_KEY) : null;
  if (!payload) return errorJson(c, "UNAUTHORIZED");

  c.set("sessionId", payload.sid);
  await next();
});
