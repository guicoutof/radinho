// Regras de validação de um vídeo que não dependem da sala (seção 5.5 do LLD).

import { MAX_TRACK_DURATION_S, type ErrorCode, type VideoMeta } from "@radinho/shared";

/** Retorna o primeiro erro, na ordem do LLD, ou null se o vídeo pode entrar na fila. */
export function validateVideo(video: VideoMeta | undefined): ErrorCode | null {
  if (!video) return "VIDEO_NOT_FOUND";
  if (!video.embeddable) return "NOT_EMBEDDABLE";
  // Duração zero acontece em transmissões e estreias que o YouTube não marca
  // como ao vivo. Sem duração, não há como agendar o fim da faixa.
  if (video.isLive || video.durationMs <= 0) return "LIVE_NOT_ALLOWED";
  if (video.blockedInBR) return "REGION_BLOCKED";
  if (video.durationMs > MAX_TRACK_DURATION_S * 1000) return "TOO_LONG";
  return null;
}
