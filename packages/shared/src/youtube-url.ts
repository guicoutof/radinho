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
