// Conexões WebSocket do Room: quem está ouvindo e limite de mensagens
// (seções 7.5 e 8 do LLD).

import { WS_MAX_MESSAGES_PER_WINDOW, WS_MESSAGE_WINDOW_MS } from "@radinho/shared";

/** Estado por conexão, guardado com `serializeAttachment` para sobreviver à hibernação. */
export type ConnAttachment = {
  sessionId: string;
  windowStart: number;
  count: number;
};

export function newAttachment(sessionId: string, now: number): ConnAttachment {
  return { sessionId, windowStart: now, count: 0 };
}

export function readAttachment(ws: WebSocket): ConnAttachment | null {
  const value = ws.deserializeAttachment() as ConnAttachment | null;
  return value && typeof value.sessionId === "string" ? value : null;
}

/** Conta uma mensagem recebida. Retorna `false` se a conexão passou do limite. */
export function countMessage(ws: WebSocket, now: number): boolean {
  const att = readAttachment(ws);
  if (!att) return false;
  const next =
    now - att.windowStart >= WS_MESSAGE_WINDOW_MS
      ? { ...att, windowStart: now, count: 1 }
      : { ...att, count: att.count + 1 };
  ws.serializeAttachment(next);
  return next.count <= WS_MAX_MESSAGES_PER_WINDOW;
}

/** Conexões abertas, sem a que está fechando (se houver). */
export function openSockets(ctx: DurableObjectState, closing?: WebSocket): WebSocket[] {
  return ctx
    .getWebSockets()
    .filter((ws) => ws !== closing && ws.readyState !== WebSocket.CLOSING && ws.readyState !== WebSocket.CLOSED);
}

/** Sessões distintas com WebSocket aberto. Duas abas da mesma pessoa contam uma vez. */
export function listenerSessionIds(ctx: DurableObjectState, closing?: WebSocket): string[] {
  const ids = new Set<string>();
  for (const ws of openSockets(ctx, closing)) {
    for (const tag of ctx.getTags(ws)) ids.add(tag);
  }
  return [...ids];
}
