import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { CreateSessionResponseSchema, LISTENER_NAMES_MAX, ServerMessageSchema, type ServerMessage } from "@radinho/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signToken } from "../src/auth/token.ts";
import type { Room } from "../src/room/room.ts";
import { MAIN_ROOM } from "../src/room/stub.ts";
import { resetRoom, video } from "./helpers.ts";

const BASE = "http://radinho.test";
const mainRoom = () => env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));

type Client = {
  ws: WebSocket;
  messages: ServerMessage[];
  closed: Promise<{ code: number; reason: string }>;
  /** Espera a próxima mensagem do tipo pedido (inclusive as já recebidas e não consumidas). */
  next<T extends ServerMessage["type"]>(type: T, timeoutMs?: number): Promise<Extract<ServerMessage, { type: T }>>;
  send(data: unknown): void;
};

const openClients: Client[] = [];

async function connect(token: string, extraHeaders: Record<string, string> = {}): Promise<Client> {
  const res = await exports.default.fetch(
    new Request(`${BASE}/api/ws?token=${encodeURIComponent(token)}`, {
      headers: { Upgrade: "websocket", ...extraHeaders },
    }),
  );
  expect(res.status).toBe(101);
  const ws = res.webSocket!;
  const messages: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  let consumed = 0;

  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.addEventListener("close", (e) => resolve({ code: e.code, reason: e.reason }));
  });
  ws.addEventListener("message", (e) => {
    messages.push(ServerMessageSchema.parse(JSON.parse(e.data as string)));
    for (const w of waiters.splice(0)) w();
  });
  ws.accept();

  const client: Client = {
    ws,
    messages,
    closed,
    async next(type, timeoutMs = 2000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const idx = messages.findIndex((m, i) => i >= consumed && m.type === type);
        if (idx >= 0) {
          consumed = idx + 1;
          return messages[idx] as never;
        }
        if (Date.now() > deadline) throw new Error(`timeout esperando ${type}; recebidas: ${messages.map((m) => m.type)}`);
        await new Promise<void>((r) => {
          waiters.push(r);
          setTimeout(r, 50);
        });
      }
    },
    send(data) {
      ws.send(typeof data === "string" ? data : JSON.stringify(data));
    },
  };
  openClients.push(client);
  return client;
}

async function newSession() {
  const res = await exports.default.fetch(new Request(`${BASE}/api/sessions`, { method: "POST" }));
  return CreateSessionResponseSchema.parse(await res.json());
}

beforeEach(async () => {
  await resetRoom(mainRoom());
});

afterEach(async () => {
  for (const c of openClients.splice(0)) {
    try {
      c.ws.close(1000, "fim do teste");
    } catch {
      // já fechado
    }
  }
});

describe("GET /api/ws", () => {
  it("sem Upgrade responde 426", async () => {
    const res = await exports.default.fetch(new Request(`${BASE}/api/ws?token=x`));
    expect(res.status).toBe(426);
  });

  it("com token inválido, aceita e fecha com 4001", async () => {
    const client = await connect("token-invalido");
    expect((await client.closed).code).toBe(4001);
  });

  it("com token válido de uma sessão que não existe na sala, fecha com 4001", async () => {
    const token = await signToken(crypto.randomUUID(), env.SESSION_HMAC_KEY);
    const client = await connect(token);
    expect((await client.closed).code).toBe(4001);
  });

  it("ignora X-Session-Id enviado pelo cliente", async () => {
    const victim = await newSession();
    const attacker = await newSession();
    const client = await connect(attacker.token, { "X-Session-Id": victim.sessionId });
    await client.next("state.snapshot");
    // Se o header passasse, a conexão seria da vítima. Confere pela tag no Room.
    const tags = await runInDurableObject(mainRoom(), (_r: Room, state) =>
      state.getWebSockets().flatMap((ws) => state.getTags(ws)),
    );
    expect(tags).toContain(attacker.sessionId);
    expect(tags).not.toContain(victim.sessionId);
  });
});

describe("conexão", () => {
  it("recebe o snapshot ao conectar, já contando a própria conexão", async () => {
    const s = await newSession();
    const client = await connect(s.token);
    const snap = await client.next("state.snapshot");
    expect(snap.data.listeners).toBe(1);
  });

  it("avisa os outros quando alguém entra e quando sai", async () => {
    const a = await connect((await newSession()).token);
    await a.next("state.snapshot");
    expect((await a.next("presence.count")).data.listeners).toBe(1);

    const b = await connect((await newSession()).token);
    await b.next("state.snapshot");
    expect((await a.next("presence.count")).data.listeners).toBe(2);

    b.ws.close(1000, "tchau");
    expect((await a.next("presence.count")).data.listeners).toBe(1);
  });

  it("manda os apelidos dos ouvintes na ordem em que entraram", async () => {
    const sa = await newSession();
    const sb = await newSession();
    const a = await connect(sa.token);
    expect((await a.next("state.snapshot")).data.listenerNames).toEqual([
      { sessionId: sa.sessionId, nickname: sa.nickname },
    ]);
    await a.next("presence.count");

    const b = await connect(sb.token);
    const snapB = await b.next("state.snapshot");
    const expected = [
      { sessionId: sa.sessionId, nickname: sa.nickname },
      { sessionId: sb.sessionId, nickname: sb.nickname },
    ];
    expect(snapB.data.listenerNames).toEqual(expected);
    expect((await a.next("presence.count")).data.listenerNames).toEqual(expected);

    b.ws.close(1000, "tchau");
    expect((await a.next("presence.count")).data.listenerNames).toEqual([expected[0]]);
  });

  it(`manda no máximo ${LISTENER_NAMES_MAX} apelidos, com o total certo`, async () => {
    const total = LISTENER_NAMES_MAX + 2;
    for (let i = 0; i < total; i++) await (await connect((await newSession()).token)).next("state.snapshot");
    const snap = await mainRoom().getSnapshot();
    expect(snap.listeners).toBe(total);
    expect(snap.listenerNames).toHaveLength(LISTENER_NAMES_MAX);
  });

  it("duas abas da mesma pessoa contam como um ouvinte", async () => {
    const s = await newSession();
    const tab1 = await connect(s.token);
    await tab1.next("state.snapshot");
    await tab1.next("presence.count");

    const tab2 = await connect(s.token);
    expect((await tab2.next("state.snapshot")).data.listeners).toBe(1);

    // Fechar uma das abas não muda o número de ouvintes.
    tab2.ws.close(1000, "fechou a aba");
    await tab2.closed;
    await new Promise((r) => setTimeout(r, 100));
    expect(tab1.messages.filter((m) => m.type === "presence.count")).toHaveLength(1);
    expect((await mainRoom().getSnapshot()).listeners).toBe(1);
  });

  it("responde time.ping com time.pong", async () => {
    const client = await connect((await newSession()).token);
    await client.next("state.snapshot");
    const before = Date.now();
    client.send({ type: "time.ping", data: { t0: 12345.5 } });
    const pong = await client.next("time.pong");
    expect(pong.data.t0).toBe(12345.5);
    expect(pong.data.serverTime).toBeGreaterThanOrEqual(before - 1000);
  });

  it("ignora mensagens inválidas sem fechar a conexão", async () => {
    const client = await connect((await newSession()).token);
    await client.next("state.snapshot");
    client.send("não é json");
    client.send({ type: "queue.updated", data: {} });
    client.send({ type: "time.ping", data: { t0: "texto" } });
    client.send({ type: "time.ping", data: { t0: 1 } });
    expect((await client.next("time.pong")).data.t0).toBe(1);
  });

  it("fecha com 1008 depois de 20 mensagens em 10 s", async () => {
    const client = await connect((await newSession()).token);
    await client.next("state.snapshot");
    for (let i = 0; i < 21; i++) client.send({ type: "time.ping", data: { t0: i } });
    expect((await client.closed).code).toBe(1008);
  });
});

describe("eventos", () => {
  it("publica queue.updated e now_playing.changed com rev crescente", async () => {
    const s = await newSession();
    const client = await connect(s.token);
    const snap = await client.next("state.snapshot");

    const result = await mainRoom().enqueue(s.sessionId, video(1));
    expect(result.ok).toBe(true);

    const queued = await client.next("queue.updated");
    const playing = await client.next("now_playing.changed");
    const queueAfter = await client.next("queue.updated");

    expect(queued.data.rev).toBe(snap.data.rev + 1);
    expect(playing.data.rev).toBe(snap.data.rev + 2);
    expect(queueAfter.data.rev).toBe(snap.data.rev + 3);
    expect(playing.data.reason).toBe("started");
    expect(playing.data.nowPlaying?.videoId).toBe(video(1).id);
    expect(queueAfter.data.queue).toEqual([]);
  });

  it("publica user.nickname_changed", async () => {
    const s = await newSession();
    const client = await connect(s.token);
    await client.next("state.snapshot");

    await exports.default.fetch(
      new Request(`${BASE}/api/sessions/me`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nickname: "Nova Ana" }),
      }),
    );
    const changed = await client.next("user.nickname_changed");
    expect(changed.data).toEqual({ sessionId: s.sessionId, nickname: "Nova Ana" });
  });
});
