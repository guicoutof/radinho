// Player do YouTube ligado ao motor de sincronia.
//
// O player fica sempre visível (termos do YouTube) e nada é colocado por cima
// dele. Se alguém pausar pelo próprio vídeo, o motor retoma a reprodução.

import { useEffect, useRef } from "react";
import { clock } from "../realtime/clock-sync.ts";
import { SyncEngine } from "../player/sync-engine.ts";
import { createYouTubePlayer, type RadioPlayer } from "../player/youtube-player.ts";
import { useRadio } from "../store/radio-store.ts";

export function PlayerView() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // A IFrame API troca o elemento pelo iframe. Um elemento novo a cada
    // montagem evita brigar com o React (e com o StrictMode, que monta duas vezes).
    const mount = document.createElement("div");
    container.appendChild(mount);

    let cancelled = false;
    let player: RadioPlayer | null = null;
    let engine: SyncEngine | null = null;
    const cleanups: (() => void)[] = [];

    createYouTubePlayer(mount).then(
      (p) => {
        if (cancelled) {
          p.destroy();
          return;
        }
        player = p;
        const store = useRadio.getState();

        engine = new SyncEngine({
          player: p,
          serverNow: () => clock.serverNow(),
          onStatus: (s) => useRadio.getState().setPlayerStatus(s),
        });
        engine.start();

        // Volume e mudo.
        const applyVolume = (s: { volume: number; muted: boolean }) => {
          p.setVolume(s.volume);
          p.setMuted(s.muted || s.volume === 0);
        };
        applyVolume(store);

        // Faixa atual.
        const toTrack = (np: typeof store.nowPlaying) =>
          np ? { id: np.id, videoId: np.videoId, startedAt: np.startedAt, durationMs: np.durationMs } : null;
        engine.setTrack(toTrack(store.nowPlaying));

        cleanups.push(
          useRadio.subscribe((s, prev) => {
            if (s.nowPlaying !== prev.nowPlaying) engine?.setTrack(toTrack(s.nowPlaying));
            if (s.volume !== prev.volume || s.muted !== prev.muted) applyVolume(s);
          }),
        );

        // Volta de tela bloqueada ou de outra aba.
        const onVisibility = () => {
          if (document.visibilityState === "visible") engine?.nudge();
        };
        document.addEventListener("visibilitychange", onVisibility);
        cleanups.push(() => document.removeEventListener("visibilitychange", onVisibility));
      },
      () => useRadio.getState().setPlayerStatus({ kind: "error", code: -1 }),
    );

    return () => {
      cancelled = true;
      for (const c of cleanups.splice(0)) c();
      engine?.stop();
      player?.destroy();
      container.replaceChildren();
    };
  }, []);

  return <div ref={containerRef} className="player" />;
}
