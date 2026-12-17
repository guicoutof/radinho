// Entrada do Worker: API REST em /api, upgrade de WebSocket em /api/ws.
// O resto (a SPA) é servido pelos assets, configurados no wrangler.jsonc.

import { Hono } from "hono";
import type { AppEnv } from "./app-env.ts";
import { AppError, errorJson } from "./errors.ts";
import { queueRoutes } from "./routes/queue.ts";
import { searchRoutes } from "./routes/search.ts";
import { sessionRoutes } from "./routes/sessions.ts";
import { skipRoutes } from "./routes/skip.ts";
import { stateRoutes } from "./routes/state.ts";
import { wsRoutes } from "./routes/ws.ts";

export { Room } from "./room/room.ts";

const app = new Hono<AppEnv>().basePath("/api");

app.route("/sessions", sessionRoutes);
app.route("/state", stateRoutes);
app.route("/search", searchRoutes);
app.route("/queue", queueRoutes);
app.route("/skip-votes", skipRoutes);

app.route("/ws", wsRoutes);

app.notFound((c) => errorJson(c, "NOT_FOUND", "Rota não encontrada."));

app.onError((err, c) => {
  if (err instanceof AppError) return errorJson(c, err.code, err.message);
  console.error(JSON.stringify({ event: "unhandled_error", message: err.message, stack: err.stack }));
  return c.json({ error: { code: "INTERNAL", message: "Erro interno." } }, 500);
});

export default app satisfies ExportedHandler<Env>;
