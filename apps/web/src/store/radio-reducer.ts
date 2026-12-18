// Aplicação de snapshots e eventos ao estado da rádio (seções 8 e 9.6 do LLD).
//
// Regras de ordem:
// - Eventos com `rev` menor ou igual ao último visto são descartados.
// - Um salto de `rev` indica evento perdido: o evento é aplicado (ele traz a
//   lista ou a faixa completa) e o chamador relê o estado com GET /api/state.
// - Eventos sem `rev` (presença, apelido, chat) são sempre aplicados.

import {
  CHAT_CLIENT_MAX,
  SKIP_RATIO,
  type ChatMessage,
  type Listener,
  type NowPlaying,
  type QueueItem,
  type RoomSnapshot,
  type ServerMessage,
} from "@radinho/shared";

export type SkipView = { votes: number; required: number; votedByMe: boolean };

export type RoomView = {
  /** -1 até o primeiro snapshot. */
  rev: number;
  nowPlaying: NowPlaying | null;
  queue: QueueItem[];
  skip: SkipView | null;
  listeners: number;
  /** Até LISTENER_NAMES_MAX ouvintes, na ordem em que entraram. */
  listenerNames: Listener[];
  /** Mensagens do chat, da mais antiga para a mais nova (até CHAT_CLIENT_MAX). */
  chat: ChatMessage[];
};

export const initialRoomView: RoomView = {
  rev: -1,
  nowPlaying: null,
  queue: [],
  skip: null,
  listeners: 0,
  listenerNames: [],
  chat: [],
};

export type ApplyResult = { view: RoomView; needsResync: boolean };

/**
 * `force` vale para o snapshot que chega ao conectar o WebSocket: ele é a
 * verdade naquele instante, mesmo que o `rev` tenha voltado (banco recriado).
 */
export function applySnapshot(view: RoomView, snap: RoomSnapshot, force: boolean): RoomView {
  if (!force && snap.rev < view.rev) return view;
  return {
    rev: snap.rev,
    nowPlaying: snap.nowPlaying,
    queue: snap.queue,
    skip: snap.skip ? { ...snap.skip, votedByMe: false } : null,
    listeners: snap.listeners,
    listenerNames: snap.listenerNames,
    // O snapshot traz só as últimas mensagens: junta com as que já estavam na tela.
    chat: mergeChat(view.chat, snap.chat),
  };
}

/** Junta mensagens sem repetir, em ordem de ID (ULID), guardando as últimas CHAT_CLIENT_MAX. */
export function mergeChat(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(-CHAT_CLIENT_MAX);
}

export function applyEvent(view: RoomView, msg: ServerMessage): ApplyResult {
  switch (msg.type) {
    case "state.snapshot":
      return { view: applySnapshot(view, msg.data, true), needsResync: false };

    case "presence.count":
      return {
        view: { ...view, listeners: msg.data.listeners, listenerNames: msg.data.listenerNames },
        needsResync: false,
      };

    case "user.nickname_changed": {
      const { sessionId, nickname } = msg.data;
      if (!view.listenerNames.some((l) => l.sessionId === sessionId)) return { view, needsResync: false };
      const listenerNames = view.listenerNames.map((l) => (l.sessionId === sessionId ? { sessionId, nickname } : l));
      return { view: { ...view, listenerNames }, needsResync: false };
    }

    case "chat.message":
      return { view: { ...view, chat: mergeChat(view.chat, [msg.data]) }, needsResync: false };

    case "chat.error":
    case "time.pong":
      return { view, needsResync: false };

    case "now_playing.changed":
    case "queue.updated":
    case "skip.votes_updated": {
      const { rev } = msg.data;
      if (rev <= view.rev) return { view, needsResync: false };
      const needsResync = view.rev >= 0 && rev > view.rev + 1;
      return { view: { ...applyRevEvent(view, msg), rev }, needsResync };
    }
  }
}

type RevEvent = Extract<ServerMessage, { type: "now_playing.changed" | "queue.updated" | "skip.votes_updated" }>;

function applyRevEvent(view: RoomView, msg: RevEvent): RoomView {
  switch (msg.type) {
    case "now_playing.changed": {
      const np = msg.data.nowPlaying;
      // Votos zeram a cada faixa (seção 6 do HLD).
      const skip = np ? { votes: 0, required: requiredFor(view), votedByMe: false } : null;
      return { ...view, nowPlaying: np, skip };
    }
    case "queue.updated":
      return { ...view, queue: msg.data.queue };
    case "skip.votes_updated": {
      if (view.nowPlaying?.id !== msg.data.queueItemId) return view;
      const votedByMe = view.skip?.votedByMe ?? false;
      return { ...view, skip: { votes: msg.data.votes, required: msg.data.required, votedByMe } };
    }
  }
}

function requiredFor(view: RoomView): number {
  return view.skip?.required ?? Math.max(1, Math.ceil(view.listeners * SKIP_RATIO));
}
