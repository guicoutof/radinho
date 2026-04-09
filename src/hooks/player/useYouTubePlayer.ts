"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { YouTubePlayer } from "@/lib/youtube-types";

export function useYouTubePlayer(onStateChange?: (state: number) => void) {
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    function loadPlayer() {
      playerRef.current = new window.YT.Player("yt-player", {
        height: "0",
        width: "0",
        playerVars: {
          playsinline: 1,
        },
        events: {
          onReady: () => setReady(true),
          onStateChange: (event: any) => {
            onStateChange?.(event.data);
          },
        },
      });
    }

    if (!window.YT) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);

      window.onYouTubeIframeAPIReady = () => {
        loadPlayer();
      };
    } else {
      loadPlayer();
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadVideo = useCallback((videoId: string, autoplay = true) => {
    if (playerRef.current?.loadVideoById) {
      playerRef.current.loadVideoById(videoId);
      if (autoplay && playerRef.current?.playVideo) {
        playerRef.current.playVideo();
      }
    }
  }, []);

  const play = useCallback(() => {
    playerRef.current?.playVideo();
  }, []);

  const pause = useCallback(() => {
    playerRef.current?.pauseVideo();
  }, []);

  const stop = useCallback(() => {
    playerRef.current?.stopVideo();
  }, []);

  return {
    playerRef,
    ready,
    loadVideo,
    play,
    pause,
    stop,
  };
}
