// Conexões WebSocket do Room: quem está ouvindo e limite de mensagens
// (seções 7.5 e 8 do LLD).

import { WS_MAX_MESSAGES_PER_WINDOW, WS_MESSAGE_WINDOW_MS } from "@radinho/shared";

/** Estado por conexão, guardado com `serializeAttachment` para sobreviver à hibernação. */
export type ConnAttachment = {
  sessionId: string;
  /** Quando a conexão abriu. Ausente em conexões de antes deste campo existir. */
  connectedAt?: number;
  windowStart: number;
  count: number;
};

export function newAttachment(sessionId: string, now: number): ConnAttachment {
  return { sessionId, connectedAt: now, windowStart: now, count: 0 };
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

/**
 * Sessões distintas com WebSocket aberto, na ordem em que entraram (a conexão
 * mais antiga de cada uma). Duas abas da mesma pessoa contam uma vez.
 */
export function listenerSessionIds(ctx: DurableObjectState, closing?: WebSocket): string[] {
  const firstSeen = new Map<string, number>();
  for (const ws of openSockets(ctx, closing)) {
    const at = readAttachment(ws)?.connectedAt ?? 0;
    for (const tag of ctx.getTags(ws)) {
      const prev = firstSeen.get(tag);
      if (prev === undefined || at < prev) firstSeen.set(tag, at);
    }
  }
  return [...firstSeen].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}
