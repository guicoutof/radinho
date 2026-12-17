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

// Headers das respostas da API (os da SPA ficam em apps/web/public/_headers).
app.use(async (c, next) => {
  await next();
  if (c.res.status === 101) return; // upgrade de WebSocket: headers imutáveis
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  // Estado da rádio e sessões nunca devem ficar em cache.
  c.header("Cache-Control", "no-store");
});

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
