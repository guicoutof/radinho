// Campo único para adicionar música (seção 9.7 do LLD).
//
// - Link do YouTube (ou ID): adiciona direto, sem gastar cota de busca.
// - Link de playlist (`/playlist?list=` ou `/watch?v=…&list=`): adiciona as
//   faixas da playlist e mostra um resumo.
// - Outro link do YouTube (canal, perfil...): mostra o erro sem buscar.
// - Qualquer outro texto: busca e mostra os resultados numa lista suspensa,
//   com miniatura, título, canal e duração (como na primeira versão).

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  errorMessage,
  extractPlaylistId,
  extractVideoId,
  isYouTubeUrl,
  type VideoSummary,
} from "@radinho/shared";
import * as api from "../api/http.ts";
import { useRadio } from "../store/radio-store.ts";
import { describeError, describePlaylistResult, formatDuration } from "./format.ts";

type InputKind = "empty" | "playlist" | "video" | "bad-link" | "search";

function kindOf(text: string): InputKind {
  const value = text.trim();
  if (!value) return "empty";
  if (extractPlaylistId(value)) return "playlist";
  if (extractVideoId(value)) return "video";
  if (isYouTubeUrl(value)) return "bad-link";
  return "search";
}

const BUTTON_LABEL: Record<InputKind, string> = {
  empty: "Adicionar",
  playlist: "Adicionar playlist",
  video: "Adicionar",
  "bad-link": "Adicionar",
  search: "Buscar",
};

export function AddTrack() {
  const enqueue = useRadio((s) => s.enqueue);
  const enqueuePlaylist = useRadio((s) => s.enqueuePlaylist);
  const nowPlaying = useRadio((s) => s.nowPlaying);
  const queue = useRadio((s) => s.queue);

  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<VideoSummary[] | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  const kind = kindOf(text);
  const open = results !== null;

  // Fecha a lista ao clicar fora.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setResults(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function statusOf(videoId: string): string | null {
    if (nowPlaying?.videoId === videoId) return "Tocando";
    if (queue.some((q) => q.videoId === videoId)) return "Na fila";
    return null;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setError(null);
    setNotice(null);
    if (kind === "bad-link") {
      setError(errorMessage("INVALID_URL"));
      return;
    }
    setBusy(true);
    try {
      if (kind === "playlist") {
        const res = await enqueuePlaylist(value);
        setNotice(describePlaylistResult(res));
        setText("");
        setResults(null);
      } else if (kind === "video") {
        await enqueue(value);
        setText("");
        setResults(null);
      } else {
        const res = await api.search(value);
        setResults(res.results);
        setRemaining(res.remainingToday);
        setActive(0);
      }
    } catch (err) {
      setError(describeError(err));
      setResults(null);
    } finally {
      setBusy(false);
    }
  }

  async function pick(video: VideoSummary) {
    if (adding || statusOf(video.videoId)) return;
    setAdding(video.videoId);
    setError(null);
    setNotice(null);
    try {
      await enqueue(video.videoId);
      setResults(null);
      setText("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setAdding(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!results || results.length === 0) return;
    if (e.key === "Escape") {
      setResults(null);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter" && !e.shiftKey) {
      const chosen = results[active];
      if (chosen) {
        e.preventDefault();
        void pick(chosen);
      }
    }
  }

  return (
    <section className="card">
      <div className="search-box" ref={boxRef}>
        <form className="row" onSubmit={onSubmit}>
          <input
            value={text}
            placeholder="Cole um link do YouTube (vídeo ou playlist) ou busque uma música"
            aria-label="Link do YouTube ou busca"
            aria-expanded={open}
            aria-controls="search-results"
            onChange={(e) => {
              setText(e.target.value);
              if (results) setResults(null);
            }}
            onKeyDown={onKeyDown}
          />
          <button type="submit" className="primary" disabled={busy || !text.trim()}>
            {busy ? "…" : BUTTON_LABEL[kind]}
          </button>
        </form>

        {open && (
          <div className="search-results" id="search-results" role="listbox">
            {results.length === 0 ? (
              <div className="search-empty muted">Nenhum vídeo que possa tocar aqui. Tente outro termo.</div>
            ) : (
              results.map((r, i) => {
                const status = statusOf(r.videoId);
                return (
                  <button
                    type="button"
                    key={r.videoId}
                    role="option"
                    aria-selected={i === active}
                    className={`search-result${i === active ? " active" : ""}`}
                    disabled={status !== null || adding !== null}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => void pick(r)}
                  >
                    <img src={r.thumbUrl} alt="" width={64} height={36} />
                    <span className="search-text">
                      <span className="search-title">{r.title}</span>
                      <span className="muted">
                        {r.channel} · {formatDuration(r.durationMs)}
                      </span>
                    </span>
                    <span className="search-tag">
                      {adding === r.videoId ? "Adicionando…" : (status ?? "Adicionar")}
                    </span>
                  </button>
                );
              })
            )}
            {remaining !== null && (
              <div className="search-footer muted">
                {remaining} {remaining === 1 ? "busca restante" : "buscas restantes"} hoje para toda a rádio
              </div>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="muted">
          {notice}
        </p>
      )}
    </section>
  );
}
