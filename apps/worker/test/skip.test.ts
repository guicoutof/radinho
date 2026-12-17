import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import {
  CreateSessionResponseSchema,
  ErrorResponseSchema,
  ServerMessageSchema,
  SkipVoteResponseSchema,
  type ServerMessage,
} from "@radinho/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SESSION_HEADER } from "../src/room/room.ts";
import { MAIN_ROOM } from "../src/room/stub.ts";
import { freshRoom, query, resetRoom, video, type RoomStub } from "./helpers.ts";

// ---------- ouvintes conectados direto no Room ----------

type Listener = { sid: string; ws: WebSocket; messages: ServerMessage[]; leave(): Promise<void> };
const open: Listener[] = [];

async function listen(stub: RoomStub, sid: string): Promise<Listener> {
  const res = await stub.fetch(
    new Request("http://room/", { headers: { Upgrade: "websocket", [SESSION_HEADER]: sid } }),
  );
  const ws = res.webSocket!;
  const messages: ServerMessage[] = [];
  const closed = new Promise<void>((r) => ws.addEventListener("close", () => r()));
  ws.addEventListener("message", (e) => messages.push(ServerMessageSchema.parse(JSON.parse(e.data as string))));
  ws.accept();
  await waitFor(() => messages.some((m) => m.type === "state.snapshot"));
  const l: Listener = {
    sid,
    ws,
    messages,
    async leave() {
      ws.close(1000, "saiu");
      await closed;
      // Dá tempo do Room processar o webSocketClose.
      await new Promise((r) => setTimeout(r, 50));
    },
  };
  open.push(l);
  return l;
}

async function waitFor(cond: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Sala com `n` sessões criadas; a sessão 1 adiciona a faixa 1 (tocando) e a 2 (fila). */
async function roomPlaying(n: number) {
  const stub = freshRoom("skip");
  for (let i = 1; i <= n; i++) await stub.createSession(sid(i), `Pessoa ${i}`);
  const playing = await stub.enqueue(sid(1), video(1));
  const next = await stub.enqueue(sid(1), video(2));
  if (!playing.ok || !next.ok) throw new Error("enqueue falhou");
  return { stub, playingId: playing.value.id, nextId: next.value.id };
}

afterEach(() => {
  for (const l of open.splice(0)) {
    try {
      l.ws.close(1000, "fim");
    } catch {
      // já fechado
    }
  }
});

// ---------- Room.voteSkip ----------

describe("voteSkip", () => {
  it("recusa voto para uma faixa que não é a atual", async () => {
    const { stub, nextId } = await roomPlaying(2);
    await listen(stub, sid(2));
    expect(await stub.voteSkip(sid(2), nextId)).toEqual({ ok: false, code: "NOT_CURRENT_TRACK" });
  });

  it("quem adicionou a faixa pula sozinho, mesmo sem estar ouvindo", async () => {
    const { stub, playingId, nextId } = await roomPlaying(3);
    await listen(stub, sid(2));
    await listen(stub, sid(3));

    const res = await stub.voteSkip(sid(1), playingId);
    expect(res.ok && res.value.skipped).toBe(true);
    expect((await stub.getSnapshot()).nowPlaying?.id).toBe(nextId);
    const [row] = await query<{ status: string }>(stub, "SELECT status FROM queue_items WHERE id = ?", playingId);
    expect(row?.status).toBe("skipped");
  });

  it("quem não está ouvindo não vota", async () => {
    const { stub, playingId } = await roomPlaying(2);
    expect(await stub.voteSkip(sid(2), playingId)).toEqual({ ok: false, code: "NOT_LISTENING" });
  });

  it("pula com votos de 50% dos ouvintes (3 ouvintes → 2 votos)", async () => {
    const { stub, playingId, nextId } = await roomPlaying(4);
    const a = await listen(stub, sid(2));
    await listen(stub, sid(3));
    await listen(stub, sid(4));

    const first = await stub.voteSkip(sid(2), playingId);
    expect(first).toEqual({ ok: true, value: { skipped: false, votes: 1, required: 2 } });
    await waitFor(() => a.messages.some((m) => m.type === "skip.votes_updated" && m.data.votes === 1));

    const second = await stub.voteSkip(sid(3), playingId);
    expect(second).toEqual({ ok: true, value: { skipped: true, votes: 2, required: 2 } });

    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(nextId);
    expect(snap.skip).toEqual({ votes: 0, required: 2 });
    await waitFor(() =>
      a.messages.some((m) => m.type === "now_playing.changed" && m.data.reason === "skipped" && m.data.nowPlaying?.id === nextId),
    );
  });

  it("um voto por pessoa por faixa", async () => {
    const { stub, playingId } = await roomPlaying(4);
    await listen(stub, sid(2));
    await listen(stub, sid(3));
    await listen(stub, sid(4));
    await stub.voteSkip(sid(2), playingId);
    expect(await stub.voteSkip(sid(2), playingId)).toEqual({ ok: false, code: "ALREADY_VOTED" });
  });

  it("os votos zeram na troca de faixa", async () => {
    const { stub, playingId, nextId } = await roomPlaying(4);
    await listen(stub, sid(2));
    await listen(stub, sid(3));
    await listen(stub, sid(4));
    await stub.voteSkip(sid(2), playingId);
    await stub.voteSkip(sid(3), playingId); // pula

    // A mesma pessoa pode votar de novo na faixa nova.
    expect(await stub.voteSkip(sid(2), nextId)).toEqual({ ok: true, value: { skipped: false, votes: 1, required: 2 } });
    expect(await query(stub, "SELECT * FROM skip_votes WHERE queue_item_id = ?", playingId)).toEqual([]);
  });

  it("pular a última faixa deixa a rádio em silêncio", async () => {
    const stub = freshRoom("skip");
    await stub.createSession(sid(1), "Ana");
    await stub.createSession(sid(2), "Bia");
    const only = await stub.enqueue(sid(1), video(1));
    if (!only.ok) throw new Error();
    await listen(stub, sid(2));
    // 1 ouvinte → 1 voto basta.
    expect(await stub.voteSkip(sid(2), only.value.id)).toEqual({ ok: true, value: { skipped: true, votes: 1, required: 1 } });
    expect((await stub.getSnapshot()).nowPlaying).toBeNull();
  });
});

describe("reavaliação quando ouvintes entram e saem", () => {
  it("se alguém sai e o necessário cai, a faixa é pulada", async () => {
    // 3 ouvintes → 2 votos. Com 1 voto, sai um ouvinte que não votou: 2 ouvintes → 1 voto.
    const { stub, playingId, nextId } = await roomPlaying(4);
    await listen(stub, sid(2));
    const c = await listen(stub, sid(3));
    await listen(stub, sid(4));
    await stub.voteSkip(sid(2), playingId);

    await c.leave();
    const snap = await stub.getSnapshot();
    expect(snap.nowPlaying?.id).toBe(nextId);
  });

  it("o voto de quem saiu deixa de contar", async () => {
    // 4 ouvintes → 2 votos. Quem votou sai: 3 ouvintes → 2 votos, 0 contando.
    const { stub, playingId } = await roomPlaying(5);
    const voter = await listen(stub, sid(2));
    await listen(stub, sid(3));
    await listen(stub, sid(4));
    await listen(stub, sid(5));
    await stub.voteSkip(sid(2), playingId);
    await voter.leave();

    expect((await stub.getSnapshot()).skip).toEqual({ votes: 0, required: 2 });
    expect(await stub.voteSkip(sid(3), playingId)).toEqual({ ok: true, value: { skipped: false, votes: 1, required: 2 } });
  });

  it("quando alguém entra, avisa o novo número de votos necessários", async () => {
    const { stub } = await roomPlaying(4);
    const a = await listen(stub, sid(2));
    await listen(stub, sid(3));
    await listen(stub, sid(4));
    // 1 → 2 → 3 ouvintes: required 1, 1, 2.
    await waitFor(() => a.messages.some((m) => m.type === "skip.votes_updated" && m.data.required === 2));
  });

  it("fechar uma de duas abas da mesma pessoa não muda o necessário nem o voto", async () => {
    // 3 ouvintes (2, 3, 4) → 2 votos. A pessoa 3 vota e fecha uma das duas abas.
    const { stub, playingId } = await roomPlaying(4);
    await listen(stub, sid(2));
    const tab1 = await listen(stub, sid(3));
    await listen(stub, sid(3));
    await listen(stub, sid(4));
    expect((await stub.getSnapshot()).listeners).toBe(3);

    await stub.voteSkip(sid(3), playingId);
    await tab1.leave();
    expect((await stub.getSnapshot()).skip).toEqual({ votes: 1, required: 2 });
    expect((await stub.getSnapshot()).nowPlaying?.id).toBe(playingId);
  });
});

// ---------- rota POST /api/skip-votes ----------

describe("POST /api/skip-votes", () => {
  const BASE = "http://radinho.test";
  const main = () => env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));

  beforeEach(async () => {
    await resetRoom(main());
  });

  async function session() {
    const res = await exports.default.fetch(new Request(`${BASE}/api/sessions`, { method: "POST" }));
    return CreateSessionResponseSchema.parse(await res.json());
  }

  function vote(token: string | null, body: unknown) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    return exports.default.fetch(
      new Request(`${BASE}/api/skip-votes`, { method: "POST", headers, body: JSON.stringify(body) }),
    );
  }

  async function code(res: Response) {
    return ErrorResponseSchema.parse(await res.json()).error.code;
  }

  it("valida token, corpo e faixa atual", async () => {
    const owner = await session();
    const voter = await session();
    const item = await main().enqueue(owner.sessionId, video(1));
    if (!item.ok) throw new Error();

    expect((await vote(null, { queueItemId: item.value.id })).status).toBe(401);
    expect(await code(await vote(voter.token, {}))).toBe("BAD_REQUEST");
    const wrong = await vote(voter.token, { queueItemId: "outra" });
    expect(wrong.status).toBe(409);
    expect(await code(wrong)).toBe("NOT_CURRENT_TRACK");
    const notListening = await vote(voter.token, { queueItemId: item.value.id });
    expect(notListening.status).toBe(403);
    expect(await code(notListening)).toBe("NOT_LISTENING");
  });

  it("o dono pula pela rota", async () => {
    const owner = await session();
    const item = await main().enqueue(owner.sessionId, video(1));
    if (!item.ok) throw new Error();
    const res = await vote(owner.token, { queueItemId: item.value.id });
    expect(res.status).toBe(200);
    expect(SkipVoteResponseSchema.parse(await res.json()).skipped).toBe(true);
    expect((await main().getSnapshot()).nowPlaying).toBeNull();
  });
});
