import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { notImplemented } from "../errors.ts";

// Passo 8 (seção 7.7).
export const searchRoutes = new Hono<AppEnv>().get("/", notImplemented);
