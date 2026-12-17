// Upgrade de WebSocket (seções 5.3 e 7.5 do LLD).
//
// O navegador não manda headers customizados no WebSocket, então o token vem
// em `?token=`. Com token inválido, a conexão é aceita e fechada na hora com o
// código 4001: o navegador não expõe o status HTTP de um handshake recusado, e
// sem esse código o cliente não saberia que precisa de outra sessão.

import { WS_CLOSE_UNAUTHORIZED } from "@radinho/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app-env.ts";
import { verifyToken } from "../auth/token.ts";
import { SESSION_HEADER } from "../room/room.ts";
import { getRoom } from "../room/stub.ts";

export const wsRoutes = new Hono<AppEnv>().get("/", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.json({ error: { code: "BAD_REQUEST", message: "Esperado WebSocket." } }, 426);
  }

  const token = c.req.query("token") ?? "";
  const payload = await verifyToken(token, c.env.SESSION_HMAC_KEY);
  if (!payload) return closedSocket(WS_CLOSE_UNAUTHORIZED, "unauthorized");

  // Monta a requisição interna do zero: nenhum X-Session-Id vindo do cliente passa.
  const headers = new Headers(c.req.raw.headers);
  headers.delete(SESSION_HEADER);
  headers.set(SESSION_HEADER, payload.sid);
  return getRoom(c.env).fetch(new Request(c.req.url, { method: "GET", headers }));
});

function closedSocket(code: number, reason: string): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}
