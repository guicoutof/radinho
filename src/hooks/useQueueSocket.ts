"use client";

import { useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";

export interface QueueItem {
  id: number;
  videoId: string;
  title: string;
  thumbnail?: string;
  djId?: number;
  djName?: string;
  dj?: { id: number; name: string };
  createdAt: string | Date;
}

export interface QueueUpdateData {
  queue: QueueItem[];
  currentSong?: QueueItem;
}

export function useQueueSocket() {
  const socketRef = useRef<Socket | null>(null);
  const isConnected = useRef(false);

  useEffect(() => {
    // Connect to Socket.IO server
    socketRef.current = io(process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001", {
      transports: ["websocket", "polling"],
    });

    const socket = socketRef.current;

    socket.on("connect", () => {
      console.log("Connected to Socket.IO server");
      isConnected.current = true;
      socket.emit("join-room", "radinho-room");
    });

    socket.on("disconnect", () => {
      console.log("Disconnected from Socket.IO server");
      isConnected.current = false;
    });

    socket.on("queue:song-added", (song: QueueItem) => {
      console.log("Song added:", song);
      // Handle song added - could trigger queue refetch or direct update
    });

    socket.on("queue:song-removed", (data: { songId: string }) => {
      console.log("Song removed:", data.songId);
      // Handle song removed
    });

    socket.on("song:started", (data: { songId: string; startTime: number }) => {
      console.log("Song started:", data);
      // Handle song started - sync playback
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const emitQueueUpdate = (data: QueueUpdateData) => {
    if (isConnected.current && socketRef.current) {
      socketRef.current.emit("queue:update", data);
    }
  };

  const emitSongAdded = (song: QueueItem) => {
    if (isConnected.current && socketRef.current) {
      socketRef.current.emit("queue:add", song);
    }
  };

  const emitSongRemoved = (songId: string) => {
    if (isConnected.current && socketRef.current) {
      socketRef.current.emit("queue:remove", { songId });
    }
  };

  const emitSongStarted = (songId: string, startTime: number) => {
    if (isConnected.current && socketRef.current) {
      socketRef.current.emit("song:started", { songId, startTime });
    }
  };

  const onQueueUpdated = (callback: (data: QueueUpdateData) => void) => {
    if (socketRef.current) {
      socketRef.current.on("queue:updated", callback);
    }
  };

  const onSongAdded = (callback: (song: QueueItem) => void) => {
    if (socketRef.current) {
      socketRef.current.on("queue:song-added", callback);
    }
  };

  const onSongRemoved = (callback: (data: { songId: string }) => void) => {
    if (socketRef.current) {
      socketRef.current.on("queue:song-removed", callback);
    }
  };

  const onSongStarted = (callback: (data: { songId: string; startTime: number }) => void) => {
    if (socketRef.current) {
      socketRef.current.on("song:started", callback);
    }
  };

  const onListenersUpdated = (callback: (data: { count: number }) => void) => {
    if (socketRef.current) {
      socketRef.current.on("listeners:updated", callback);
    }
  };

  return {
    emitQueueUpdate,
    emitSongAdded,
    emitSongRemoved,
    emitSongStarted,
    onQueueUpdated,
    onSongAdded,
    onSongRemoved,
    onSongStarted,
    onListenersUpdated,
  };
}