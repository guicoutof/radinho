// Extrai o videoId de um link do YouTube (seção 5.4 do LLD).

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const WATCH_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
const SHORT_HOSTS = new Set(["youtu.be", "www.youtu.be"]);
const PATH_PREFIXES = ["/shorts/", "/embed/"];

export function isVideoId(value: string): boolean {
  return VIDEO_ID.test(value);
}

/** Retorna o videoId, ou null se a entrada não for um link ou ID válido. */
export function extractVideoId(input: string): string | null {
  const text = input.trim();
  if (isVideoId(text)) return text;

  const url = parseUrl(text);
  if (!url) return null;

  const host = url.hostname.toLowerCase();
  let candidate: string | null = null;

  if (SHORT_HOSTS.has(host)) {
    candidate = firstSegment(url.pathname);
  } else if (WATCH_HOSTS.has(host)) {
    if (url.pathname === "/watch") {
      candidate = url.searchParams.get("v");
    } else {
      const prefix = PATH_PREFIXES.find((p) => url.pathname.startsWith(p));
      if (prefix) candidate = firstSegment(url.pathname.slice(prefix.length - 1));
    }
  }

  return candidate !== null && isVideoId(candidate) ? candidate : null;
}

// IDs de playlist: PL… (34), OLAK5uy_… (álbuns, 41), RD… (mixes), UU…, FL… Os curtos LL e WL
// (curtidas e "assistir mais tarde") são privados e ficam de fora.
const PLAYLIST_ID = /^[A-Za-z0-9_-]{12,64}$/;

/** O parâmetro `list` de um link do YouTube, sem validar o formato. */
function listParam(input: string): string | null {
  const url = parseUrl(input.trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!WATCH_HOSTS.has(host) && !SHORT_HOSTS.has(host)) return null;
  return url.searchParams.get("list");
}

/**
 * Retorna o ID da playlist de um link `/playlist?list=…` ou `/watch?v=…&list=…`,
 * ou null. Mixes do YouTube (`list=RD…`) também valem: a API devolve as faixas deles.
 */
export function extractPlaylistId(input: string): string | null {
  const list = listParam(input);
  if (list === null || !PLAYLIST_ID.test(list)) return null;
  return list;
}

/** A entrada é um link do youtube.com ou youtu.be, válido ou não para a fila. */
export function isYouTubeUrl(input: string): boolean {
  const url = parseUrl(input.trim());
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return WATCH_HOSTS.has(host) || SHORT_HOSTS.has(host);
}

function parseUrl(text: string): URL | null {
  if (/\s/.test(text)) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** "/abc/def" -> "abc" */
function firstSegment(pathname: string): string | null {
  const segment = pathname.split("/")[1];
  return segment ? segment : null;
}
