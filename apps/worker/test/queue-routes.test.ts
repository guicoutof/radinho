import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { CreateSessionResponseSchema, ErrorResponseSchema, QueueItemSchema } from "@radinho/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAIN_ROOM } from "../src/room/stub.ts";
import { resetRoom, videoId } from "./helpers.ts";

const BASE = "http://radinho.test";
const mainRoom = () => env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));

// ---------- YouTube falso ----------

type FakeVideo = {
  id: string;
  duration?: string;
  embeddable?: boolean;
  live?: string;
  regionRestriction?: { allowed?: string[]; blocked?: string[] };
};

function ytItem(v: FakeVideo) {
  return {
    id: v.id,
    snippet: {
      title: `Título ${v.id}`,
      channelTitle: "Canal",
      liveBroadcastContent: v.live ?? "none",
      thumbnails: { medium: { url: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` } },
    },
    contentDetails: { duration: v.duration ?? "PT3M30S", regionRestriction: v.regionRestriction },
    status: { embeddable: v.embeddable ?? true },
  };
}

let youtubeCalls: URL[] = [];

function fakeYouTube(handler: (ids: string[]) => Response) {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "www.googleapis.com") return realFetch(input, init);
    youtubeCalls.push(url);
    return handler((url.searchParams.get("id") ?? "").split(","));
  });
}

function youtubeReturns(...videos: FakeVideo[]) {
  fakeYouTube((ids) => Response.json({ items: videos.filter((v) => ids.includes(v.id)).map(ytItem) }));
}

// ---------- helpers ----------

function call(path: string, init?: RequestInit) {
  return exports.default.fetch(new Request(`${BASE}${path}`, init));
}

async function newToken() {
  const res = await call("/api/sessions", { method: "POST" });
  return CreateSessionResponseSchema.parse(await res.json()).token;
}

function enqueue(token: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return call("/api/queue", { method: "POST", headers, body: JSON.stringify(body) });
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(ErrorResponseSchema.parse(await res.json()).error.code).toBe(code);
}

beforeEach(async () => {
  youtubeCalls = [];
  await resetRoom(mainRoom());
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------- testes ----------

describe("POST /api/queue", () => {
  it("adiciona por link e a faixa começa a tocar", async () => {
    const id = videoId(1);
    youtubeReturns({ id, duration: "PT4M13S" });
    const token = await newToken();

    const res = await enqueue(token, { url: `https://youtu.be/${id}?si=abc` });
    expect(res.status).toBe(201);
    const item = QueueItemSchema.parse(await res.json());
    expect(item).toMatchObject({ videoId: id, durationMs: 253_000, title: `Título ${id}` });

    const snap = await mainRoom().getSnapshot();
    expect(snap.nowPlaying?.id).toBe(item.id);

    // A chamada ao YouTube pede as partes certas e leva a chave.
    expect(youtubeCalls).toHaveLength(1);
    expect(youtubeCalls[0]!.pathname).toBe("/youtube/v3/videos");
    expect(youtubeCalls[0]!.searchParams.get("part")).toBe("snippet,contentDetails,status");
    expect(youtubeCalls[0]!.searchParams.get("key")).toBe(env.YT_API_KEY);
  });

  it("aceita { videoId }", async () => {
    const id = videoId(2);
    youtubeReturns({ id });
    const res = await enqueue(await newToken(), { videoId: id });
    expect(res.status).toBe(201);
  });

  it("responde 401 sem token, sem chamar o YouTube", async () => {
    youtubeReturns();
    await expectError(await enqueue(null, { url: videoId(1) }), 401, "UNAUTHORIZED");
    expect(youtubeCalls).toHaveLength(0);
  });

  it.each([
    [{ url: "https://vimeo.com/123" }, 400, "INVALID_URL"],
    [{ url: "lofi hip hop" }, 400, "INVALID_URL"],
    [{ videoId: "curto" }, 400, "INVALID_URL"],
    [{ url: 42 }, 400, "BAD_REQUEST"],
    [{}, 400, "BAD_REQUEST"],
  ])("recusa corpo inválido %j sem chamar o YouTube", async (body, status, code) => {
    youtubeReturns();
    await expectError(await enqueue(await newToken(), body), status, code);
    expect(youtubeCalls).toHaveLength(0);
  });

  it.each([
    [{ id: videoId(3), embeddable: false }, "NOT_EMBEDDABLE"],
    [{ id: videoId(3), live: "live", duration: "P0D" }, "LIVE_NOT_ALLOWED"],
    [{ id: videoId(3), live: "upcoming" }, "LIVE_NOT_ALLOWED"],
    [{ id: videoId(3), regionRestriction: { blocked: ["BR", "US"] } }, "REGION_BLOCKED"],
    [{ id: videoId(3), regionRestriction: { allowed: ["US"] } }, "REGION_BLOCKED"],
    [{ id: videoId(3), duration: "PT10M1S" }, "TOO_LONG"],
  ])("recusa vídeo inválido: %j → %s", async (fake, code) => {
    youtubeReturns(fake);
    await expectError(await enqueue(await newToken(), { videoId: fake.id }), 422, code);
  });

  it("aceita vídeo liberado no Brasil por allowed", async () => {
    const id = videoId(4);
    youtubeReturns({ id, regionRestriction: { allowed: ["BR", "PT"] } });
    expect((await enqueue(await newToken(), { videoId: id })).status).toBe(201);
  });

  it("responde 404 quando o vídeo não existe", async () => {
    youtubeReturns();
    await expectError(await enqueue(await newToken(), { videoId: videoId(5) }), 404, "VIDEO_NOT_FOUND");
  });

  it("responde 502 quando o YouTube falha", async () => {
    fakeYouTube(() => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }));
    await expectError(await enqueue(await newToken(), { videoId: videoId(6) }), 502, "YOUTUBE_UNAVAILABLE");
  });

  it("recusa duplicado sem gastar cota do YouTube", async () => {
    const id = videoId(7);
    youtubeReturns({ id });
    expect((await enqueue(await newToken(), { videoId: id })).status).toBe(201);
    expect(youtubeCalls).toHaveLength(1);

    await expectError(await enqueue(await newToken(), { videoId: id }), 422, "DUPLICATE_IN_QUEUE");
    expect(youtubeCalls).toHaveLength(1);
  });

  it("responde 429 depois de 5 tentativas no mesmo minuto", async () => {
    youtubeReturns();
    const token = await newToken();
    for (let i = 0; i < 5; i++) await enqueue(token, { videoId: videoId(10 + i) });
    await expectError(await enqueue(token, { videoId: videoId(20) }), 429, "RATE_LIMITED");
    expect(youtubeCalls).toHaveLength(5);
  });
});

describe("DELETE /api/queue/:id", () => {
  async function setup() {
    youtubeReturns({ id: videoId(1) }, { id: videoId(2) });
    const owner = await newToken();
    const auth = { Authorization: `Bearer ${owner}` };
    const playing = QueueItemSchema.parse(await (await enqueue(owner, { videoId: videoId(1) })).json());
    const pending = QueueItemSchema.parse(await (await enqueue(owner, { videoId: videoId(2) })).json());
    return { owner, auth, playing, pending };
  }

  it("remove o próprio item pendente", async () => {
    const { auth, pending } = await setup();
    const res = await call(`/api/queue/${pending.id}`, { method: "DELETE", headers: auth });
    expect(res.status).toBe(204);
    expect((await mainRoom().getSnapshot()).queue).toEqual([]);
  });

  it("responde 403, 404 e 409 nos casos de erro", async () => {
    const { auth, playing, pending } = await setup();
    const other = { Authorization: `Bearer ${await newToken()}` };

    await expectError(await call(`/api/queue/${pending.id}`, { method: "DELETE", headers: other }), 403, "FORBIDDEN");
    await expectError(await call("/api/queue/nao-existe", { method: "DELETE", headers: auth }), 404, "NOT_FOUND");
    await expectError(await call(`/api/queue/${playing.id}`, { method: "DELETE", headers: auth }), 409, "NOT_PENDING");
  });

  it("responde 401 sem token", async () => {
    await expectError(await call("/api/queue/qualquer", { method: "DELETE" }), 401, "UNAUTHORIZED");
  });
});
