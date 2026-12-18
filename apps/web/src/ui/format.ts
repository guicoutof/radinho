import { MAX_PENDING_PER_SESSION, PLAYLIST_MAX_TRACKS, type EnqueuePlaylistResponse } from "@radinho/shared";
import { ApiError } from "../api/http.ts";

export function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Texto para o usuário a partir de um erro da API (seção 11 do LLD). */
export function describeError(err: unknown): string {
  return err instanceof ApiError ? err.message : "Algo deu errado. Tente de novo.";
}

/** Cor estável derivada do sessionId, para diferenciar apelidos iguais (seção 7 do HLD). */
export function colorFor(sessionId: string): string {
  let hash = 0;
  for (let i = 0; i < sessionId.length; i++) hash = (hash * 31 + sessionId.charCodeAt(i)) | 0;
  return `hsl(${Math.abs(hash) % 360} 70% 65%)`;
}

/** Resumo de uma playlist adicionada, por exemplo "32 músicas adicionadas, 5 puladas (...)". */
export function describePlaylistResult(res: EnqueuePlaylistResponse): string {
  if (res.added === 0 && res.skipped === 0) return "A playlist está vazia.";
  let text = `${res.added} ${res.added === 1 ? "música adicionada" : "músicas adicionadas"}`;
  if (res.skipped > 0) {
    text += `, ${res.skipped} ${res.skipped === 1 ? "pulada" : "puladas"}`;
    text += res.limitReached
      ? ` (você chegou ao limite de ${MAX_PENDING_PER_SESSION} músicas na fila)`
      : " (já na fila, longas demais ou indisponíveis)";
  }
  text += ".";
  if (res.truncated) text += ` Só as primeiras ${PLAYLIST_MAX_TRACKS} faixas da playlist foram lidas.`;
  return text;
}
