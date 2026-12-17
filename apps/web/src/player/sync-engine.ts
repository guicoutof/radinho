// Motor de sincronia (seção 9.5 do LLD): mantém o player na posição em que a
// rádio deveria estar, calculada pelo relógio do servidor:
//
//   esperado (s) = (serverNow() - startedAt) / 1000
//
// O YouTube arredonda setPlaybackRate, então a correção é só por seek.
//
// Seeks "forçados" (volta de buffering, pausa, tela desbloqueada) ignoram o
// cooldown, mas não o limiar: o próprio seek causa um buffering, e sem o
// limiar o player entraria em loop.

import { DRIFT_CHECK_INTERVAL_MS, DRIFT_SEEK_THRESHOLD_S, SEEK_COOLDOWN_MS } from "@radinho/shared";
import type { PlayerState, RadioPlayer } from "./youtube-player.ts";

/** Tempo sem começar a tocar depois do load para concluir que o navegador bloqueou o som. */
export const NEEDS_TAP_AFTER_MS = 4000;
/** Perto do fim da faixa não vale corrigir: o próximo evento já vem. */
const END_MARGIN_S = 0.5;

export type SyncTrack = { id: string; videoId: string; startedAt: number; durationMs: number };

export type SyncStatus =
  | { kind: "idle" } // fila vazia
  | { kind: "waiting" } // carregando, ainda vai começar ou já acabou
  | { kind: "playing" }
  | { kind: "needs_tap" } // o navegador não deixou tocar sozinho
  | { kind: "error"; code: number }; // vídeo não pode tocar aqui; silêncio até a próxima faixa

export type SyncEngineOptions = {
  player: RadioPlayer;
  serverNow: () => number;
  onStatus?: (status: SyncStatus) => void;
  /** Relógio local para o cooldown. Os testes trocam por um relógio falso. */
  now?: () => number;
};

export class SyncEngine {
  private readonly player: RadioPlayer;
  private readonly serverNow: () => number;
  private readonly now: () => number;
  private readonly onStatus: (status: SyncStatus) => void;

  private track: SyncTrack | null = null;
  private loadedId: string | null = null;
  private erroredId: string | null = null;
  private lastSeekAt = Number.NEGATIVE_INFINITY;
  private lastState: PlayerState = "unstarted";
  private status: SyncStatus = { kind: "idle" };

  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private tapTimer: ReturnType<typeof setTimeout> | null = null;
  private driftTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void)[] = [];

  constructor(opts: SyncEngineOptions) {
    this.player = opts.player;
    this.serverNow = opts.serverNow;
    this.now = opts.now ?? Date.now;
    this.onStatus = opts.onStatus ?? (() => undefined);
  }

  start(): void {
    this.unsubscribe.push(
      this.player.onStateChange((s) => this.handleState(s)),
      this.player.onError((code) => this.handleError(code)),
    );
    this.driftTimer = setInterval(() => this.check(false), DRIFT_CHECK_INTERVAL_MS);
  }

  stop(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    if (this.driftTimer) clearInterval(this.driftTimer);
    this.driftTimer = null;
    this.clearTrackTimers();
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  /** Chamado quando `nowPlaying` muda na store. */
  setTrack(next: SyncTrack | null): void {
    if (next === null) {
      this.clearTrackTimers();
      const hadTrack = this.track !== null;
      this.track = null;
      this.loadedId = null;
      if (hadTrack) this.player.stop();
      this.setStatus({ kind: "idle" });
      return;
    }

    // Mesma faixa (snapshot de reconexão, ressincronização): não recarrega.
    if (this.track?.id === next.id) {
      this.track = next;
      return;
    }

    this.clearTrackTimers();
    this.track = next;
    this.loadedId = null;
    this.erroredId = null;

    const expected = this.expectedSeconds();
    const duration = next.durationMs / 1000;

    if (expected < 0) {
      // Começa no futuro: carrega sem tocar e dá play no instante certo.
      this.player.cue(next.videoId);
      this.setStatus({ kind: "waiting" });
      this.startTimer = setTimeout(() => {
        this.startTimer = null;
        if (this.track?.id === next.id) this.loadAt(next, Math.max(0, this.expectedSeconds()));
      }, -expected * 1000);
    } else if (expected >= duration) {
      // Já acabou: o evento da próxima faixa está a caminho.
      this.player.stop();
      this.setStatus({ kind: "waiting" });
    } else {
      // Entrada no meio da faixa.
      this.loadAt(next, expected);
    }
  }

  /** Força uma verificação, por exemplo quando a aba volta a ficar visível. */
  nudge(): void {
    this.check(true);
  }

  // ---------- interno ----------

  private loadAt(track: SyncTrack, seconds: number): void {
    this.player.load(track.videoId, seconds);
    this.loadedId = track.id;
    this.setStatus({ kind: "waiting" });
    // O load já posiciona o vídeo: conta como seek para o cooldown.
    this.lastSeekAt = this.now();

    if (this.tapTimer) clearTimeout(this.tapTimer);
    this.tapTimer = setTimeout(() => {
      this.tapTimer = null;
      if (this.track?.id !== track.id || this.erroredId === track.id) return;
      const s = this.player.state();
      if (s === "unstarted" || s === "cued") this.setStatus({ kind: "needs_tap" });
    }, NEEDS_TAP_AFTER_MS);
  }

  private expectedSeconds(): number {
    return this.track ? (this.serverNow() - this.track.startedAt) / 1000 : 0;
  }

  private check(force: boolean): void {
    const track = this.track;
    if (!track || this.loadedId !== track.id || this.erroredId === track.id) return;

    const expected = this.expectedSeconds();
    if (expected >= track.durationMs / 1000 - END_MARGIN_S) return;

    const state = this.player.state();
    if (state === "paused") {
      // Pausa vinda do sistema (fone de ouvido, central de mídia): retoma.
      this.player.play();
    } else if (state !== "playing") {
      // Buffering, carregando ou parado: espera a próxima verificação.
      return;
    }

    const drift = this.player.currentTime() - expected;
    if (Math.abs(drift) <= DRIFT_SEEK_THRESHOLD_S) return;
    if (!force && this.now() - this.lastSeekAt < SEEK_COOLDOWN_MS) return;

    this.player.seek(expected);
    this.lastSeekAt = this.now();
  }

  private handleState(state: PlayerState): void {
    const previous = this.lastState;
    this.lastState = state;

    if (state === "playing") {
      if (this.track && this.erroredId !== this.track.id) this.setStatus({ kind: "playing" });
      if (previous === "buffering") this.check(true);
    } else if (state === "paused") {
      this.check(true);
    }
  }

  private handleError(code: number): void {
    if (!this.track) return;
    // 101 e 150: o dono bloqueou a reprodução embutida. Outros: vídeo indisponível.
    this.erroredId = this.track.id;
    this.setStatus({ kind: "error", code });
  }

  private setStatus(status: SyncStatus): void {
    if (status.kind === this.status.kind && status.kind !== "error") return;
    this.status = status;
    this.onStatus(status);
  }

  private clearTrackTimers(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    if (this.tapTimer) clearTimeout(this.tapTimer);
    this.startTimer = null;
    this.tapTimer = null;
  }
}
