import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { getRoom } from "../room/stub.ts";

export const stateRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const snapshot = await getRoom(c.env).getSnapshot();
  return c.json(snapshot);
});
