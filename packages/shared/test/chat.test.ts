import { describe, expect, it } from "vitest";
import { CHAT_MAX_LENGTH } from "../src/constants.ts";
import { ChatTextSchema } from "../src/schemas.ts";

describe("ChatTextSchema", () => {
  it("junta espaços e quebras de linha e tira das pontas", () => {
    expect(ChatTextSchema.parse("  oi\n\n  tudo   bem? ")).toBe("oi tudo bem?");
  });

  it("aceita até o limite", () => {
    expect(ChatTextSchema.safeParse("a".repeat(CHAT_MAX_LENGTH)).success).toBe(true);
  });

  it.each([[""], ["   \n "], ["a".repeat(CHAT_MAX_LENGTH + 1)]])("recusa %j", (text) => {
    expect(ChatTextSchema.safeParse(text).success).toBe(false);
  });
});
