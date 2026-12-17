import { exports } from "cloudflare:workers";
import { ErrorResponseSchema, RoomSnapshotSchema } from "@radinho/shared";
import { describe, expect, it } from "vitest";

const BASE = "http://radinho.test";

function call(path: string, init?: RequestInit) {
  return exports.default.fetch(new Request(`${BASE}${path}`, init));
}

describe("rotas do Worker", () => {
  it("GET /api/state retorna um RoomSnapshot válido", async () => {
    const res = await call("/api/state");
    expect(res.status).toBe(200);
    const body = RoomSnapshotSchema.parse(await res.json());
    expect(body.listeners).toBe(0);
  });

  it("respostas da API levam headers de segurança e não ficam em cache", async () => {
    const res = await call("/api/state");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rota de API desconhecida responde 404 em JSON", async () => {
    const res = await call("/api/nao-existe");
    expect(res.status).toBe(404);
    expect(ErrorResponseSchema.parse(await res.json()).error.code).toBe("NOT_FOUND");
  });
});
