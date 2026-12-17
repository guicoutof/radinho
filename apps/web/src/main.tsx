import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { NICKNAME_MAX, NicknameSchema, errorMessage } from "@radinho/shared";
import { ApiError, ensureSession } from "./api/http.ts";
import { clock } from "./realtime/clock-sync.ts";
import { WsClient } from "./realtime/ws-client.ts";
import { useRadio } from "./store/radio-store.ts";

// Página provisória para testar o backend pelo navegador. Sem player: o vídeo
// só aparece no passo 6. As telas de verdade seguem a seção 9.7 do LLD.

function useRadioConnection() {
  useEffect(() => {
    const { setMe, setConnection, handleMessage } = useRadio.getState();
    ensureSession().then(
      (s) => setMe({ sessionId: s.sessionId, nickname: s.nickname }),
      () => undefined,
    );
    const client = new WsClient({ onMessage: handleMessage, onState: setConnection });
    client.start();
    return () => client.stop();
  }, []);
}

/** Re-renderiza a cada `ms`, para a barra de progresso andar. */
function useTick(ms: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

function App() {
  useRadioConnection();
  useTick(500);

  const { me, connection, nowPlaying, queue, listeners, skip, rev } = useRadio();
  const { enqueue, removeItem, rename } = useRadio.getState();

  const [nickDraft, setNickDraft] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Algo deu errado.");
    } finally {
      setBusy(false);
    }
  }

  function onRename(e: FormEvent) {
    e.preventDefault();
    if (nickDraft === null) return;
    if (!NicknameSchema.safeParse(nickDraft).success) {
      setError(errorMessage("INVALID_NICKNAME"));
      return;
    }
    void run(async () => {
      await rename(nickDraft);
      setNickDraft(null);
    });
  }

  function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!link.trim()) return;
    void run(async () => {
      await enqueue(link.trim());
      setLink("");
    });
  }

  const elapsed = nowPlaying ? Math.max(0, clock.serverNow() - nowPlaying.startedAt) : 0;

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 560 }}>
      <h1>Radinho</h1>
      <p style={{ color: "#666", fontSize: 13 }}>
        Conexão: {connection} · ouvintes: {listeners} · rev {rev} · offset do relógio{" "}
        {Math.round(clock.getOffset())} ms
      </p>

      {me && (
        <form onSubmit={onRename}>
          Você é <strong>{me.nickname}</strong>.{" "}
          <input
            value={nickDraft ?? me.nickname}
            maxLength={NICKNAME_MAX}
            onChange={(e) => setNickDraft(e.target.value)}
          />{" "}
          <button type="submit" disabled={busy || nickDraft === null || nickDraft.trim() === me.nickname}>
            Trocar apelido
          </button>
        </form>
      )}

      <h2>Tocando agora</h2>
      {connection !== "open" && rev < 0 && <p>Conectando…</p>}
      {rev >= 0 && !nowPlaying && <p>Fila vazia. Adicione uma música.</p>}
      {nowPlaying && (
        <div>
          <p>
            <img src={nowPlaying.thumbUrl} alt="" width={120} style={{ verticalAlign: "middle", marginRight: 8 }} />
            <strong>{nowPlaying.title}</strong>, adicionada por {nowPlaying.addedBy.nickname}
          </p>
          <p>
            {elapsed < 0 || clock.serverNow() < nowPlaying.startedAt
              ? "Começando…"
              : `${formatDuration(Math.min(elapsed, nowPlaying.durationMs))} / ${formatDuration(nowPlaying.durationMs)}`}
            {skip && ` · votos para pular: ${skip.votes}/${skip.required}`}
          </p>
        </div>
      )}

      <form onSubmit={onAdd}>
        <input
          value={link}
          placeholder="Cole um link do YouTube"
          style={{ width: "70%" }}
          onChange={(e) => setLink(e.target.value)}
        />{" "}
        <button type="submit" disabled={busy || !link.trim()}>
          Adicionar
        </button>
      </form>

      {error && (
        <p role="alert" style={{ color: "crimson" }}>
          {error}
        </p>
      )}

      <h2>Fila ({queue.length})</h2>
      <ol>
        {queue.map((item) => (
          <li key={item.id}>
            {item.title} ({formatDuration(item.durationMs)}), por {item.addedBy.nickname}{" "}
            {item.addedBy.sessionId === me?.sessionId && (
              <button type="button" disabled={busy} onClick={() => void run(() => removeItem(item.id))}>
                Remover
              </button>
            )}
          </li>
        ))}
      </ol>
    </main>
  );
}

function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root não encontrado");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
