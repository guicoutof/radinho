// Store da rádio (seção 9.6 do LLD).
//
// As ações que chamam a API não alteram o estado de forma otimista: a mudança
// chega pelo evento do servidor.

import { errorMessage, type EnqueuePlaylistResponse, type ServerMessage } from "@radinho/shared";
import { create } from "zustand";
import * as api from "../api/http.ts";
import type { SyncStatus } from "../player/sync-engine.ts";
import type { ConnectionState } from "../realtime/ws-client.ts";
import { applyEvent, applySnapshot, initialRoomView, type RoomView } from "./radio-reducer.ts";

type Me = { sessionId: string; nickname: string };

const VOLUME_KEY = "radinho.volume";
const DEFAULT_VOLUME = 80;

export type RadioState = RoomView & {
  me: Me | null;
  connection: ConnectionState;
  /** O usuário clicou em "Entrar na rádio" (libera o autoplay). */
  joined: boolean;
  playerStatus: SyncStatus;
  volume: number;
  muted: boolean;

  setMe(me: Me): void;
  setConnection(state: ConnectionState): void;
  handleMessage(msg: ServerMessage): void;
  resync(): Promise<void>;
  join(): void;
  setPlayerStatus(status: SyncStatus): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;

  enqueue(url: string): Promise<void>;
  enqueuePlaylist(url: string): Promise<EnqueuePlaylistResponse>;
  removeItem(itemId: string): Promise<void>;
  clearMine(): Promise<number>;
  rename(nickname: string): Promise<void>;
  voteSkip(): Promise<void>;
  /** Erro do último envio no chat, para mostrar abaixo do campo. */
  chatError: string | null;
  /** Definido por quem cria o WebSocket. Retorna `false` sem conexão. */
  setChatSender(sender: (text: string) => boolean): void;
  sendChat(text: string): boolean;
  clearChatError(): void;
};

let chatSender: ((text: string) => boolean) | null = null;

export const useRadio = create<RadioState>()((set, get) => ({
  ...initialRoomView,
  me: null,
  connection: "closed",
  joined: false,
  playerStatus: { kind: "idle" },
  chatError: null,
  ...loadVolume(),

  setMe: (me) => set({ me }),
  setConnection: (connection) => set({ connection }),
  join: () => set({ joined: true }),
  setPlayerStatus: (playerStatus) => set({ playerStatus }),

  setVolume(volume) {
    set({ volume, muted: volume === 0 ? get().muted : false });
    saveVolume(get());
  },

  setMuted(muted) {
    set({ muted });
    saveVolume(get());
  },

  setChatSender(sender) {
    chatSender = sender;
  },
  sendChat(text) {
    const sent = chatSender?.(text) ?? false;
    set({ chatError: sent ? null : "Sem conexão. Tente de novo em instantes." });
    return sent;
  },
  clearChatError: () => set({ chatError: null }),
  handleMessage(msg) {
    if (msg.type === "chat.error") {
      set({ chatError: errorMessage(msg.data.code) });
      return;
    }
    if (msg.type === "user.nickname_changed") {
      const me = get().me;
      if (me && me.sessionId === msg.data.sessionId) set({ me: { ...me, nickname: msg.data.nickname } });
      // Segue para o reducer, que atualiza o nome na lista de ouvintes.
    }
    const { view, needsResync } = applyEvent(pickView(get()), msg);
    set(view);
    if (needsResync) void get().resync();
  },

  async resync() {
    try {
      const snap = await api.getState();
      set(applySnapshot(pickView(get()), snap, false));
    } catch {
      // O próximo evento ou a reconexão corrigem.
    }
  },

  async enqueue(url) {
    await api.enqueue(url);
  },

  enqueuePlaylist: (url) => api.enqueuePlaylist(url),
  async removeItem(itemId) {
    await api.removeItem(itemId);
  },
  clearMine: () => api.clearMine(),

  async rename(nickname) {
    const saved = await api.renameMe(nickname);
    const me = get().me;
    if (me) set({ me: { ...me, nickname: saved } });
  },

  async voteSkip() {
    const current = get().nowPlaying;
    if (!current) return;
    const markVoted = () => {
      const s = get();
      // Só marca se a faixa ainda é a mesma: o voto não vale para a próxima.
      if (s.nowPlaying?.id === current.id && s.skip) set({ skip: { ...s.skip, votedByMe: true } });
    };
    try {
      const res = await api.voteSkip(current.id);
      if (!res.skipped) markVoted();
    } catch (err) {
      // O servidor não manda "votei" no snapshot; depois de recarregar, a
      // resposta ALREADY_VOTED é como o cliente descobre.
      if (err instanceof api.ApiError && err.code === "ALREADY_VOTED") {
        markVoted();
        return;
      }
      throw err;
    }
  },
}));

function pickView(s: RadioState): RoomView {
  return {
    rev: s.rev,
    nowPlaying: s.nowPlaying,
    queue: s.queue,
    skip: s.skip,
    listeners: s.listeners,
    listenerNames: s.listenerNames,
    chat: s.chat,
  };
}

function loadVolume(): { volume: number; muted: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? "null") as { volume?: unknown; muted?: unknown } | null;
    const volume = typeof raw?.volume === "number" ? Math.min(100, Math.max(0, raw.volume)) : DEFAULT_VOLUME;
    return { volume, muted: raw?.muted === true };
  } catch {
    return { volume: DEFAULT_VOLUME, muted: false };
  }
}

function saveVolume(s: { volume: number; muted: boolean }): void {
  try {
    localStorage.setItem(VOLUME_KEY, JSON.stringify({ volume: s.volume, muted: s.muted }));
  } catch {
    // Sem localStorage, o volume vale só nesta aba.
  }
}
