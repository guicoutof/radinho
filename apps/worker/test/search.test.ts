import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import {
  CreateSessionResponseSchema,
  ErrorResponseSchema,
  SEARCH_DAILY_BUDGET,
  SEARCH_PER_SESSION_PER_HOUR,
  SearchResponseSchema,
} from "@radinho/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pacificDate } from "../src/room/search-quota.ts";
import { MAIN_ROOM } from "../src/room/stub.ts";
import { normalizeQuery } from "../src/routes/search.ts";
import { exec, resetRoom, videoId } from "./helpers.ts";

const BASE = "http://radinho.test";
const mainRoom = () => env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));

// ---------- YouTube falso ----------

type FakeVideo = { id: string; duration?: string; embeddable?: boolean };

let calls: { endpoint: string; url: URL }[] = [];
let catalog: FakeVideo[] = [];
let searchStatus = 200;

function installFakeYouTube() {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "www.googleapis.com") return realFetch(input, init);
    const endpoint = url.pathname.split("/").pop()!;
    calls.push({ endpoint, url });

    if (endpoint === "search") {
      if (searchStatus !== 200) {
        return Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: searchStatus });
      }
      return Response.json({ items: catalog.map((v) => ({ id: { kind: "youtube#video", videoId: v.id } })) });
    }
    const ids = (url.searchParams.get("id") ?? "").split(",");
    return Response.json({
      items: catalog
        .filter((v) => ids.includes(v.id))
        .map((v) => ({
          id: v.id,
          snippet: {
            title: `Título ${v.id}`,
            channelTitle: "Canal",
            liveBroadcastContent: "none",
            thumbnails: { medium: { url: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` } },
          },
          contentDetails: { duration: v.duration ?? "PT3M" },
          status: { embeddable: v.embeddable ?? true },
        })),
    });
  });
}

// ---------- helpers ----------

async function newToken() {
  const res = await exports.default.fetch(new Request(`${BASE}/api/sessions`, { method: "POST" }));
  return CreateSessionResponseSchema.parse(await res.json()).token;
}

function search(token: string | null, q: string) {
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  return exports.default.fetch(new Request(`${BASE}/api/search?q=${encodeURIComponent(q)}`, { headers }));
}

async function errorCode(res: Response) {
  return ErrorResponseSchema.parse(await res.json()).error.code;
}

beforeEach(async () => {
  calls = [];
  catalog = [{ id: videoId(1) }, { id: videoId(2), duration: "PT12M" }, { id: videoId(3), embeddable: false }, { id: videoId(4) }];
  searchStatus = 200;
  installFakeYouTube();
  await resetRoom(mainRoom());
  await exec(mainRoom(), "DELETE FROM search_cache");
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------- testes ----------

describe("GET /api/search", () => {
  it("busca no YouTube e devolve só vídeos que podem entrar na fila, na ordem da busca", async () => {
    const res = await search(await newToken(), "rick astley");
    expect(res.status).toBe(200);
    const body = SearchResponseSchema.parse(await res.json());
    expect(body.results.map((r) => r.videoId)).toEqual([videoId(1), videoId(4)]);
    expect(body.results[0]).toMatchObject({ title: `Título ${videoId(1)}`, channel: "Canal", durationMs: 180_000 });
    expect(body.remainingToday).toBe(SEARCH_DAILY_BUDGET - 1);

    const s = calls.find((c) => c.endpoint === "search")!.url.searchParams;
    expect(s.get("q")).toBe("rick astley");
    expect(s.get("type")).toBe("video");
    expect(s.get("videoEmbeddable")).toBe("true");
    expect(s.get("regionCode")).toBe("BR");
    expect(calls.map((c) => c.endpoint)).toEqual(["search", "videos"]);
  });

  it("usa o cache para o mesmo termo, sem gastar cota", async () => {
    const token = await newToken();
    await search(token, "Rick  Astley ");
    calls = [];
    const res = await search(await newToken(), "rick astley");
    const body = SearchResponseSchema.parse(await res.json());
    expect(calls).toEqual([]);
    expect(body.results).toHaveLength(2);
    expect(body.remainingToday).toBe(SEARCH_DAILY_BUDGET - 1);
  });

  it("cache vencido (mais de 24 h) busca de novo", async () => {
    await search(await newToken(), "lofi");
    await exec(mainRoom(), "UPDATE search_cache SET fetched_at = fetched_at - 25 * 3600 * 1000");
    calls = [];
    await search(await newToken(), "lofi");
    expect(calls.map((c) => c.endpoint)).toContain("search");
  });

  it(`limita ${SEARCH_PER_SESSION_PER_HOUR} buscas por hora por pessoa; o cache não conta`, async () => {
    const token = await newToken();
    for (let i = 0; i < SEARCH_PER_SESSION_PER_HOUR; i++) expect((await search(token, `termo ${i}`)).status).toBe(200);
    expect((await search(token, "termo 0")).status).toBe(200); // cache
    const res = await search(token, "termo novo");
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe("RATE_LIMITED");
    expect((await search(await newToken(), "outra pessoa")).status).toBe(200);
  });

  it("responde 503 quando a cota do dia acaba", async () => {
    await exec(
      mainRoom(),
      "INSERT INTO counters (key, window_start, count) VALUES (?, ?, ?)",
      `search:day:${pacificDate(Date.now())}`,
      Date.now(),
      SEARCH_DAILY_BUDGET,
    );
    const res = await search(await newToken(), "qualquer");
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("SEARCH_QUOTA_EXHAUSTED");
    expect(calls).toEqual([]);
  });

  it("quando o Google avisa que a cota acabou, marca o dia como esgotado", async () => {
    searchStatus = 403;
    const first = await search(await newToken(), "primeira");
    expect(first.status).toBe(503);
    calls = [];
    const second = await search(await newToken(), "segunda");
    expect(await errorCode(second)).toBe("SEARCH_QUOTA_EXHAUSTED");
    expect(calls).toEqual([]);
  });

  it("exige sessão e termo", async () => {
    expect((await search(null, "x")).status).toBe(401);
    const empty = await search(await newToken(), "   ");
    expect(empty.status).toBe(400);
    expect(await errorCode(empty)).toBe("BAD_REQUEST");
    expect((await search(await newToken(), "x".repeat(101))).status).toBe(400);
  });
});

describe("normalizeQuery", () => {
  it("minúsculas, trim e espaços simples", () => {
    expect(normalizeQuery("  Rick   ASTLEY \t never ")).toBe("rick astley never");
  });
});

describe("pacificDate", () => {
  it("vira o dia à meia-noite do Pacífico, não de UTC", () => {
    // 2026-12-17 07:59 UTC = 23:59 do dia 16 em Los Angeles (UTC-8).
    expect(pacificDate(Date.UTC(2026, 11, 17, 7, 59))).toBe("2026-12-16");
    expect(pacificDate(Date.UTC(2026, 11, 17, 8, 0))).toBe("2026-12-17");
  });
});
