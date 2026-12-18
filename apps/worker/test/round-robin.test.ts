import { describe, expect, it } from "vitest";
import { roundRobin, type PendingRef } from "../src/room/round-robin.ts";

/** Itens em ordem de chegada a partir de "A1 B1 A2": pessoa + número. */
function items(spec: string): PendingRef[] {
  return spec.split(" ").map((id, i) => ({ id: `${String(i).padStart(3, "0")}-${id}`, sessionId: id[0]! }));
}
const names = (list: PendingRef[]) => list.map((i) => i.id.slice(4));

describe("roundRobin", () => {
  it("fila vazia", () => {
    expect(roundRobin([], new Map())).toEqual([]);
  });

  it("uma pessoa só: ordem de chegada", () => {
    expect(names(roundRobin(items("A1 A2 A3"), new Map()))).toEqual(["A1", "A2", "A3"]);
  });

  it("alterna entre pessoas, mesmo quando uma colou várias de uma vez", () => {
    expect(names(roundRobin(items("A1 A2 A3 A4 B1 C1"), new Map()))).toEqual(["A1", "B1", "C1", "A2", "A3", "A4"]);
  });

  it("quem está tocando agora vai para o fim da rodada", () => {
    // A1 está tocando (A tocou por último), B nunca tocou.
    const last = new Map([["A", 1000]]);
    expect(names(roundRobin(items("A2 A3 B1 B2"), last))).toEqual(["B1", "A2", "B2", "A3"]);
  });

  it("quem está há mais tempo sem tocar vem primeiro", () => {
    const last = new Map([
      ["A", 3000],
      ["B", 1000],
      ["C", 2000],
    ]);
    expect(names(roundRobin(items("A1 C1 B1"), last))).toEqual(["B1", "C1", "A1"]);
  });

  it("quem nunca tocou passa na frente de quem já tocou", () => {
    const last = new Map([["A", 1000]]);
    expect(names(roundRobin(items("A1 A2 C1"), last))).toEqual(["C1", "A1", "A2"]);
  });

  it("empate entre quem nunca tocou: pedido mais antigo primeiro", () => {
    expect(names(roundRobin(items("B1 A1 B2 A2"), new Map()))).toEqual(["B1", "A1", "B2", "A2"]);
  });
});
