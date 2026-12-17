import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  EnqueueBodySchema,
  NicknameSchema,
  ServerMessageSchema,
} from "../src/schemas.ts";

describe("NicknameSchema", () => {
  it.each([["Capivara-Lunar-42"], ["Zé"], ["  Ana Júlia  "], ["user_01"]])("aceita %s", (n) => {
    expect(NicknameSchema.safeParse(n).success).toBe(true);
  });

  it("aplica trim", () => {
    expect(NicknameSchema.parse("  Ana  ")).toBe("Ana");
  });

  it.each([["a"], ["   a   "], ["x".repeat(25)], ["<script>"], ["emoji🎵"], ["a.b"]])("rejeita %s", (n) => {
    expect(NicknameSchema.safeParse(n).success).toBe(false);
  });
});

describe("EnqueueBodySchema", () => {
  it("aceita url ou videoId", () => {
    expect(EnqueueBodySchema.safeParse({ url: "https://youtu.be/dQw4w9WgXcQ" }).success).toBe(true);
    expect(EnqueueBodySchema.safeParse({ videoId: "dQw4w9WgXcQ" }).success).toBe(true);
  });

  it("rejeita corpo vazio ou videoId inválido", () => {
    expect(EnqueueBodySchema.safeParse({}).success).toBe(false);
    expect(EnqueueBodySchema.safeParse({ videoId: "x" }).success).toBe(false);
  });
});

describe("mensagens WebSocket", () => {
  it("valida time.ping", () => {
    expect(ClientMessageSchema.safeParse({ type: "time.ping", data: { t0: 123 } }).success).toBe(true);
    expect(ClientMessageSchema.safeParse({ type: "time.ping", data: {} }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ type: "queue.updated", data: {} }).success).toBe(false);
  });

  it("valida now_playing.changed com faixa nula", () => {
    const parsed = ServerMessageSchema.safeParse({
      type: "now_playing.changed",
      data: { rev: 3, nowPlaying: null, reason: "ended" },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejeita tipo desconhecido", () => {
    expect(ServerMessageSchema.safeParse({ type: "foo", data: {} }).success).toBe(false);
  });
});
