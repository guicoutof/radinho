import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../src/auth/token.ts";

const KEY = "MurEyoDbOaJozdEEYaXX7KzKhBIkg+3IYcxgDWmJvPQ=";
const OTHER_KEY = "uSLa0x8uJQ6m2m3vZr4YbS2tV7QwJ9nKp1cE5fH8gA0=";
const SID = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";

function flipLastChar(text: string): string {
  const last = text.at(-1)!;
  return text.slice(0, -1) + (last === "A" ? "B" : "A");
}

describe("token de sessão", () => {
  it("assina e verifica", async () => {
    const token = await signToken(SID, KEY, 1_700_000_000_000);
    expect(await verifyToken(token, KEY)).toEqual({ v: 1, sid: SID, iat: 1_700_000_000 });
  });

  it("usa só caracteres base64url e um ponto", async () => {
    const token = await signToken(SID, KEY);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("rejeita assinatura adulterada", async () => {
    const [body, sig] = (await signToken(SID, KEY)).split(".") as [string, string];
    expect(await verifyToken(`${body}.${flipLastChar(sig)}`, KEY)).toBeNull();
  });

  it("rejeita payload adulterado", async () => {
    const [, sig] = (await signToken(SID, KEY)).split(".") as [string, string];
    const forged = btoa(JSON.stringify({ v: 1, sid: "00000000-0000-4000-8000-000000000000", iat: 0 }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await verifyToken(`${forged}.${sig}`, KEY)).toBeNull();
  });

  it("rejeita token assinado com outra chave", async () => {
    const token = await signToken(SID, OTHER_KEY);
    expect(await verifyToken(token, KEY)).toBeNull();
  });

  it.each([[""], ["abc"], ["a.b.c"], ["!!!.???"], ["x".repeat(600)]])("rejeita token malformado %#", async (t) => {
    expect(await verifyToken(t, KEY)).toBeNull();
  });

  it("recusa chave com menos de 32 bytes", async () => {
    await expect(signToken(SID, btoa("curta"))).rejects.toThrow(/32 bytes/);
  });
});
