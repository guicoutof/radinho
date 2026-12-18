import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import {
  ClearMineResponseSchema,
  CreateSessionResponseSchema,
  EnqueuePlaylistResponseSchema,
  ErrorResponseSchema,
  QueueItemSchema,
} from "@radinho/shared";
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

// ---------- playlist ----------

const PL = "PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG";

/** YouTube falso com playlistItems.list e videos.list. */
function youtubePlaylist(
  playlistIds: string[],
  videos: FakeVideo[],
  opts: { nextPageToken?: string; playlistStatus?: number; reason?: string } = {},
) {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "www.googleapis.com") return realFetch(input, init);
    youtubeCalls.push(url);
    if (url.pathname.endsWith("/playlistItems")) {
      if (opts.playlistStatus) {
        return Response.json({ error: { errors: [{ reason: opts.reason ?? "playlistNotFound" }] } }, {
          status: opts.playlistStatus,
        });
      }
      return Response.json({
        items: playlistIds.map((videoId) => ({ contentDetails: { videoId } })),
        nextPageToken: opts.nextPageToken,
      });
    }
    const ids = (url.searchParams.get("id") ?? "").split(",");
    return Response.json({ items: videos.filter((v) => ids.includes(v.id)).map(ytItem) });
  });
}

function enqueuePlaylist(token: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return call("/api/queue/playlist", { method: "POST", headers, body: JSON.stringify(body) });
}

describe("POST /api/queue/playlist", () => {
  it("adiciona as faixas na ordem da playlist e pula as inválidas", async () => {
    const ids = [1, 2, 3, 4, 5].map(videoId);
    youtubePlaylist(ids, [
      { id: ids[0]! },
      { id: ids[1]!, duration: "PT11M" }, // longa demais
      { id: ids[2]! },
      // ids[3] apagado: não volta do videos.list
      { id: ids[4]!, embeddable: false },
    ]);
    const res = await enqueuePlaylist(await newToken(), { url: `https://www.youtube.com/playlist?list=${PL}` });
    expect(res.status).toBe(201);
    expect(EnqueuePlaylistResponseSchema.parse(await res.json())).toEqual({
      added: 2,
      skipped: 3,
      limitReached: false,
      truncated: false,
    });

    const snap = await mainRoom().getSnapshot();
    expect(snap.nowPlaying?.videoId).toBe(ids[0]);
    expect(snap.queue.map((q) => q.videoId)).toEqual([ids[2]]);

    // Uma página do playlistItems.list e uma chamada do videos.list.
    expect(youtubeCalls.map((u) => u.pathname)).toEqual(["/youtube/v3/playlistItems", "/youtube/v3/videos"]);
    expect(youtubeCalls[0]!.searchParams.get("playlistId")).toBe(PL);
    expect(youtubeCalls[0]!.searchParams.get("maxResults")).toBe("50");
  });

  it("aceita link de vídeo com &list= e avisa quando a playlist tem mais faixas", async () => {
    youtubePlaylist([videoId(1)], [{ id: videoId(1) }], { nextPageToken: "abc" });
    const res = await enqueuePlaylist(await newToken(), {
      url: `https://www.youtube.com/watch?v=${videoId(9)}&list=${PL}&index=2`,
    });
    expect(EnqueuePlaylistResponseSchema.parse(await res.json())).toMatchObject({ added: 1, truncated: true });
  });

  it("aceita mix do YouTube (list=RD…)", async () => {
    const ids = [1, 2, 3].map(videoId);
    youtubePlaylist(ids, ids.map((id) => ({ id })), { nextPageToken: "abc" });
    const res = await enqueuePlaylist(await newToken(), {
      url: `https://www.youtube.com/watch?v=${ids[0]}&list=RD${ids[0]}&start_radio=1&rv=${ids[0]}`,
    });
    expect(EnqueuePlaylistResponseSchema.parse(await res.json())).toEqual({
      added: 3,
      skipped: 0,
      limitReached: false,
      truncated: true,
    });
    expect(youtubeCalls[0]!.searchParams.get("playlistId")).toBe(`RD${ids[0]}`);
    expect((await mainRoom().getSnapshot()).queue.map((q) => q.videoId)).toEqual([ids[1], ids[2]]);
  });

  it("recusa link sem playlist sem chamar o YouTube", async () => {
    youtubePlaylist([], []);
    const token = await newToken();
    await expectError(await enqueuePlaylist(token, { url: `https://youtu.be/${videoId(1)}` }), 400, "INVALID_URL");
    await expectError(await enqueuePlaylist(token, {}), 400, "BAD_REQUEST");
    expect(youtubeCalls).toHaveLength(0);
  });

  it.each([
    [404, "playlistNotFound"],
    [403, "playlistItemsNotAccessible"],
  ])("responde 404 para playlist inexistente ou privada (%i %s)", async (status, reason) => {
    youtubePlaylist([], [], { playlistStatus: status, reason });
    await expectError(
      await enqueuePlaylist(await newToken(), { url: `https://www.youtube.com/playlist?list=${PL}` }),
      404,
      "PLAYLIST_NOT_FOUND",
    );
  });

  it("responde 401 sem token", async () => {
    await expectError(await enqueuePlaylist(null, { url: `https://www.youtube.com/playlist?list=${PL}` }), 401, "UNAUTHORIZED");
  });
});

describe("DELETE /api/queue/mine", () => {
  it("remove os pendentes da pessoa e responde quantos eram", async () => {
    const ids = [1, 2, 3].map(videoId);
    youtubePlaylist(ids, ids.map((id) => ({ id })));
    const token = await newToken();
    await enqueuePlaylist(token, { url: `https://www.youtube.com/playlist?list=${PL}` });

    const res = await call("/api/queue/mine", { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(ClearMineResponseSchema.parse(await res.json())).toEqual({ removed: 2 });
    const snap = await mainRoom().getSnapshot();
    expect(snap.nowPlaying?.videoId).toBe(ids[0]);
    expect(snap.queue).toEqual([]);
  });

  it("responde 401 sem token", async () => {
    await expectError(await call("/api/queue/mine", { method: "DELETE" }), 401, "UNAUTHORIZED");
  });
});
