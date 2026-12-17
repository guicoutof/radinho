import { useEffect, useState } from "react";
import { clock } from "../realtime/clock-sync.ts";
import type { SyncStatus } from "../player/sync-engine.ts";
import { useRadio } from "../store/radio-store.ts";
import { PlayerView } from "./PlayerView.tsx";
import { SkipButton } from "./SkipButton.tsx";
import { formatDuration } from "./format.ts";

export function NowPlaying() {
  const nowPlaying = useRadio((s) => s.nowPlaying);
  const status = useRadio((s) => s.playerStatus);

  return (
    <section className="card now-playing">
      <PlayerView />
      {nowPlaying ? (
        <div className="np-info">
          <div className="np-title" title={nowPlaying.title}>
            {nowPlaying.title}
          </div>
          <div className="muted">
            {nowPlaying.channel} · adicionada por {nowPlaying.addedBy.nickname}
          </div>
          <Progress startedAt={nowPlaying.startedAt} durationMs={nowPlaying.durationMs} />
          <SkipButton />
          <StatusLine status={status} />
        </div>
      ) : (
        <div className="np-info">
          <div className="np-title">Fila vazia</div>
          <div className="muted">Adicione uma música e ela começa na hora.</div>
        </div>
      )}
    </section>
  );
}

function Progress({ startedAt, durationMs }: { startedAt: number; durationMs: number }) {
  const [now, setNow] = useState(() => clock.serverNow());
  useEffect(() => {
    const t = setInterval(() => setNow(clock.serverNow()), 500);
    return () => clearInterval(t);
  }, []);

  const elapsed = Math.min(durationMs, Math.max(0, now - startedAt));
  const starting = now < startedAt;
  return (
    <div className="progress">
      <div className="progress-bar">
        <div className="progress-fill" style={{ width: `${(elapsed / durationMs) * 100}%` }} />
      </div>
      <div className="progress-time muted">
        {starting ? "começando…" : formatDuration(elapsed)} <span>{formatDuration(durationMs)}</span>
      </div>
    </div>
  );
}

function StatusLine({ status }: { status: SyncStatus }) {
  if (status.kind === "needs_tap") {
    return <p className="notice">O navegador bloqueou o som. Toque no vídeo para começar.</p>;
  }
  if (status.kind === "error") {
    const text =
      status.code === 101 || status.code === 150
        ? "O dono desse vídeo não permite tocá-lo fora do YouTube. Voltamos na próxima música."
        : status.code === -1
          ? "Não foi possível carregar o player do YouTube. Recarregue a página."
          : "Esse vídeo não carregou aqui. Voltamos na próxima música.";
    return <p className="notice">{text}</p>;
  }
  return null;
}
