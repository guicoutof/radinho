"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import type { QueueItem } from "@/lib/types";

export function useQueueManagement() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const queueRef = useRef<QueueItem[]>([]);

  // Keep ref in sync with state
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const fetchQueue = useCallback(async () => {
    try {
      const response = await fetch("/api/songs");
      if (response.ok) {
        const json = await response.json();
        const data = json.data ?? json;
        const queueData = Array.isArray(data) ? data : [data];
        setQueue(
          queueData.map((item: any) => ({
            ...item,
            djName: item.dj?.name || item.djName || String(item.djId),
          }))
        );
      }
    } catch (error) {
      console.error("Failed to fetch queue:", error);
    }
  }, []);

  const addToQueue = useCallback(
    async (videoId: string, title: string, thumbnail?: string, djName?: string) => {
      try {
        const response = await fetch("/api/songs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId,
            title,
            thumbnail: thumbnail || null,
            djName: djName || "Anonymous",
          }),
        });

        if (response.ok) {
          const json = await response.json();
          const newSong = json.data ?? json;
          setQueue((prev) => [
            ...prev,
            {
              ...newSong,
              djName: newSong.dj?.name || djName || "Anonymous",
            },
          ]);
          return newSong;
        }
      } catch (error) {
        console.error("Failed to add song to queue:", error);
      }
    },
    []
  );

  const removeFromQueue = useCallback(async (songId: number) => {
    try {
      const response = await fetch(`/api/songs/${songId}`, {
        method: "DELETE",
      });

      if (response.ok) {
        setQueue((prev) => prev.filter((song) => song.id !== songId));
        return true;
      }
    } catch (error) {
      console.error("Error removing song from queue:", error);
    }
    return false;
  }, []);

  const clearQueue = useCallback(async () => {
    try {
      await Promise.all(
        queueRef.current.map((song) =>
          fetch(`/api/songs/${song.id}`, {
            method: "DELETE",
          })
        )
      );

      setQueue([]);
      return true;
    } catch (error) {
      console.error("Failed to clear queue:", error);
    }
    return false;
  }, []);

  return {
    queue,
    setQueue,
    fetchQueue,
    addToQueue,
    removeFromQueue,
    clearQueue,
  };
}
