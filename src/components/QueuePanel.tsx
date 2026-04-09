"use client";

import { QueueItemComponent } from "@/components/QueueItem";
import type { QueueItem } from "@/lib/types";

interface QueuePanelProps {
  queue: QueueItem[];
  onRemoveSong: (songId: number) => void;
  onClearQueue: () => void;
}

export function QueuePanel({
  queue,
  onRemoveSong,
  onClearQueue,
}: QueuePanelProps) {
  return (
    <div className="p-4 border-b border-slate-700">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-medium">Song Queue ({queue.length})</h3>
        {queue.length > 0 && (
          <button
            onClick={onClearQueue}
            className="text-xs text-red-300 hover:text-red-100 bg-red-500/20 px-2 py-1 rounded"
          >
            Clear all
          </button>
        )}
      </div>
      <div className="space-y-3 max-h-96 overflow-y-auto">
        {queue.length === 0 ? (
          <div className="text-slate-400 text-sm italic text-center py-4">
            No songs in queue. Search and add some music!
          </div>
        ) : (
          queue.map((song, index) => (
            <QueueItemComponent
              key={index}
              song={song}
              onRemove={onRemoveSong}
            />
          ))
        )}
      </div>
    </div>
  );
}
