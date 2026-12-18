// Tabela de erros da seção 11 do LLD.
import { CHAT_MAX_LENGTH, MAX_PENDING_PER_SESSION } from "./constants.ts";


export const ERRORS = {
  UNAUTHORIZED: { status: 401, message: "Sessão inválida." },
  INVALID_NICKNAME: { status: 400, message: "Use de 2 a 24 letras, números, espaço, - ou _." },
  INVALID_URL: { status: 400, message: "Esse link não parece ser do YouTube." },
  VIDEO_NOT_FOUND: { status: 404, message: "Vídeo não encontrado." },
  PLAYLIST_NOT_FOUND: { status: 404, message: "Playlist não encontrada. Ela precisa ser pública ou não listada." },
  NOT_EMBEDDABLE: { status: 422, message: "O dono desse vídeo não permite tocá-lo fora do YouTube." },
  LIVE_NOT_ALLOWED: { status: 422, message: "Transmissões ao vivo não podem entrar na fila." },
  REGION_BLOCKED: { status: 422, message: "Esse vídeo não está disponível no Brasil." },
  TOO_LONG: { status: 422, message: "Músicas de até 10 minutos." },
  DUPLICATE_IN_QUEUE: { status: 422, message: "Essa música já está na fila." },
  QUEUE_LIMIT_REACHED: { status: 422, message: `Você já tem ${MAX_PENDING_PER_SESSION} músicas na fila.` },
  INVALID_CHAT_MESSAGE: { status: 400, message: `Escreva de 1 a ${CHAT_MAX_LENGTH} caracteres.` },
  RATE_LIMITED: { status: 429, message: "Calma, tente de novo em instantes." },
  SEARCH_QUOTA_EXHAUSTED: { status: 503, message: "A busca de hoje acabou. Cole o link do YouTube." },
  NOT_PENDING: { status: 409, message: "Essa música já começou a tocar." },
  NOT_CURRENT_TRACK: { status: 409, message: "Essa música já acabou." },
  ALREADY_VOTED: { status: 409, message: "Você já votou para pular." },
  NOT_LISTENING: { status: 403, message: "Entre na rádio para votar." },
  FORBIDDEN: { status: 403, message: "Você só pode remover suas músicas." },
  NOT_FOUND: { status: 404, message: "Item não encontrado." },
  BAD_REQUEST: { status: 400, message: "Requisição inválida." },
  YOUTUBE_UNAVAILABLE: { status: 502, message: "O YouTube não respondeu. Tente de novo." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERRORS;

export const ERROR_CODES = Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]];

export function errorStatus(code: ErrorCode): number {
  return ERRORS[code].status;
}

export function errorMessage(code: ErrorCode): string {
  return ERRORS[code].message;
}
