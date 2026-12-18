// Limites da seção 4 do LLD.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const MAX_TRACK_DURATION_S = 600;
export const MAX_PENDING_PER_SESSION = 50;
/** Faixas lidas de uma playlist: uma página do playlistItems.list. */
export const PLAYLIST_MAX_TRACKS = 50;
/** Apelidos de ouvintes enviados aos clientes. Acima disso, só o total. */
export const LISTENER_NAMES_MAX = 20;

// Chat.
export const CHAT_MAX_LENGTH = 300;
/** Mensagens que vão no snapshot para quem entra. */
export const CHAT_HISTORY = 50;
/** Mensagens que o cliente guarda na memória enquanto a página está aberta. */
export const CHAT_CLIENT_MAX = 200;
export const CHAT_PER_SESSION_PER_WINDOW = 5;
export const CHAT_WINDOW_MS = 10 * SECOND;
export const CHAT_RETENTION_MS = 7 * DAY;
export const START_DELAY_FROM_IDLE_MS = 2000;
export const START_DELAY_NEXT_MS = 1000;
export const SKIP_RATIO = 0.5;
export const SEARCH_DAILY_BUDGET = 90;
export const SEARCH_PER_SESSION_PER_HOUR = 5;
export const SEARCH_CACHE_TTL_MS = DAY;
export const ENQUEUE_PER_SESSION_PER_MIN = 5;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 24;
export const DRIFT_CHECK_INTERVAL_MS = 2500;
export const DRIFT_SEEK_THRESHOLD_S = 0.4;
export const SEEK_COOLDOWN_MS = 3000;
export const CLOCK_SYNC_INTERVAL_MS = MINUTE;
export const HISTORY_RETENTION_MS = 7 * DAY;

// Seção 8: limite de mensagens do cliente no WebSocket.
export const WS_MAX_MESSAGES_PER_WINDOW = 20;
export const WS_MESSAGE_WINDOW_MS = 10 * SECOND;

// Códigos de fechamento do WebSocket.
/** Mensagens demais (padrão do protocolo: policy violation). */
export const WS_CLOSE_POLICY = 1008;
/** Token inválido ou sessão inexistente. O cliente cria outra sessão e reconecta. */
export const WS_CLOSE_UNAUTHORIZED = 4001;

// Seção 9.2: reconexão do WebSocket.
export const WS_RECONNECT_MIN_MS = 1000;
export const WS_RECONNECT_MAX_MS = 30 * SECOND;
export const WS_RECONNECT_JITTER = 0.2;
