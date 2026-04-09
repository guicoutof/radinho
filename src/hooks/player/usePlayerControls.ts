"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import type { YouTubePlayer } from "@/lib/youtube-types";

export function usePlayerControls(playerRef: React.RefObject<YouTubePlayer | null>) {
  const [volume, setVolume] = useState(33);
  const [isMuted, setIsMuted] = useState(false);
  const [previousVolume, setPreviousVolume] = useState(33);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const changeVolume = useCallback((newVolume: number) => {
    let vol = newVolume;
    if (vol < 0) vol = 0;
    if (vol > 100) vol = 100;
    setVolume(vol);
    if (playerRef.current) {
      playerRef.current.setVolume(vol);
    }
    if (isMuted) setIsMuted(false);
  }, [isMuted, playerRef]);

  const toggleMute = useCallback(() => {
    if (isMuted) {
      // Unmute
      setVolume(previousVolume);
      setIsMuted(false);
      if (playerRef.current) {
        playerRef.current.setVolume(previousVolume);
      }
    } else {
      // Mute
      setPreviousVolume(volume);
      setVolume(0);
      setIsMuted(true);
      if (playerRef.current) {
        playerRef.current.setVolume(0);
      }
    }
  }, [isMuted, previousVolume, volume, playerRef]);

  // Update progress every 100ms
  useEffect(() => {
    const interval = setInterval(() => {
      if (playerRef.current?.getCurrentTime && playerRef.current?.getDuration) {
        const current = playerRef.current.getCurrentTime();
        const total = playerRef.current.getDuration();

        setCurrentTime(current);
        setDuration(total);

        if (total > 0) {
          setProgress((current / total) * 100);
        }
      }
    }, 100);

    return () => clearInterval(interval);
  }, [playerRef]);

  const seekTo = useCallback((time: number) => {
    if (playerRef.current?.seekTo) {
      playerRef.current.seekTo(time, true);
      setCurrentTime(time);
    }
  }, [playerRef]);

  const formatTime = (sec: number) => {
    if (!sec || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" + s : s}`;
  };

  return {
    volume,
    isMuted,
    currentTime,
    duration,
    progress,
    changeVolume,
    toggleMute,
    seekTo,
    formatTime,
  };
}
