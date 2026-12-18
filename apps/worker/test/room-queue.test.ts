import { runDurableObjectAlarm } from "cloudflare:test";
import {
  ENQUEUE_PER_SESSION_PER_MIN,
  MAX_PENDING_PER_SESSION,
  START_DELAY_FROM_IDLE_MS,
  START_DELAY_NEXT_MS,
} from "@radinho/shared";
import { describe, expect, it } from "vitest";
import {
  endCurrentTrack,
  exec,
  freshRoom,
  getAlarm,
  query,
  setAlarm,
  video,
  videoId,
  type RoomStub,
} from "./helpers.ts";

const ANA = "00000000-0000-4000-8000-00000000000a";
const BIA = "00000000-0000-4000-8000-00000000000b";
const CAIO = "00000000-0000-4000-8000-00000000000c";

async function roomWithSessions(): Promise<RoomStub> {
  const stub = freshRoom("queue");
  await stub.createSession(ANA, "Ana");
  await stub.createSession(BIA, "Bia");
  return stub;
}

async function enqueueOk(stub: RoomStub, sid: string, n: number, durationMs = 180_000) {
  const res = await stub.enqueue(sid, video(n, { durationMs }));
  if (!res.ok) throw new Error(`enqueue falhou: ${res.code}`);
  return res.value;
}

describe("enqueue", () => {
  it("com a sala em silêncio, a faixa começa em agora + 2 s e o alarm fica no fim dela", async () => {
    const stub = await roomWithSessions();
    const before = Date.now();
    const item = await enqueueOk(stub, ANA, 1, 200_000);

    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(item.id);
    expect(snap.nowPlaying?.addedBy).toEqual({ sessionId: ANA, nickname: "Ana" });
    expect(snap.queue).toEqual([]);

    const startedAt = snap.nowPlaying!.startedAt;
    expect(startedAt).toBeGreaterThanOrEqual(before + START_DELAY_FROM_IDLE_MS);
    expect(startedAt).toBeLessThanOrEqual(Date.now() + START_DELAY_FROM_IDLE_MS);
    expect(await getAlarm(stub)).toBe(startedAt + 200_000);
  });

  it("com algo tocando, o item vai para a fila", async () => {
    const stub = await roomWithSessions();
    const first = await enqueueOk(stub, ANA, 1);
    const second = await enqueueOk(stub, BIA, 2);
    const third = await enqueueOk(stub, ANA, 3);

    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(first.id);
    expect(snap.queue.map((q) => q.id)).toEqual([second.id, third.id]);
  });

  it("cada mudança incrementa o rev", async () => {
    const stub = await roomWithSessions();
    const r0 = (await stub.getSnapshot()).rev;
    await enqueueOk(stub, ANA, 1); // queue.updated + now_playing.changed + queue.updated
    const r1 = (await stub.getSnapshot()).rev;
    await enqueueOk(stub, ANA, 2); // queue.updated
    const r2 = (await stub.getSnapshot()).rev;
    expect(r1).toBe(r0 + 3);
    expect(r2).toBe(r1 + 1);
  });

  it("grava o apelido do momento da adição", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    const pending = await enqueueOk(stub, ANA, 2);
    await stub.renameSession(ANA, "Ana Nova");
    const snap = await stub.getSnapshot();
    expect(snap.queue.find((q) => q.id === pending.id)?.addedBy.nickname).toBe("Ana");
  });

  it("recusa vídeo que está tocando ou na fila", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    await enqueueOk(stub, ANA, 2);
    expect(await stub.enqueue(BIA, video(1))).toEqual({ ok: false, code: "DUPLICATE_IN_QUEUE" });
    expect(await stub.enqueue(BIA, video(2))).toEqual({ ok: false, code: "DUPLICATE_IN_QUEUE" });
  });

  it("aceita de novo um vídeo logo depois de ele tocar", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub);
    expect((await stub.enqueue(BIA, video(1))).ok).toBe(true);
    expect((await stub.getSnapshot()).nowPlaying?.videoId).toBe(videoId(1));
  });

  it(`limita ${MAX_PENDING_PER_SESSION} pendentes por pessoa, sem contar a que está tocando`, async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1); // tocando
    const many = Array.from({ length: MAX_PENDING_PER_SESSION }, (_, i) => video(100 + i));
    expect(await stub.enqueuePlaylist(ANA, many)).toEqual({
      ok: true,
      value: { added: MAX_PENDING_PER_SESSION, limitReached: false },
    });
    expect(await stub.enqueue(ANA, video(5))).toEqual({ ok: false, code: "QUEUE_LIMIT_REACHED" });
    expect((await stub.enqueue(BIA, video(5))).ok).toBe(true);
  });

  it("recusa sessão desconhecida", async () => {
    const stub = await roomWithSessions();
    const unknown = "00000000-0000-4000-8000-0000000000ff";
    expect(await stub.enqueue(unknown, video(1))).toEqual({ ok: false, code: "UNAUTHORIZED" });
    expect(await stub.precheckEnqueue(unknown, videoId(1))).toEqual({ ok: false, code: "UNAUTHORIZED" });
  });
});

describe("rodízio entre pessoas", () => {
  async function room3() {
    const stub = await roomWithSessions();
    await stub.createSession(CAIO, "Caio");
    return stub;
  }
  const order = async (stub: RoomStub) => (await stub.getSnapshot()).queue.map((q) => q.videoId);

  it("intercala a playlist de uma pessoa com os pedidos das outras", async () => {
    const stub = await room3();
    await stub.enqueuePlaylist(ANA, [video(1), video(2), video(3), video(4)]); // 1 toca
    await enqueueOk(stub, BIA, 10);
    await enqueueOk(stub, CAIO, 20);
    expect(await order(stub)).toEqual([videoId(10), videoId(20), videoId(2), videoId(3), videoId(4)]);
  });

  it("depois de tocar, a pessoa volta para o fim da rodada", async () => {
    const stub = await room3();
    await stub.enqueuePlaylist(ANA, [video(1), video(2), video(3)]); // 1 toca
    await enqueueOk(stub, BIA, 10);
    await enqueueOk(stub, BIA, 11);

    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub);
    expect((await stub.getSnapshot()).nowPlaying?.videoId).toBe(videoId(10));
    expect(await order(stub)).toEqual([videoId(2), videoId(11), videoId(3)]);

    // Quem chega agora e nunca tocou passa na frente.
    await enqueueOk(stub, CAIO, 20);
    expect(await order(stub)).toEqual([videoId(20), videoId(2), videoId(11), videoId(3)]);
  });

  it("a troca de faixa segue a mesma ordem da fila mostrada", async () => {
    const stub = await room3();
    await stub.enqueuePlaylist(ANA, [video(1), video(2), video(3)]);
    await enqueueOk(stub, BIA, 10);
    const expected = await order(stub);
    const played: string[] = [];
    for (let i = 0; i < expected.length; i++) {
      await endCurrentTrack(stub);
      await runDurableObjectAlarm(stub);
      played.push((await stub.getSnapshot()).nowPlaying!.videoId);
    }
    expect(played).toEqual(expected);
  });

  it("depois de pular, a próxima da pessoa toca e conta como a vez dela", async () => {
    const stub = await room3();
    await stub.enqueuePlaylist(ANA, [video(1), video(2)]); // 1 toca
    await stub.voteSkip(ANA, (await stub.getSnapshot()).nowPlaying!.id); // dona pula
    // A 2 da Ana começou agora; a Bia nunca tocou, então vem antes da 3.
    await enqueueOk(stub, BIA, 10);
    await stub.enqueue(ANA, video(3));
    expect(await order(stub)).toEqual([videoId(10), videoId(3)]);
  });
});

describe("enqueuePlaylist", () => {
  it("pula repetidas e as que já estão na fila, na ordem da playlist", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, BIA, 1); // tocando
    await enqueueOk(stub, BIA, 2); // na fila
    const res = await stub.enqueuePlaylist(ANA, [video(1), video(3), video(2), video(3), video(4)]);
    expect(res).toEqual({ ok: true, value: { added: 2, limitReached: false } });
    const anas = (await stub.getSnapshot()).queue.filter((q) => q.addedBy.sessionId === ANA);
    expect(anas.map((q) => q.videoId)).toEqual([videoId(3), videoId(4)]);
  });

  it("para no limite de pendentes e avisa", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1); // tocando
    const first = Array.from({ length: MAX_PENDING_PER_SESSION - 2 }, (_, i) => video(100 + i));
    await stub.enqueuePlaylist(ANA, first);
    const res = await stub.enqueuePlaylist(ANA, [video(200), video(201), video(202)]);
    expect(res).toEqual({ ok: true, value: { added: 2, limitReached: true } });
  });

  it("começa a tocar se a rádio estava em silêncio e manda um só queue.updated", async () => {
    const stub = await roomWithSessions();
    const r0 = (await stub.getSnapshot()).rev;
    await stub.enqueuePlaylist(ANA, [video(1), video(2), video(3)]);
    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.videoId).toBe(videoId(1));
    expect(snap.queue.map((q) => q.videoId)).toEqual([videoId(2), videoId(3)]);
    expect(snap.rev).toBe(r0 + 3); // queue.updated + now_playing.changed + queue.updated
  });

  it("sem nada aceito, não mexe na fila", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, BIA, 1);
    const r0 = (await stub.getSnapshot()).rev;
    expect(await stub.enqueuePlaylist(ANA, [video(1)])).toEqual({ ok: true, value: { added: 0, limitReached: false } });
    expect((await stub.getSnapshot()).rev).toBe(r0);
  });

  it("precheckPlaylist recusa sessão desconhecida e quem já está no limite", async () => {
    const stub = await roomWithSessions();
    expect(await stub.precheckPlaylist("00000000-0000-4000-8000-0000000000ff")).toEqual({
      ok: false,
      code: "UNAUTHORIZED",
    });
    await enqueueOk(stub, ANA, 1);
    await stub.enqueuePlaylist(
      ANA,
      Array.from({ length: MAX_PENDING_PER_SESSION }, (_, i) => video(100 + i)),
    );
    expect(await stub.precheckPlaylist(ANA)).toEqual({ ok: false, code: "QUEUE_LIMIT_REACHED" });
    expect(await stub.precheckPlaylist(BIA)).toEqual({ ok: true, value: undefined });
  });
});

describe("clearMine", () => {
  it("remove só os pendentes da pessoa, sem mexer no que está tocando", async () => {
    const stub = await roomWithSessions();
    const playing = await enqueueOk(stub, ANA, 1);
    await stub.enqueuePlaylist(ANA, [video(2), video(3)]);
    await enqueueOk(stub, BIA, 10);

    expect(await stub.clearMine(ANA)).toEqual({ ok: true, value: { removed: 2 } });
    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(playing.id);
    expect(snap.queue.map((q) => q.videoId)).toEqual([videoId(10)]);

    const rows = await query<{ status: string }>(stub, "SELECT status FROM queue_items WHERE video_id IN (?, ?)", videoId(2), videoId(3));
    expect(rows.map((r) => r.status)).toEqual(["removed", "removed"]);
    // Removidas podem voltar para a fila.
    expect((await stub.enqueue(ANA, video(2))).ok).toBe(true);
  });

  it("sem pendentes, responde 0 e não muda o rev", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    const r0 = (await stub.getSnapshot()).rev;
    expect(await stub.clearMine(ANA)).toEqual({ ok: true, value: { removed: 0 } });
    expect((await stub.getSnapshot()).rev).toBe(r0);
  });
});

describe("precheckEnqueue", () => {
  it("aplica as regras da sala antes da chamada ao YouTube", async () => {
    const stub = await roomWithSessions();
    expect(await stub.precheckEnqueue(ANA, videoId(1))).toEqual({ ok: true, value: undefined });
    await enqueueOk(stub, ANA, 1);
    expect(await stub.precheckEnqueue(BIA, videoId(1))).toEqual({ ok: false, code: "DUPLICATE_IN_QUEUE" });
  });

  it(`limita ${ENQUEUE_PER_SESSION_PER_MIN} tentativas por minuto por pessoa`, async () => {
    const stub = await roomWithSessions();
    for (let i = 0; i < ENQUEUE_PER_SESSION_PER_MIN; i++) {
      expect((await stub.precheckEnqueue(ANA, videoId(100 + i))).ok).toBe(true);
    }
    expect(await stub.precheckEnqueue(ANA, videoId(200))).toEqual({ ok: false, code: "RATE_LIMITED" });
    expect((await stub.precheckEnqueue(BIA, videoId(200))).ok).toBe(true);
  });

  it("libera de novo quando a janela de 1 minuto passa", async () => {
    const stub = await roomWithSessions();
    for (let i = 0; i <= ENQUEUE_PER_SESSION_PER_MIN; i++) await stub.precheckEnqueue(ANA, videoId(100 + i));
    await exec(stub, "UPDATE counters SET window_start = window_start - 60000 WHERE key = ?", `enqueue:${ANA}`);
    expect((await stub.precheckEnqueue(ANA, videoId(300))).ok).toBe(true);
  });
});

describe("removeItem", () => {
  it("remove um item pendente próprio", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    const pending = await enqueueOk(stub, ANA, 2);
    expect(await stub.removeItem(ANA, pending.id)).toEqual({ ok: true, value: undefined });
    expect((await stub.getSnapshot()).queue).toEqual([]);
    expect((await stub.enqueue(ANA, video(2))).ok).toBe(true);
  });

  it("recusa item de outra pessoa, inexistente ou que já está tocando", async () => {
    const stub = await roomWithSessions();
    const playing = await enqueueOk(stub, ANA, 1);
    const pending = await enqueueOk(stub, ANA, 2);
    expect(await stub.removeItem(BIA, pending.id)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await stub.removeItem(ANA, "nao-existe")).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await stub.removeItem(ANA, playing.id)).toEqual({ ok: false, code: "NOT_PENDING" });
  });
});

describe("alarm e troca de faixa", () => {
  it("no fim da faixa, toca a próxima em agora + 1 s", async () => {
    const stub = await roomWithSessions();
    const first = await enqueueOk(stub, ANA, 1);
    const second = await enqueueOk(stub, BIA, 2, 120_000);

    await endCurrentTrack(stub);
    const before = Date.now();
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(second.id);
    expect(snap.nowPlaying!.startedAt).toBeGreaterThanOrEqual(before + START_DELAY_NEXT_MS);
    expect(snap.queue).toEqual([]);
    expect(await getAlarm(stub)).toBe(snap.nowPlaying!.startedAt + 120_000);

    const [row] = await query<{ status: string; ended_at: number | null }>(
      stub,
      "SELECT status, ended_at FROM queue_items WHERE id = ?",
      first.id,
    );
    expect(row?.status).toBe("played");
    expect(row?.ended_at).not.toBeNull();
  });

  it("com a fila vazia, a rádio fica em silêncio e o alarm é apagado", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub);

    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying).toBeNull();
    expect(snap.skip).toBeNull();
    expect(await getAlarm(stub)).toBeNull();
  });

  it("depois do silêncio, a próxima música começa na hora", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub);

    const item = await enqueueOk(stub, BIA, 2);
    expect((await stub.getSnapshot()).nowPlaying?.id).toBe(item.id);
  });

  it("alarm adiantado só reagenda, sem trocar a faixa", async () => {
    const stub = await roomWithSessions();
    const item = await enqueueOk(stub, ANA, 1);
    const snap = await stub.getSnapshot();
    const endsAt = snap.nowPlaying!.startedAt + snap.nowPlaying!.durationMs;

    // Simula um alarm antigo que sobrou, agendado para agora.
    await setAlarm(stub, Date.now());
    await runDurableObjectAlarm(stub);

    expect((await stub.getSnapshot()).nowPlaying?.id).toBe(item.id);
    expect(await getAlarm(stub)).toBe(endsAt);
  });

  it("alarm repetido depois da troca não pula a faixa nova", async () => {
    const stub = await roomWithSessions();
    await enqueueOk(stub, ANA, 1);
    const second = await enqueueOk(stub, BIA, 2);
    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub);

    await setAlarm(stub, Date.now());
    await runDurableObjectAlarm(stub);
    expect((await stub.getSnapshot()).nowPlaying?.id).toBe(second.id);
  });

  it("alarm sem faixa tocando não faz nada", async () => {
    const stub = await roomWithSessions();
    await setAlarm(stub, Date.now());
    await runDurableObjectAlarm(stub);
    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying).toBeNull();
  });

  it("apaga o histórico com mais de 7 dias", async () => {
    const stub = await roomWithSessions();
    const old = await enqueueOk(stub, ANA, 1);
    await endCurrentTrack(stub);
    await enqueueOk(stub, BIA, 2);
    await runDurableObjectAlarm(stub); // old vira "played"
    await exec(stub, "UPDATE queue_items SET ended_at = ? WHERE id = ?", Date.now() - 8 * 24 * 3_600_000, old.id);

    await endCurrentTrack(stub);
    await runDurableObjectAlarm(stub); // a limpeza roda no startNext
    expect(await query(stub, "SELECT id FROM queue_items WHERE id = ?", old.id)).toEqual([]);
  });
});
