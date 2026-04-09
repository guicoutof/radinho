"use client";

import { Trash2 } from "lucide-react";
import type { QueueItem } from "@/lib/types";

interface QueueItemProps {
  song: QueueItem;
  onRemove: (songId: number) => void;
}

export function QueueItemComponent({ song, onRemove }: QueueItemProps) {
  return (
    <div className="bg-slate-700 p-3 rounded-lg">
      <div className="flex items-center justify-between">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">{song.title}</p>
          <p className="text-slate-400 text-xs">
            Added by {song.djName || song.djId || "Unknown"}
          </p>
        </div>

        <div className="flex items-center gap-2 ml-2">
          {song.thumbnail && (
            <img
              src={song.thumbnail}
              alt={song.title}
              className="w-10 h-10 rounded object-cover flex-shrink-0"
            />
          )}
          <button
            onClick={() => onRemove(song.id)}
            className="text-red-300 hover:text-red-100 bg-red-500/20 p-1 rounded flex-shrink-0"
            aria-label="Delete song from queue"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
