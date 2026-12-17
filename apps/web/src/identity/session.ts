// Identidade anônima guardada no navegador (seção 9.1 do LLD).

import { CreateSessionResponseSchema, type CreateSessionResponse } from "@radinho/shared";

const STORAGE_KEY = "radinho.session";

export type StoredSession = CreateSessionResponse;

export function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = CreateSessionResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    // JSON corrompido ou localStorage indisponível (modo privado, por exemplo).
    return null;
  }
}

export function saveSession(session: StoredSession): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Sem localStorage, a sessão vale só enquanto a aba estiver aberta.
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignora
  }
}

/** Atualiza só o apelido da sessão salva. */
export function saveNickname(nickname: string): void {
  const current = loadSession();
  if (current) saveSession({ ...current, nickname });
}
