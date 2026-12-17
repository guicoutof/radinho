// Store da rádio (seção 9.6 do LLD).
//
// As ações que chamam a API não alteram o estado de forma otimista: a mudança
// chega pelo evento do servidor.

import type { ServerMessage } from "@radinho/shared";
import { create } from "zustand";
import * as api from "../api/http.ts";
import type { ConnectionState } from "../realtime/ws-client.ts";
import { applyEvent, applySnapshot, initialRoomView, type RoomView } from "./radio-reducer.ts";

type Me = { sessionId: string; nickname: string };

export type RadioState = RoomView & {
  me: Me | null;
  connection: ConnectionState;

  setMe(me: Me): void;
  setConnection(state: ConnectionState): void;
  handleMessage(msg: ServerMessage): void;
  resync(): Promise<void>;

  enqueue(url: string): Promise<void>;
  removeItem(itemId: string): Promise<void>;
  rename(nickname: string): Promise<void>;
};

export const useRadio = create<RadioState>()((set, get) => ({
  ...initialRoomView,
  me: null,
  connection: "closed",

  setMe: (me) => set({ me }),
  setConnection: (connection) => set({ connection }),

  handleMessage(msg) {
    if (msg.type === "user.nickname_changed") {
      const me = get().me;
      if (me && me.sessionId === msg.data.sessionId) set({ me: { ...me, nickname: msg.data.nickname } });
      return;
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

  async removeItem(itemId) {
    await api.removeItem(itemId);
  },

  async rename(nickname) {
    const saved = await api.renameMe(nickname);
    const me = get().me;
    if (me) set({ me: { ...me, nickname: saved } });
  },
}));

function pickView(s: RadioState): RoomView {
  return { rev: s.rev, nowPlaying: s.nowPlaying, queue: s.queue, skip: s.skip, listeners: s.listeners };
}
