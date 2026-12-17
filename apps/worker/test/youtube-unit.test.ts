import type { VideoMeta } from "@radinho/shared";
import { describe, expect, it } from "vitest";
import { UlidFactory } from "../src/room/ulid.ts";
import { parseIsoDuration } from "../src/youtube/duration.ts";
import { validateVideo } from "../src/youtube/validate.ts";

describe("parseIsoDuration", () => {
  it.each([
    ["PT4M13S", 253_000],
    ["PT1H", 3_600_000],
    ["PT59S", 59_000],
    ["P0D", 0],
    ["PT10M", 600_000],
    ["PT1H2M3S", 3_723_000],
    ["P1DT2H", 93_600_000],
  ])("%s = %i ms", (text, ms) => {
    expect(parseIsoDuration(text)).toBe(ms);
  });

  it.each([[""], ["P"], ["PT"], ["4M13S"], ["PT4.5S"], ["abc"]])("rejeita %s", (text) => {
    expect(parseIsoDuration(text)).toBeNull();
  });
});

describe("validateVideo", () => {
  const ok: VideoMeta = {
    id: "dQw4w9WgXcQ",
    title: "t",
    channel: "c",
    thumbUrl: "u",
    durationMs: 213_000,
    embeddable: true,
    isLive: false,
    blockedInBR: false,
  };

  it("aceita um vídeo válido", () => expect(validateVideo(ok)).toBeNull());
  it("vídeo ausente", () => expect(validateVideo(undefined)).toBe("VIDEO_NOT_FOUND"));
  it("não embutível", () => expect(validateVideo({ ...ok, embeddable: false })).toBe("NOT_EMBEDDABLE"));
  it("ao vivo", () => expect(validateVideo({ ...ok, isLive: true })).toBe("LIVE_NOT_ALLOWED"));
  it("duração zero", () => expect(validateVideo({ ...ok, durationMs: 0 })).toBe("LIVE_NOT_ALLOWED"));
  it("bloqueado no Brasil", () => expect(validateVideo({ ...ok, blockedInBR: true })).toBe("REGION_BLOCKED"));
  it("10 minutos exatos passa", () => expect(validateVideo({ ...ok, durationMs: 600_000 })).toBeNull());
  it("mais de 10 minutos", () => expect(validateVideo({ ...ok, durationMs: 600_001 })).toBe("TOO_LONG"));
  it("segue a ordem do LLD", () =>
    expect(validateVideo({ ...ok, embeddable: false, isLive: true, durationMs: 999_999 })).toBe("NOT_EMBEDDABLE"));
});

describe("UlidFactory", () => {
  it("gera 26 caracteres em base32 de Crockford", () => {
    expect(new UlidFactory().next()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it("fica em ordem no mesmo milissegundo", () => {
    const f = new UlidFactory();
    const ids = Array.from({ length: 1000 }, () => f.next(1_700_000_000_000));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("fica em ordem mesmo se o relógio voltar", () => {
    const f = new UlidFactory();
    const a = f.next(2_000);
    const b = f.next(1_000);
    expect(b > a).toBe(true);
  });

  it("ordena pelo tempo", () => {
    const f = new UlidFactory();
    expect(f.next(1_000) < f.next(2_000)).toBe(true);
  });
});
