import { WS_RECONNECT_MAX_MS, WS_RECONNECT_MIN_MS } from "@radinho/shared";
import { describe, expect, it } from "vitest";
import { backoffDelay } from "./ws-client.ts";

describe("backoffDelay", () => {
  const noJitter = () => 0.5;

  it("dobra a cada tentativa, de 1 s até 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((a) => backoffDelay(a, noJitter))).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });

  it("aplica jitter de ±20%", () => {
    expect(backoffDelay(0, () => 0)).toBe(WS_RECONNECT_MIN_MS * 0.8);
    expect(backoffDelay(0, () => 1)).toBe(WS_RECONNECT_MIN_MS * 1.2);
    expect(backoffDelay(20, () => 1)).toBe(WS_RECONNECT_MAX_MS * 1.2);
  });
});
