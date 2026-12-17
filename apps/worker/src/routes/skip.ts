import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { notImplemented } from "../errors.ts";

// Passo 7 (seção 7.6).
export const skipRoutes = new Hono<AppEnv>().post("/", notImplemented);
