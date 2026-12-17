import { NICKNAME_MAX, NicknameSchema } from "@radinho/shared";
import { describe, expect, it } from "vitest";
import { ADJECTIVES, NOUNS, generateNickname } from "../src/nickname/generator.ts";

describe("gerador de apelido", () => {
  it("segue o formato Substantivo-Adjetivo-NN", () => {
    for (let i = 0; i < 200; i++) {
      const nick = generateNickname();
      const [noun, adj, num] = nick.split("-");
      expect(NOUNS).toContain(noun);
      expect(ADJECTIVES).toContain(adj);
      expect(Number(num)).toBeGreaterThanOrEqual(10);
      expect(Number(num)).toBeLessThanOrEqual(99);
    }
  });

  it("qualquer combinação cabe no limite e passa na validação de apelido", () => {
    const longest = `${longestOf(NOUNS)}-${longestOf(ADJECTIVES)}-99`;
    expect(longest.length).toBeLessThanOrEqual(NICKNAME_MAX);
    expect(NicknameSchema.safeParse(longest).success).toBe(true);
  });

  it("as listas têm cerca de 100 palavras, sem repetição e sem hífen", () => {
    for (const list of [NOUNS, ADJECTIVES]) {
      expect(list.length).toBeGreaterThanOrEqual(90);
      expect(new Set(list).size).toBe(list.length);
      for (const word of list) expect(word).toMatch(/^\p{Lu}\p{Ll}+$/u);
    }
  });
});

function longestOf(list: readonly string[]): string {
  return list.reduce((a, b) => (b.length > a.length ? b : a));
}
