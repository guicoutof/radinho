import { CHAT_CLIENT_MAX, type NowPlaying, type QueueItem, type RoomSnapshot } from "@radinho/shared";
import { describe, expect, it } from "vitest";
import { applyEvent, applySnapshot, initialRoomView, mergeChat, type RoomView } from "./radio-reducer.ts";

function item(id: string): QueueItem {
  return {
    id,
    videoId: "dQw4w9WgXcQ",
    title: id,
    channel: "c",
    thumbUrl: "",
    durationMs: 1000,
    addedBy: { sessionId: "s", nickname: "n" },
    enqueuedAt: 0,
  };
}

function playing(id: string): NowPlaying {
  return { ...item(id), startedAt: 100 };
}

function snapshot(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return { rev: 10, serverTime: 0, nowPlaying: null, queue: [], skip: null, listeners: 2, listenerNames: [], chat: [], ...over };
}

const base: RoomView = applySnapshot(initialRoomView, snapshot(), true);

describe("applySnapshot", () => {
  it("ignora snapshot mais antigo, a menos que seja forçado", () => {
    const old = snapshot({ rev: 5, listeners: 9 });
    expect(applySnapshot(base, old, false)).toBe(base);
    expect(applySnapshot(base, old, true).rev).toBe(5);
  });
});

describe("applyEvent", () => {
  it("aplica o evento seguinte sem pedir ressincronização", () => {
    const r = applyEvent(base, { type: "queue.updated", data: { rev: 11, queue: [item("a")] } });
    expect(r.view.queue.map((q) => q.id)).toEqual(["a"]);
    expect(r.view.rev).toBe(11);
    expect(r.needsResync).toBe(false);
  });

  it("descarta evento com rev já visto", () => {
    for (const rev of [9, 10]) {
      const r = applyEvent(base, { type: "queue.updated", data: { rev, queue: [item("x")] } });
      expect(r.view).toBe(base);
    }
  });

  it("aplica e pede ressincronização quando há salto de rev", () => {
    const r = applyEvent(base, {
      type: "now_playing.changed",
      data: { rev: 13, nowPlaying: playing("b"), reason: "ended" },
    });
    expect(r.view.nowPlaying?.id).toBe("b");
    expect(r.view.rev).toBe(13);
    expect(r.needsResync).toBe(true);
  });

  it("troca de faixa zera os votos", () => {
    const withVotes: RoomView = {
      ...base,
      nowPlaying: playing("a"),
      skip: { votes: 1, required: 1, votedByMe: true },
    };
    const r = applyEvent(withVotes, {
      type: "now_playing.changed",
      data: { rev: 11, nowPlaying: playing("b"), reason: "ended" },
    });
    expect(r.view.skip).toEqual({ votes: 0, required: 1, votedByMe: false });
  });

  it("silêncio apaga os votos", () => {
    const r = applyEvent(
      { ...base, nowPlaying: playing("a"), skip: { votes: 1, required: 1, votedByMe: false } },
      { type: "now_playing.changed", data: { rev: 11, nowPlaying: null, reason: "ended" } },
    );
    expect(r.view.nowPlaying).toBeNull();
    expect(r.view.skip).toBeNull();
  });

  it("ignora votos de uma faixa que não é a atual", () => {
    const view = { ...base, nowPlaying: playing("a"), skip: { votes: 0, required: 1, votedByMe: false } };
    const r = applyEvent(view, {
      type: "skip.votes_updated",
      data: { rev: 11, queueItemId: "outra", votes: 5, required: 1 },
    });
    expect(r.view.skip?.votes).toBe(0);
  });

  it("presença não depende de rev", () => {
    const listenerNames = [{ sessionId: "a", nickname: "Ana" }];
    const r = applyEvent(base, { type: "presence.count", data: { listeners: 7, listenerNames } });
    expect(r.view.listeners).toBe(7);
    expect(r.view.listenerNames).toEqual(listenerNames);
    expect(r.view.rev).toBe(10);
  });

  it("snapshot do WebSocket substitui tudo, mesmo com rev menor", () => {
    const r = applyEvent(base, { type: "state.snapshot", data: snapshot({ rev: 0, listeners: 1 }) });
    expect(r.view.rev).toBe(0);
    expect(r.view.listeners).toBe(1);
  });

  it("o primeiro evento antes de qualquer snapshot não pede ressincronização", () => {
    const r = applyEvent(initialRoomView, { type: "queue.updated", data: { rev: 50, queue: [] } });
    expect(r.needsResync).toBe(false);
  });
});

describe("nomes dos ouvintes", () => {
  const withNames = applySnapshot(
    initialRoomView,
    snapshot({
      listeners: 2,
      listenerNames: [
        { sessionId: "a", nickname: "Ana" },
        { sessionId: "b", nickname: "Bia" },
      ],
    }),
    true,
  );

  it("vêm do snapshot", () => {
    expect(withNames.listenerNames.map((l) => l.nickname)).toEqual(["Ana", "Bia"]);
  });

  it("a troca de apelido atualiza a lista", () => {
    const r = applyEvent(withNames, { type: "user.nickname_changed", data: { sessionId: "b", nickname: "Bianca" } });
    expect(r.view.listenerNames.map((l) => l.nickname)).toEqual(["Ana", "Bianca"]);
    expect(r.view.rev).toBe(withNames.rev);
  });

  it("troca de apelido de quem não está na lista não muda nada", () => {
    const r = applyEvent(withNames, { type: "user.nickname_changed", data: { sessionId: "z", nickname: "Zé" } });
    expect(r.view).toBe(withNames);
  });
});

describe("chat", () => {
  const msg = (id: string, text = id) => ({ id, sessionId: "s", nickname: "Ana", text, sentAt: 0 });

  it("chat.message acrescenta no fim e não depende de rev", () => {
    const r = applyEvent(base, { type: "chat.message", data: msg("01A") });
    expect(r.view.chat.map((m) => m.id)).toEqual(["01A"]);
    expect(r.view.rev).toBe(base.rev);
  });

  it("não repete mensagem que chega duas vezes", () => {
    const once = applyEvent(base, { type: "chat.message", data: msg("01A") }).view;
    expect(applyEvent(once, { type: "chat.message", data: msg("01A") }).view.chat).toHaveLength(1);
  });

  it("o snapshot junta com as mensagens que já estavam na tela, em ordem", () => {
    const view = { ...base, chat: [msg("01A"), msg("01B")] };
    const r = applyEvent(view, { type: "state.snapshot", data: snapshot({ chat: [msg("01B"), msg("01C")] }) });
    expect(r.view.chat.map((m) => m.id)).toEqual(["01A", "01B", "01C"]);
  });

  it(`guarda só as últimas ${CHAT_CLIENT_MAX}`, () => {
    const many = Array.from({ length: CHAT_CLIENT_MAX + 5 }, (_, i) => msg(String(i).padStart(4, "0")));
    const merged = mergeChat([], many);
    expect(merged).toHaveLength(CHAT_CLIENT_MAX);
    expect(merged[0]!.id).toBe("0005");
  });
});
