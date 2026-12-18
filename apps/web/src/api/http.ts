// Cliente da API REST (seção 6 do LLD).
//
// - Envia o token de sessão em `Authorization: Bearer`.
// - Cria a sessão na primeira chamada que precisa dela.
// - Com 401, apaga a sessão salva, cria outra e repete a chamada uma vez.
// - Erros viram ApiError com o `code` da seção 11. O texto para o usuário sai
//   de `errorMessage(code)`.

import {
  ClearMineResponseSchema,
  CreateSessionResponseSchema,
  EnqueuePlaylistResponseSchema,
  ErrorResponseSchema,
  QueueItemSchema,
  RenameResponseSchema,
  RoomSnapshotSchema,
  SearchResponseSchema,
  SkipVoteResponseSchema,
  errorMessage,
  type EnqueuePlaylistResponse,
  type ErrorCode,
  type QueueItem,
  type RoomSnapshot,
  type SearchResponse,
  type SkipVoteResponse,
} from "@radinho/shared";
import { z } from "zod";

const NoContentSchema = z.undefined();
import { clearSession, loadSession, saveNickname, saveSession, type StoredSession } from "../identity/session.ts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK" | "UNKNOWN",
  ) {
    super(code === "NETWORK" || code === "UNKNOWN" ? "Não foi possível falar com o servidor." : errorMessage(code));
    this.name = "ApiError";
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
};

async function send(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    return await fetch(`/api${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? null : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, "NETWORK");
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  const json: unknown = await res.json().catch(() => null);
  const parsed = ErrorResponseSchema.safeParse(json);
  return new ApiError(res.status, parsed.success ? parsed.data.error.code : "UNKNOWN");
}

async function request<S extends z.ZodType>(path: string, schema: S, opts: RequestOptions = {}): Promise<z.infer<S>> {
  let token = opts.auth ? (await ensureSession()).token : null;
  let res = await send(path, opts, token);

  if (res.status === 401 && opts.auth) {
    clearSession();
    token = (await ensureSession()).token;
    res = await send(path, opts, token);
  }

  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as z.infer<S>;
  return schema.parse(await res.json());
}

// ---------- sessão ----------

let creating: Promise<StoredSession> | null = null;

/** Retorna a sessão salva ou cria uma nova. Chamadas simultâneas criam uma só. */
export function ensureSession(): Promise<StoredSession> {
  const stored = loadSession();
  if (stored) return Promise.resolve(stored);

  creating ??= (async () => {
    const res = await send("/sessions", { method: "POST" }, null);
    if (!res.ok) throw await toApiError(res);
    const session = CreateSessionResponseSchema.parse(await res.json());
    saveSession(session);
    return session;
  })().finally(() => {
    creating = null;
  });
  return creating;
}

export async function renameMe(nickname: string): Promise<string> {
  const res = await request("/sessions/me", RenameResponseSchema, { method: "PATCH", body: { nickname }, auth: true });
  saveNickname(res.nickname);
  return res.nickname;
}

// ---------- estado ----------

export function getState(): Promise<RoomSnapshot> {
  return request("/state", RoomSnapshotSchema);
}

// ---------- fila ----------

/** Aceita um link do YouTube ou um ID de vídeo. */
export function enqueue(url: string): Promise<QueueItem> {
  return request("/queue", QueueItemSchema, { method: "POST", body: { url }, auth: true });
}

/** Adiciona as faixas de uma playlist (link `/playlist?list=` ou `/watch?v=…&list=`). */
export function enqueuePlaylist(url: string): Promise<EnqueuePlaylistResponse> {
  return request("/queue/playlist", EnqueuePlaylistResponseSchema, { method: "POST", body: { url }, auth: true });
}

/** Remove todos os itens pendentes da pessoa. Retorna quantos foram removidos. */
export async function clearMine(): Promise<number> {
  const res = await request("/queue/mine", ClearMineResponseSchema, { method: "DELETE", auth: true });
  return res.removed;
}

export async function removeItem(itemId: string): Promise<void> {
  await request(`/queue/${encodeURIComponent(itemId)}`, NoContentSchema, { method: "DELETE", auth: true });
}

// ---------- votação ----------

export function voteSkip(queueItemId: string): Promise<SkipVoteResponse> {
  return request("/skip-votes", SkipVoteResponseSchema, { method: "POST", body: { queueItemId }, auth: true });
}

// ---------- busca ----------

export function search(q: string): Promise<SearchResponse> {
  return request(`/search?q=${encodeURIComponent(q)}`, SearchResponseSchema, { auth: true });
}
