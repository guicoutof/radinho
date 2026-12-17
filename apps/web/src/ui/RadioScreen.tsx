import { useState, type FormEvent } from "react";
import { NICKNAME_MAX, NicknameSchema, errorMessage } from "@radinho/shared";
import { useRadio } from "../store/radio-store.ts";
import { colorFor, describeError, formatDuration } from "./format.ts";
import { NowPlaying } from "./NowPlaying.tsx";

export function RadioScreen() {
  return (
    <main className="radio">
      <header className="radio-header">
        <h1>📻 Radinho</h1>
        <ListenersBadge />
      </header>
      <NowPlaying />
      <VolumeControl />
      <AddTrack />
      <QueueList />
      <NicknameEditor />
    </main>
  );
}

function ListenersBadge() {
  const listeners = useRadio((s) => s.listeners);
  const connection = useRadio((s) => s.connection);
  return (
    <span className="badge" title={connection === "open" ? "Conectado" : "Reconectando…"}>
      <span className={`dot ${connection === "open" ? "on" : "off"}`} /> {listeners}{" "}
      {listeners === 1 ? "ouvinte" : "ouvintes"}
    </span>
  );
}

function VolumeControl() {
  const volume = useRadio((s) => s.volume);
  const muted = useRadio((s) => s.muted);
  const { setVolume, setMuted } = useRadio.getState();
  const silent = muted || volume === 0;

  return (
    <div className="volume">
      <button
        type="button"
        className="icon"
        aria-label={silent ? "Ligar o som" : "Mudo"}
        onClick={() => (volume === 0 ? setVolume(50) : setMuted(!muted))}
      >
        {silent ? "🔇" : "🔊"}
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={silent ? 0 : volume}
        aria-label="Volume"
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </div>
  );
}

function AddTrack() {
  const enqueue = useRadio((s) => s.enqueue);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = link.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      await enqueue(text);
      setLink("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <form className="row" onSubmit={onSubmit}>
        <input
          value={link}
          placeholder="Cole um link do YouTube"
          aria-label="Link do YouTube"
          onChange={(e) => setLink(e.target.value)}
        />
        <button type="submit" className="primary" disabled={busy || !link.trim()}>
          {busy ? "Adicionando…" : "Adicionar"}
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

function QueueList() {
  const queue = useRadio((s) => s.queue);
  const me = useRadio((s) => s.me);
  const removeItem = useRadio((s) => s.removeItem);
  const [error, setError] = useState<string | null>(null);

  async function onRemove(id: string) {
    setError(null);
    try {
      await removeItem(id);
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <section className="card">
      <h2>A seguir ({queue.length})</h2>
      {queue.length === 0 && <p className="muted">Nada na fila.</p>}
      <ol className="queue">
        {queue.map((item) => (
          <li key={item.id}>
            <img src={item.thumbUrl} alt="" width={64} height={36} />
            <div className="queue-text">
              <div className="queue-title" title={item.title}>
                {item.title}
              </div>
              <div className="muted">
                <span style={{ color: colorFor(item.addedBy.sessionId) }}>{item.addedBy.nickname}</span> ·{" "}
                {formatDuration(item.durationMs)}
              </div>
            </div>
            {item.addedBy.sessionId === me?.sessionId && (
              <button type="button" className="icon" aria-label="Remover" onClick={() => void onRemove(item.id)}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

function NicknameEditor() {
  const me = useRadio((s) => s.me);
  const rename = useRadio((s) => s.rename);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!me) return null;
  const value = draft ?? me.nickname;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (draft === null) return;
    if (!NicknameSchema.safeParse(draft).success) {
      setError(errorMessage("INVALID_NICKNAME"));
      return;
    }
    setError(null);
    try {
      await rename(draft);
      setDraft(null);
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <section className="card">
      <form className="row" onSubmit={onSubmit}>
        <span className="muted">Seu apelido</span>
        <input
          value={value}
          maxLength={NICKNAME_MAX}
          aria-label="Apelido"
          style={{ color: colorFor(me.sessionId) }}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={draft === null || draft.trim() === me.nickname}>
          Salvar
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
