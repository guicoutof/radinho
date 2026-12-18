import type { z } from "zod";
import type * as S from "./schemas.ts";

export type VideoSummary = z.infer<typeof S.VideoSummarySchema>;
export type QueueItem = z.infer<typeof S.QueueItemSchema>;
export type NowPlaying = z.infer<typeof S.NowPlayingSchema>;
export type Listener = z.infer<typeof S.ListenerSchema>;
export type ChatMessage = z.infer<typeof S.ChatMessageSchema>;
export type SkipState = z.infer<typeof S.SkipStateSchema>;
export type RoomSnapshot = z.infer<typeof S.RoomSnapshotSchema>;

export type RenameBody = z.infer<typeof S.RenameBodySchema>;
export type EnqueueBody = z.infer<typeof S.EnqueueBodySchema>;
export type EnqueuePlaylistBody = z.infer<typeof S.EnqueuePlaylistBodySchema>;
export type EnqueuePlaylistResponse = z.infer<typeof S.EnqueuePlaylistResponseSchema>;
export type ClearMineResponse = z.infer<typeof S.ClearMineResponseSchema>;
export type SkipVoteBody = z.infer<typeof S.SkipVoteBodySchema>;

export type CreateSessionResponse = z.infer<typeof S.CreateSessionResponseSchema>;
export type RenameResponse = z.infer<typeof S.RenameResponseSchema>;
export type SearchResponse = z.infer<typeof S.SearchResponseSchema>;
export type SkipVoteResponse = z.infer<typeof S.SkipVoteResponseSchema>;
export type ErrorResponse = z.infer<typeof S.ErrorResponseSchema>;

export type ServerMessage = z.infer<typeof S.ServerMessageSchema>;
export type ClientMessage = z.infer<typeof S.ClientMessageSchema>;

/** Metadados normalizados de um vídeo (seção 5.4). Uso interno do servidor. */
export type VideoMeta = {
  id: string;
  title: string;
  channel: string;
  thumbUrl: string;
  durationMs: number;
  embeddable: boolean;
  isLive: boolean;
  blockedInBR: boolean;
};
