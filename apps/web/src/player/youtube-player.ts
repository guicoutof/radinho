// Adapter da YouTube IFrame Player API (seção 9.4 do LLD).
//
// O resto do app só conhece a interface RadioPlayer, o que permite testar o
// motor de sincronia com um player falso.

export type PlayerState = "unstarted" | "playing" | "paused" | "buffering" | "ended" | "cued";

export interface RadioPlayer {
  load(videoId: string, startSeconds: number): void; // loadVideoById (já toca)
  cue(videoId: string): void; // cueVideoById (carrega sem tocar)
  seek(seconds: number): void; // seekTo(seconds, true)
  play(): void;
  stop(): void;
  currentTime(): number;
  state(): PlayerState;
  setVolume(volume: number): void; // 0 a 100
  setMuted(muted: boolean): void;
  onStateChange(cb: (s: PlayerState) => void): () => void;
  onError(cb: (code: number) => void): () => void;
  destroy(): void;
}

// ---------- tipos mínimos da IFrame API ----------

type YTPlayer = {
  loadVideoById(args: { videoId: string; startSeconds?: number }): void;
  cueVideoById(args: { videoId: string; startSeconds?: number }): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  stopVideo(): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
};

type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      width?: string | number;
      height?: string | number;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const STATE_BY_CODE: Record<number, PlayerState> = {
  [-1]: "unstarted",
  0: "ended",
  1: "playing",
  2: "paused",
  3: "buffering",
  5: "cued",
};

// ---------- carregamento da API ----------

const API_URL = "https://www.youtube.com/iframe_api";
let apiPromise: Promise<YTNamespace> | null = null;

/** Carrega o script da IFrame API uma única vez. */
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = API_URL;
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("Não foi possível carregar o player do YouTube."));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

// ---------- criação do player ----------

/**
 * Cria o player dentro de `el` (o elemento é substituído pelo iframe).
 * Resolve quando o player está pronto para receber comandos.
 */
export async function createYouTubePlayer(el: HTMLElement): Promise<RadioPlayer> {
  const YT = await loadYouTubeApi();
  const stateListeners = new Set<(s: PlayerState) => void>();
  const errorListeners = new Set<(code: number) => void>();

  return new Promise<RadioPlayer>((resolve) => {
    const yt: YTPlayer = new YT.Player(el, {
      width: "100%",
      height: "100%",
      // O usuário não pode pausar nem avançar: isso quebraria a sincronia.
      // Volume e mudo ficam na interface do Radinho.
      playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: () => resolve(adapter),
        onStateChange: (e) => {
          const s = STATE_BY_CODE[e.data];
          if (s) for (const cb of stateListeners) cb(s);
        },
        onError: (e) => {
          for (const cb of errorListeners) cb(e.data);
        },
      },
    });

    const adapter: RadioPlayer = {
      load: (videoId, startSeconds) => yt.loadVideoById({ videoId, startSeconds: Math.max(0, startSeconds) }),
      cue: (videoId) => yt.cueVideoById({ videoId }),
      seek: (seconds) => yt.seekTo(Math.max(0, seconds), true),
      play: () => yt.playVideo(),
      stop: () => yt.stopVideo(),
      currentTime: () => yt.getCurrentTime() ?? 0,
      state: () => STATE_BY_CODE[yt.getPlayerState()] ?? "unstarted",
      setVolume: (v) => yt.setVolume(Math.round(Math.min(100, Math.max(0, v)))),
      setMuted: (muted) => (muted ? yt.mute() : yt.unMute()),
      onStateChange: (cb) => {
        stateListeners.add(cb);
        return () => stateListeners.delete(cb);
      },
      onError: (cb) => {
        errorListeners.add(cb);
        return () => errorListeners.delete(cb);
      },
      destroy: () => {
        stateListeners.clear();
        errorListeners.clear();
        yt.destroy();
      },
    };
  });
}
