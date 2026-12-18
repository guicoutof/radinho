// Schemas Zod compartilhados: REST (seção 6) e WebSocket (seção 8) do LLD.

import { z } from "zod";
import { CHAT_MAX_LENGTH, NICKNAME_MAX, NICKNAME_MIN } from "./constants.ts";
import { ERROR_CODES } from "./errors.ts";
import { isVideoId } from "./youtube-url.ts";

// ---------- básicos ----------

export const NicknameSchema = z
  .string()
  .trim()
  .min(NICKNAME_MIN)
  .max(NICKNAME_MAX)
  .regex(/^[\p{L}\p{N} _-]+$/u);

export const VideoIdSchema = z.string().refine(isVideoId, "videoId inválido");

const EpochMs = z.number().int().nonnegative();

// ---------- tipos públicos (seção 6.1) ----------

export const VideoSummarySchema = z.object({
  videoId: VideoIdSchema,
  title: z.string(),
  channel: z.string(),
  thumbUrl: z.string(),
  durationMs: z.number().int().positive(),
});

export const QueueItemSchema = VideoSummarySchema.extend({
  id: z.string(),
  addedBy: z.object({ sessionId: z.string(), nickname: z.string() }),
  enqueuedAt: EpochMs,
});

export const NowPlayingSchema = QueueItemSchema.extend({
  startedAt: EpochMs,
});

export const SkipStateSchema = z.object({
  votes: z.number().int().nonnegative(),
  required: z.number().int().positive(),
});

/** Um ouvinte conectado: sessão e apelido atual. */
export const ListenerSchema = z.object({ sessionId: z.string(), nickname: z.string() });

export const ChatMessageSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  /** Apelido no momento do envio. */
  nickname: z.string(),
  text: z.string(),
  sentAt: EpochMs,
});

export const RoomSnapshotSchema = z.object({
  rev: z.number().int().nonnegative(),
  serverTime: EpochMs,
  nowPlaying: NowPlayingSchema.nullable(),
  queue: z.array(QueueItemSchema),
  skip: SkipStateSchema.nullable(),
  listeners: z.number().int().nonnegative(),
  /** Até LISTENER_NAMES_MAX ouvintes, na ordem em que entraram. */
  listenerNames: z.array(ListenerSchema),
  /** As últimas CHAT_HISTORY mensagens, da mais antiga para a mais nova. */
  chat: z.array(ChatMessageSchema),
});

// ---------- REST: corpos de requisição ----------

export const RenameBodySchema = z.object({
  nickname: NicknameSchema,
});

export const EnqueueBodySchema = z.union([
  z.object({ url: z.string().min(1).max(2048) }),
  z.object({ videoId: VideoIdSchema }),
]);

export const EnqueuePlaylistBodySchema = z.object({ url: z.string().min(1).max(2048) });

/** Texto do chat: espaços e quebras de linha viram um espaço só. */
export const ChatTextSchema = z
  .string()
  .max(CHAT_MAX_LENGTH * 4)
  .transform((t) => t.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1).max(CHAT_MAX_LENGTH));

export const SkipVoteBodySchema = z.object({
  queueItemId: z.string().min(1),
});

export const SearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
});

// ---------- REST: respostas ----------

export const CreateSessionResponseSchema = z.object({
  token: z.string(),
  sessionId: z.string(),
  nickname: z.string(),
});

export const RenameResponseSchema = z.object({ nickname: z.string() });

export const SearchResponseSchema = z.object({
  results: z.array(VideoSummarySchema),
  remainingToday: z.number().int().nonnegative(),
});

export const EnqueuePlaylistResponseSchema = z.object({
  /** Faixas que entraram na fila. */
  added: z.number().int().nonnegative(),
  /** Faixas recusadas pelas regras (duração, duplicada, indisponível, limite...). */
  skipped: z.number().int().nonnegative(),
  /** Parte das faixas ficou de fora porque a pessoa chegou ao limite de pendentes. */
  limitReached: z.boolean(),
  /** A playlist tem mais faixas do que as lidas (PLAYLIST_MAX_TRACKS). */
  truncated: z.boolean(),
});

export const ClearMineResponseSchema = z.object({ removed: z.number().int().nonnegative() });

export const SkipVoteResponseSchema = z.object({
  skipped: z.boolean(),
  votes: z.number().int().nonnegative(),
  required: z.number().int().positive(),
});

export const ErrorResponseSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), message: z.string() }),
});

// ---------- WebSocket ----------

const msg = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z.object({ type: z.literal(type), data });

export const ServerMessageSchema = z.discriminatedUnion("type", [
  msg("state.snapshot", RoomSnapshotSchema),
  msg(
    "now_playing.changed",
    z.object({
      rev: z.number().int(),
      nowPlaying: NowPlayingSchema.nullable(),
      reason: z.enum(["ended", "skipped", "started"]),
    }),
  ),
  msg("queue.updated", z.object({ rev: z.number().int(), queue: z.array(QueueItemSchema) })),
  msg(
    "skip.votes_updated",
    z.object({
      rev: z.number().int(),
      queueItemId: z.string(),
      votes: z.number().int().nonnegative(),
      required: z.number().int().positive(),
    }),
  ),
  msg(
    "presence.count",
    z.object({ listeners: z.number().int().nonnegative(), listenerNames: z.array(ListenerSchema) }),
  ),
  msg("user.nickname_changed", z.object({ sessionId: z.string(), nickname: z.string() })),
  msg("chat.message", ChatMessageSchema),
  msg("chat.error", z.object({ code: z.enum(["INVALID_CHAT_MESSAGE", "RATE_LIMITED"]) })),
  msg("time.pong", z.object({ t0: z.number(), serverTime: EpochMs })),
]);

export const ClientMessageSchema = z.discriminatedUnion("type", [
  msg("time.ping", z.object({ t0: z.number() })),
  // O texto é validado pelo Room com ChatTextSchema, para responder chat.error.
  msg("chat.send", z.object({ text: z.string() })),
]);
