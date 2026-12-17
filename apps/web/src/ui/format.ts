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
