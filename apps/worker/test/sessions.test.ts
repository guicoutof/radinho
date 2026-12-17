import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { CreateSessionResponseSchema, ErrorResponseSchema, RenameResponseSchema } from "@radinho/shared";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../src/auth/token.ts";
import type { Room } from "../src/room/room.ts";
import { MAIN_ROOM } from "../src/room/stub.ts";

const BASE = "http://radinho.test";

function call(path: string, init?: RequestInit) {
  return exports.default.fetch(new Request(`${BASE}${path}`, init));
}

async function createSession() {
  const res = await call("/api/sessions", { method: "POST" });
  expect(res.status).toBe(201);
  return CreateSessionResponseSchema.parse(await res.json());
}

function rename(token: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  return call("/api/sessions/me", { method: "PATCH", headers, body: JSON.stringify(body) });
}

async function errorCode(res: Response) {
  return ErrorResponseSchema.parse(await res.json()).error.code;
}

function nicknameInRoom(sessionId: string) {
  const stub = env.ROOM.get(env.ROOM.idFromName(MAIN_ROOM));
  return runInDurableObject(stub, (_room: Room, state) => {
    const row = state.storage.sql
      .exec<{ nickname: string }>("SELECT nickname FROM sessions WHERE id = ?", sessionId)
      .toArray()[0];
    return row?.nickname ?? null;
  });
}

describe("POST /api/sessions", () => {
  it("cria uma sessão com token válido e apelido gerado", async () => {
    const session = await createSession();
    expect(session.nickname).toMatch(/^\p{L}+-\p{L}+-\d{2}$/u);

    const payload = await verifyToken(session.token, env.SESSION_HMAC_KEY);
    expect(payload?.sid).toBe(session.sessionId);
    expect(await nicknameInRoom(session.sessionId)).toBe(session.nickname);
  });

  it("gera sessões diferentes a cada chamada", async () => {
    const a = await createSession();
    const b = await createSession();
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(a.token).not.toBe(b.token);
  });
});

describe("PATCH /api/sessions/me", () => {
  it("troca o apelido, com trim", async () => {
    const session = await createSession();
    const res = await rename(session.token, { nickname: "  Ana Júlia  " });
    expect(res.status).toBe(200);
    expect(RenameResponseSchema.parse(await res.json())).toEqual({ nickname: "Ana Júlia" });
    expect(await nicknameInRoom(session.sessionId)).toBe("Ana Júlia");
  });

  it("responde 401 sem token", async () => {
    const res = await rename(null, { nickname: "Ana" });
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe("UNAUTHORIZED");
  });

  it("responde 401 com token inválido ou de outra chave", async () => {
    const session = await createSession();
    const otherKey = "uSLa0x8uJQ6m2m3vZr4YbS2tV7QwJ9nKp1cE5fH8gA0=";
    const forged = await signToken(session.sessionId, otherKey);

    for (const token of [`${session.token}x`, forged, "lixo"]) {
      const res = await rename(token, { nickname: "Ana" });
      expect(res.status).toBe(401);
    }
    expect(await nicknameInRoom(session.sessionId)).toBe(session.nickname);
  });

  it("responde 401 com esquema de autorização diferente de Bearer", async () => {
    const session = await createSession();
    const res = await call("/api/sessions/me", {
      method: "PATCH",
      headers: { Authorization: `Basic ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ nickname: "Ana" }),
    });
    expect(res.status).toBe(401);
  });

  it.each([["a"], ["x".repeat(25)], ["<b>oi</b>"], [""], [42]])("responde 400 para apelido inválido %#", async (nick) => {
    const session = await createSession();
    const res = await rename(session.token, { nickname: nick });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("INVALID_NICKNAME");
  });

  it("responde 400 BAD_REQUEST para corpo que não é JSON", async () => {
    const session = await createSession();
    const res = await call("/api/sessions/me", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: "{nickname:",
    });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("BAD_REQUEST");
  });

  it("recria a sessão no Room se o token é válido mas a sessão sumiu", async () => {
    const sessionId = crypto.randomUUID();
    const token = await signToken(sessionId, env.SESSION_HMAC_KEY);
    const res = await rename(token, { nickname: "Renascida" });
    expect(res.status).toBe(200);
    expect(await nicknameInRoom(sessionId)).toBe("Renascida");
  });
});
