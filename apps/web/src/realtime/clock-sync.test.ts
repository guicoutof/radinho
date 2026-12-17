import { describe, expect, it } from "vitest";
import { ClockSync, estimateOffset, sampleFromPong } from "./clock-sync.ts";

describe("sampleFromPong", () => {
  it("calcula offset e RTT", () => {
    // Cliente manda em 1000, servidor responde com 6050, cliente recebe em 1100.
    expect(sampleFromPong(1000, 6050, 1100)).toEqual({ offset: 5000, rtt: 100 });
  });

  it("aceita offset negativo (relógio do cliente adiantado)", () => {
    expect(sampleFromPong(10_000, 7_050, 10_100)).toEqual({ offset: -3000, rtt: 100 });
  });

  it("descarta RTT negativo", () => {
    expect(sampleFromPong(1000, 5000, 900)).toBeNull();
  });
});

describe("estimateOffset", () => {
  it("sem amostras retorna null", () => {
    expect(estimateOffset([])).toBeNull();
  });

  it("descarta as 3 amostras de maior RTT e usa a mediana", () => {
    const samples = [
      { offset: 100, rtt: 20 },
      { offset: 102, rtt: 25 },
      { offset: 98, rtt: 22 },
      { offset: 101, rtt: 30 },
      { offset: 99, rtt: 28 },
      // RTT alto, offset distorcido:
      { offset: 400, rtt: 500 },
      { offset: -300, rtt: 450 },
      { offset: 250, rtt: 300 },
    ];
    expect(estimateOffset(samples)).toBe(100);
  });

  it("com poucas amostras, fica com pelo menos uma", () => {
    expect(estimateOffset([{ offset: 42, rtt: 10 }])).toBe(42);
    expect(estimateOffset([{ offset: 10, rtt: 10 }, { offset: 90, rtt: 900 }])).toBe(10);
  });

  it("mediana de quantidade par é a média dos dois do meio", () => {
    const samples = [10, 20, 30, 40, 0, 0, 0].map((offset, i) => ({ offset, rtt: i < 4 ? 10 : 1000 }));
    expect(estimateOffset(samples)).toBe(25);
  });
});

describe("ClockSync", () => {
  it("serverNow soma o offset estimado", () => {
    let now = 1_000;
    const clock = new ClockSync(() => now);
    const t0 = clock.pingTime();
    now = 1_100;
    clock.onPong(t0, 6_050);
    expect(clock.getOffset()).toBe(5_000);
    now = 2_000;
    expect(clock.serverNow()).toBe(7_000);
  });

  it("guarda só as últimas 8 amostras", () => {
    let now = 0;
    const clock = new ClockSync(() => now);
    // 8 amostras antigas com offset 1000, depois 8 novas com offset 2000.
    for (const offset of [...Array(8).fill(1000), ...Array(8).fill(2000)] as number[]) {
      const t0 = now;
      now += 10;
      clock.onPong(t0, t0 + 5 + offset);
    }
    expect(clock.getOffset()).toBe(2000);
  });

  it("reset mantém o último offset até chegar amostra nova", () => {
    let now = 0;
    const clock = new ClockSync(() => now);
    now = 10;
    clock.onPong(0, 505);
    clock.reset();
    expect(clock.hasSamples()).toBe(false);
    expect(clock.getOffset()).toBe(500);
  });
});
