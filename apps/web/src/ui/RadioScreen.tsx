import { useEffect, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { NICKNAME_MAX, NicknameSchema, errorMessage } from "@radinho/shared";
import { useRadio } from "../store/radio-store.ts";
import { AddTrack } from "./AddTrack.tsx";
import { Chat } from "./Chat.tsx";
import { colorFor, describeError, formatDuration } from "./format.ts";
import { NowPlaying } from "./NowPlaying.tsx";

/** A partir desta largura o chat vira uma coluna ao lado. Abaixo, fica numa aba. */
const WIDE_QUERY = "(min-width: 960px)";

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

export function RadioScreen() {
  const wide = useMediaQuery(WIDE_QUERY);
  // O player fica sempre na mesma posição da árvore, para não ser recriado
  // quando a largura da janela muda.
  return (
    <main className={wide ? "radio radio-wide" : "radio"}>
      <div className="radio-main">
        <header className="radio-header">
          <h1>📻 Radinho</h1>
          <div className="header-side">
            <ListenersBadge />
            <NicknameEditor />
          </div>
        </header>
        <ListenerNames />
        <NowPlaying />
        <VolumeControl />
        {wide ? (
          <>
            <AddTrack />
            <QueueList />
          </>
        ) : (
          <MobileTabs />
        )}
      </div>
      {wide && (
        <aside className="radio-side">
          <Chat />
        </aside>
      )}
    </main>
  );
}

type Tab = "queue" | "chat";

/** No celular: abas "Fila | Chat", com o número de mensagens novas na aba do chat. */
function MobileTabs() {
  const [tab, setTab] = useState<Tab>("queue");
  const messages = useRadio((s) => s.chat);
  const me = useRadio((s) => s.me);
  const lastId = messages[messages.length - 1]?.id ?? "";
  const [seenId, setSeenId] = useState(lastId);

  // Com o chat aberto, tudo que chega já foi visto.
  useEffect(() => {
    if (tab === "chat") setSeenId(lastId);
  }, [tab, lastId]);

  const unread = tab === "chat" ? 0 : messages.filter((m) => m.id > seenId && m.sessionId !== me?.sessionId).length;

  return (
    <>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>
          Fila
        </button>
        <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>
          Chat
          {unread > 0 && (
            <span className="tab-badge" aria-label={`${unread} mensagens novas`}>
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </div>
      {tab === "queue" ? (
        <>
          <AddTrack />
          <QueueList />
        </>
      ) : (
        <Chat />
      )}
    </>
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

/** Quem está ouvindo: até LISTENER_NAMES_MAX apelidos e "+N" para o resto. */
function ListenerNames() {
  const names = useRadio((s) => s.listenerNames);
  const total = useRadio((s) => s.listeners);
  const me = useRadio((s) => s.me);
  if (names.length === 0) return null;

  // A própria pessoa aparece primeiro.
  const isMe = (sessionId: string) => sessionId === me?.sessionId;
  const ordered = [...names.filter((l) => isMe(l.sessionId)), ...names.filter((l) => !isMe(l.sessionId))];
  const hidden = Math.max(0, total - names.length);

  return (
    <section className="listeners" aria-label="Ouvindo agora">
      <span className="muted">Ouvindo agora:</span>
      <ul>
        {ordered.map((l) => (
          <li key={l.sessionId} className="listener-chip" style={{ color: colorFor(l.sessionId) }} title={l.nickname}>
            {l.nickname}
            {isMe(l.sessionId) && <span className="muted"> (você)</span>}
          </li>
        ))}
        {hidden > 0 && (
          <li className="listener-chip listener-more">
            +{hidden} {hidden === 1 ? "outro" : "outros"}
          </li>
        )}
      </ul>
    </section>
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

function QueueList() {
  const queue = useRadio((s) => s.queue);
  const me = useRadio((s) => s.me);
  const removeItem = useRadio((s) => s.removeItem);
  const clearMine = useRadio((s) => s.clearMine);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const mine = queue.filter((item) => item.addedBy.sessionId === me?.sessionId).length;

  async function onRemove(id: string) {
    setError(null);
    try {
      await removeItem(id);
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function onClearMine() {
    if (mine > 1 && !window.confirm(`Remover as suas ${mine} músicas da fila?`)) return;
    setError(null);
    setClearing(true);
    try {
      await clearMine();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setClearing(false);
    }
  }

  return (
    <section className="card">
      <div className="queue-header">
        <h2>A seguir ({queue.length})</h2>
        {mine > 0 && (
          <button type="button" disabled={clearing} onClick={() => void onClearMine()}>
            {clearing ? "Limpando…" : "Limpar minha lista"}
          </button>
        )}
      </div>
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

/** Apelido no cabeçalho: mostra o nome e vira um campo ao clicar. */
function NicknameEditor() {
  const me = useRadio((s) => s.me);
  const rename = useRadio((s) => s.rename);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!me) return null;
  const color = colorFor(me.sessionId);

  function cancel() {
    setDraft(null);
    setError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (draft === null || saving) return;
    if (draft.trim() === me!.nickname) {
      cancel();
      return;
    }
    if (!NicknameSchema.safeParse(draft).success) {
      setError(errorMessage("INVALID_NICKNAME"));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await rename(draft);
      setDraft(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") cancel();
  }

  if (draft === null) {
    return (
      <button
        type="button"
        className="nickname-chip"
        title="Trocar apelido"
        aria-label={`Seu apelido: ${me.nickname}. Clique para trocar`}
        onClick={() => setDraft(me.nickname)}
      >
        <span className="nickname-name" style={{ color }}>
          {me.nickname}
        </span>{" "}
        <span aria-hidden="true">✎</span>
      </button>
    );
  }

  return (
    <div className="nickname-edit">
      <form className="row" onSubmit={onSubmit}>
        <input
          value={draft}
          maxLength={NICKNAME_MAX}
          aria-label="Apelido"
          autoFocus
          style={{ color }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className="primary" disabled={saving || !draft.trim()}>
          {saving ? "…" : "Salvar"}
        </button>
        <button type="button" className="icon" aria-label="Cancelar" onClick={cancel}>
          ✕
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
