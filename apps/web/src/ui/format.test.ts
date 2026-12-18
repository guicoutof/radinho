import { describe, expect, it } from "vitest";
import { describePlaylistResult } from "./format.ts";

const base = { added: 0, skipped: 0, limitReached: false, truncated: false };

describe("describePlaylistResult", () => {
  it("playlist vazia", () => {
    expect(describePlaylistResult(base)).toBe("A playlist está vazia.");
  });

  it("tudo adicionado", () => {
    expect(describePlaylistResult({ ...base, added: 1 })).toBe("1 música adicionada.");
    expect(describePlaylistResult({ ...base, added: 12 })).toBe("12 músicas adicionadas.");
  });

  it("com faixas puladas pelas regras", () => {
    expect(describePlaylistResult({ ...base, added: 32, skipped: 5 })).toBe(
      "32 músicas adicionadas, 5 puladas (já na fila, longas demais ou indisponíveis).",
    );
  });

  it("com o limite atingido e a playlist cortada", () => {
    expect(describePlaylistResult({ added: 3, skipped: 1, limitReached: true, truncated: true })).toBe(
      "3 músicas adicionadas, 1 pulada (você chegou ao limite de 50 músicas na fila). " +
        "Só as primeiras 50 faixas da playlist foram lidas.",
    );
  });
});
