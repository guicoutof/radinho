import { DRIFT_CHECK_INTERVAL_MS, SEEK_COOLDOWN_MS } from "@radinho/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEEDS_TAP_AFTER_MS, SyncEngine, type SyncStatus, type SyncTrack } from "./sync-engine.ts";
import type { PlayerState, RadioPlayer } from "./youtube-player.ts";

// ---------- player falso ----------

class FakePlayer implements RadioPlayer {
  calls: string[] = [];
  time = 0;
  playerState: PlayerState = "unstarted";
  private stateCbs = new Set<(s: PlayerState) => void>();
  private errorCbs = new Set<(c: number) => void>();

  load(videoId: string, startSeconds: number) {
    this.calls.push(`load ${videoId} ${startSeconds.toFixed(1)}`);
    this.time = startSeconds;
  }
  cue(videoId: string) {
    this.calls.push(`cue ${videoId}`);
    this.playerState = "cued";
  }
  seek(seconds: number) {
    this.calls.push(`seek ${seconds.toFixed(1)}`);
    this.time = seconds;
  }
  play() {
    this.calls.push("play");
  }
  stop() {
    this.calls.push("stop");
  }
  currentTime() {
    return this.time;
  }
  state() {
    return this.playerState;
  }
  setVolume() {}
  setMuted() {}
  onStateChange(cb: (s: PlayerState) => void) {
    this.stateCbs.add(cb);
    return () => this.stateCbs.delete(cb);
  }
  onError(cb: (c: number) => void) {
    this.errorCbs.add(cb);
    return () => this.errorCbs.delete(cb);
  }
  destroy() {}

  /** Simula o player mudando de estado. */
  emit(s: PlayerState) {
    this.playerState = s;
    for (const cb of this.stateCbs) cb(s);
  }
  emitError(code: number) {
    for (const cb of this.errorCbs) cb(code);
  }
  seeks() {
    return this.calls.filter((c) => c.startsWith("seek"));
  }
}

// ---------- montagem ----------

const T0 = 1_800_000_000_000; // relógio do servidor no início do teste

let player: FakePlayer;
let engine: SyncEngine;
let statuses: SyncStatus["kind"][];

function track(over: Partial<SyncTrack> = {}): SyncTrack {
  return { id: "item-1", videoId: "dQw4w9WgXcQ", startedAt: T0, durationMs: 200_000, ...over };
}

/** Avança o tempo e deixa o player "tocando" acompanhar, como um player de verdade. */
function advance(ms: number, playerRate = 1) {
  const step = 100;
  for (let t = 0; t < ms; t += step) {
    const dt = Math.min(step, ms - t);
    if (player.playerState === "playing") player.time += (dt / 1000) * playerRate;
    vi.advanceTimersByTime(dt);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  player = new FakePlayer();
  statuses = [];
  // serverNow = relógio local (offset zero) para simplificar.
  engine = new SyncEngine({ player, serverNow: () => Date.now(), onStatus: (s) => statuses.push(s.kind) });
  engine.start();
});

afterEach(() => {
  engine.stop();
  vi.useRealTimers();
});

// ---------- testes ----------

describe("troca de faixa", () => {
  it("entrada no meio da faixa carrega já na posição esperada", () => {
    vi.setSystemTime(T0 + 42_000);
    engine.setTrack(track());
    expect(player.calls).toEqual(["load dQw4w9WgXcQ 42.0"]);
  });

  it("início no futuro: cue agora e load no instante certo", () => {
    engine.setTrack(track({ startedAt: T0 + 2_000 }));
    expect(player.calls).toEqual(["cue dQw4w9WgXcQ"]);
    expect(statuses).toEqual(["waiting"]);

    vi.advanceTimersByTime(1_999);
    expect(player.calls).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(player.calls).toEqual(["cue dQw4w9WgXcQ", "load dQw4w9WgXcQ 0.0"]);
  });

  it("faixa que já acabou não carrega nada", () => {
    vi.setSystemTime(T0 + 250_000);
    engine.setTrack(track());
    expect(player.calls).toEqual(["stop"]);
    expect(statuses).toEqual(["waiting"]);
  });

  it("a mesma faixa de novo (reconexão) não recarrega", () => {
    vi.setSystemTime(T0 + 10_000);
    engine.setTrack(track());
    engine.setTrack(track());
    expect(player.calls).toEqual(["load dQw4w9WgXcQ 10.0"]);
  });

  it("fila vazia para o player e avisa idle", () => {
    vi.setSystemTime(T0 + 10_000);
    engine.setTrack(track());
    engine.setTrack(null);
    expect(player.calls.at(-1)).toBe("stop");
    expect(statuses.at(-1)).toBe("idle");
  });

  it("troca antes do início cancela o load agendado da faixa anterior", () => {
    engine.setTrack(track({ startedAt: T0 + 2_000 }));
    engine.setTrack(track({ id: "item-2", videoId: "aaaaaaaaaaa", startedAt: T0 + 1_000 }));
    vi.advanceTimersByTime(3_000);
    expect(player.calls.filter((c) => c.startsWith("load"))).toEqual(["load aaaaaaaaaaa 0.0"]);
  });
});

describe("correção de drift", () => {
  function startPlaying() {
    engine.setTrack(track());
    player.emit("playing");
    advance(SEEK_COOLDOWN_MS); // passa o cooldown do load
    player.calls = [];
  }

  it("não faz seek quando a diferença está abaixo do limiar", () => {
    startPlaying();
    player.time += 0.3;
    advance(DRIFT_CHECK_INTERVAL_MS);
    expect(player.seeks()).toEqual([]);
  });

  it("faz seek quando a diferença passa do limiar", () => {
    startPlaying();
    player.time -= 1.5; // atrasado 1,5 s (por exemplo, depois de um anúncio)
    advance(DRIFT_CHECK_INTERVAL_MS);
    expect(player.seeks()).toHaveLength(1);
    expect(Math.abs(player.time - (Date.now() - T0) / 1000)).toBeLessThan(0.15);
  });

  it("corrige também quando o player está adiantado", () => {
    startPlaying();
    player.time += 2;
    advance(DRIFT_CHECK_INTERVAL_MS);
    expect(player.seeks()).toHaveLength(1);
  });

  it("respeita o cooldown entre seeks", () => {
    startPlaying();
    // Player 20% lento: o drift volta a passar do limiar logo depois de cada seek.
    player.time -= 1;
    advance(10_000, 0.8);
    const seeks = player.seeks().length;
    expect(seeks).toBeGreaterThanOrEqual(1);
    expect(seeks).toBeLessThanOrEqual(Math.ceil(10_000 / SEEK_COOLDOWN_MS));
  });

  it("não corrige perto do fim da faixa", () => {
    startPlaying();
    vi.setSystemTime(T0 + 199_800);
    player.time = 150;
    advance(DRIFT_CHECK_INTERVAL_MS);
    expect(player.seeks()).toEqual([]);
  });
});

describe("eventos do player", () => {
  it("ao sair de buffering, faz seek ignorando o cooldown", () => {
    engine.setTrack(track());
    player.emit("playing");
    player.emit("buffering");
    advance(1_000); // tempo passa, o vídeo parado
    player.calls = [];
    player.emit("playing");
    expect(player.seeks()).toHaveLength(1);
  });

  it("buffering rápido, sem drift, não gera seek (evita loop)", () => {
    engine.setTrack(track());
    player.emit("playing");
    player.emit("buffering");
    player.calls = [];
    player.emit("playing");
    expect(player.seeks()).toEqual([]);
  });

  it("pausa vinda do sistema retoma e corrige", () => {
    engine.setTrack(track());
    player.emit("playing");
    advance(5_000);
    player.emit("paused");
    advance(2_000); // parado por 2 s
    player.calls = [];
    engine.nudge();
    expect(player.calls[0]).toBe("play");
    expect(player.seeks()).toHaveLength(1);
  });

  it("nudge (tela desbloqueada) corrige ignorando o cooldown", () => {
    engine.setTrack(track());
    player.emit("playing");
    player.time -= 5;
    player.calls = [];
    engine.nudge();
    expect(player.seeks()).toHaveLength(1);
  });

  it("erro do player deixa em silêncio até a próxima faixa", () => {
    engine.setTrack(track());
    player.emitError(150);
    expect(statuses.at(-1)).toBe("error");
    player.calls = [];
    player.emit("playing");
    player.time -= 5;
    advance(DRIFT_CHECK_INTERVAL_MS * 2);
    expect(player.seeks()).toEqual([]);

    engine.setTrack(track({ id: "item-2", videoId: "bbbbbbbbbbb" }));
    expect(player.calls.at(-1)).toMatch(/^load bbbbbbbbbbb/);
  });

  it("avisa needs_tap quando o navegador não deixa tocar", () => {
    engine.setTrack(track());
    advance(NEEDS_TAP_AFTER_MS); // player continua "unstarted"
    expect(statuses.at(-1)).toBe("needs_tap");
    player.emit("playing");
    expect(statuses.at(-1)).toBe("playing");
  });

  it("não avisa needs_tap quando o vídeo começa normalmente", () => {
    engine.setTrack(track());
    player.emit("buffering");
    player.emit("playing");
    advance(NEEDS_TAP_AFTER_MS);
    expect(statuses).not.toContain("needs_tap");
  });
});
