"use client";

import { useEffect, useState } from "react";
import { NicknameModal } from "@/components/NicknameModal";
import { RoomHeader } from "@/components/RoomHeader";
import { PlayerControls } from "@/components/PlayerControls";
import { ProgressBar } from "@/components/ProgressBar";
import { QueuePanel } from "@/components/QueuePanel";
import { SearchPanel } from "@/components/SearchPanel";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import { useQueueManagement } from "@/hooks/useQueueManagement";
import { useSearch } from "@/hooks/useSearch";
import { usePlayerControls } from "@/hooks/usePlayerControls";
import { useYouTubePlayer } from "@/hooks/useYouTubePlayer";
import type { SearchResult, QueueItem } from "@/lib/types";

export function RoomContainer() {
  const [nickname, setNickname] = useState("");
  const [tempNickname, setTempNickname] = useState("");
  const [listenersOnline, setListenersOnline] = useState(1);

  // Manage YouTube player
  const { playerRef, ready, loadVideo, play, pause, stop } = useYouTubePlayer(
    (state) => {
      if (state === 0) {
        // Video ended
        handleSongEnded();
      }
    }
  );

  // Manage player controls
  const playerControls = usePlayerControls(playerRef);

  // Manage queue
  const {
    queue,
    setQueue,
    fetchQueue,
    addToQueue,
    removeFromQueue,
    clearQueue,
  } = useQueueManagement();

  // Manage search
  const {
    searchQuery,
    setSearchQuery,
    searchResults,
    showSearchResults,
    setShowSearchResults,
    handleSearch,
  } = useSearch();

  // Manage current playing state
  const [videoId, setVideoId] = useState("dQw4w9WgXcQ");
  const [title, setTitle] = useState("No song playing");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPlayingId, setCurrentPlayingId] = useState<number | null>(null);

  // WebSocket integration
  const {
    emitQueueUpdate,
    emitSongAdded,
    emitSongRemoved,
    emitSongStarted,
    onSongStarted,
    onQueueUpdated,
    onSongAdded,
    onSongRemoved,
    onListenersUpdated,
  } = useQueueSocket();

  // Setup socket listeners
  useEffect(() => {
    onQueueUpdated((data) => {
      setQueue(data.queue);
    });

    onSongAdded((song) => {
      setQueue((prev) => {
        if (prev.find((item) => item.id === song.id)) return prev;
        return [...prev, song];
      });
    });

    onSongRemoved(({ songId }) => {
      setQueue((prev) =>
        prev.filter((item) => item.id.toString() !== songId.toString())
      );
    });

    onSongStarted((data) => {
      const { songId, startTime } = data;
      const song = queue.find((s) => s.id.toString() === songId);
      if (song && song.id.toString() !== String(currentPlayingId)) {
        playSong(song, false);
        const elapsed = (Date.now() - startTime) / 1000;
        setTimeout(() => {
          playerControls.seekTo(elapsed);
        }, 1000);
      }
    });

    onListenersUpdated((data) => {
      setListenersOnline(data.count);
    });
  }, []);

  // Load nickname from localStorage
  useEffect(() => {
    const stored = localStorage.getItem("radinho-nickname");
    if (stored) {
      setNickname(stored);
    }
  }, []);

  // Fetch queue when user joins
  useEffect(() => {
    if (nickname) {
      fetchQueue();
    }
  }, [nickname, fetchQueue]);

  // Auto-play first song when queue changes
  useEffect(() => {
    if (queue.length > 0 && queue[0].id !== currentPlayingId) {
      playSong(queue[0]);
    }
    if (queue.length === 0) {
      setTitle("No song playing");
      setVideoId("dQw4w9WgXcQ");
      setCurrentPlayingId(null);
      setIsPlaying(false);
    }
  }, [queue]);

  // Update player volume when ready
  useEffect(() => {
    if (ready && playerRef.current) {
      playerRef.current.setVolume(playerControls.volume);
    }
  }, [ready, playerControls.volume]);

  // Load and play video when videoId changes
  useEffect(() => {
    if (ready && videoId) {
      loadVideo(videoId, true);
    }
  }, [ready, videoId, loadVideo]);

  const joinRoom = () => {
    const cleaned = tempNickname.trim();
    if (!cleaned) return;
    localStorage.setItem("radinho-nickname", cleaned);
    setNickname(cleaned);
  };

  const playSong = (song: QueueItem, emit = true) => {
    setVideoId(song.videoId);
    setTitle(song.title);
    setCurrentPlayingId(song.id);
    setIsPlaying(true);
    if (emit) {
      emitSongStarted(song.id.toString(), Date.now());
    }
  };

  const handleSongEnded = async () => {
    if (currentPlayingId !== null) {
      await removeFromQueue(currentPlayingId);
    }
  };

  const handleAddToQueue = async (result: SearchResult) => {
    const newSong = await addToQueue(
      result.videoId,
      result.title,
      result.thumbnail.url,
      nickname || "Anonymous"
    );

    if (newSong) {
      setQueue((prev) => [
        ...prev,
        {
          ...newSong,
          djName: newSong.dj?.name || nickname || "Anonymous",
        },
      ]);

      // Emit to other users
      const updated = queue.length > 0 ? [...queue, newSong] : [newSong];
      emitQueueUpdate({ queue: updated });
      emitSongAdded({
        id: newSong.id,
        title: newSong.title,
        thumbnail: newSong.thumbnail,
        videoId: newSong.videoId,
        djName: newSong.dj?.name || nickname || "Anonymous",
        dj: newSong.dj,
        createdAt: newSong.createdAt,
      });
    }
  };

  const handleRemoveFromQueue = async (songId: number) => {
    await removeFromQueue(songId);
    setQueue((prev) => {
      const updated = prev.filter((song) => song.id !== songId);
      emitQueueUpdate({ queue: updated });
      return updated;
    });
    emitSongRemoved(songId.toString());
  };

  const handleClearQueue = async () => {
    await clearQueue();
    emitQueueUpdate({ queue: [] });
  };

  if (!nickname) {
    return (
      <NicknameModal
        tempNickname={tempNickname}
        onTempNicknameChange={setTempNickname}
        onJoin={joinRoom}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 text-white">
      <div id="yt-player"></div>

      <RoomHeader listenersOnline={listenersOnline} />

      <div className="flex h-[calc(100vh-80px)]">
        {/* Main Content */}
        <div className="flex-1 p-6">
          {/* Sync Playback Button */}
          <div className="flex justify-center items-center space-x-4 mb-8">
            <button
              onClick={() => {
                if (queue.length > 0 && queue[0]) {
                  playSong(queue[0]);
                }
              }}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-semibold"
            >
              Sync Playback
            </button>
            <span className="text-slate-400">
              Use this button to force synchronization across listeners.
            </span>
          </div>

          {/* Now Playing */}
          <div className="bg-slate-800 rounded-lg p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2">
                <span className="text-sm text-slate-300">▶</span>
                <span className="font-medium">Now Playing</span>
              </div>

              <PlayerControls
                volume={playerControls.volume}
                isMuted={playerControls.isMuted}
                onVolumeChange={playerControls.changeVolume}
                onMuteToggle={playerControls.toggleMute}
              />

              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-1">
                  <span className="text-yellow-400">🔥</span>
                  <span className="text-sm">0</span>
                </div>
                <div className="flex items-center space-x-1">
                  <span className="text-purple-400">⚡</span>
                  <span className="text-sm">0</span>
                </div>
                <button
                  onClick={() => {
                    let nextSong: QueueItem | undefined;
                    for (const song of queue) {
                      if (song.id !== currentPlayingId) {
                        nextSong = song;
                        break;
                      }
                    }
                    if (nextSong) playSong(nextSong);
                  }}
                  className="px-3 py-1 rounded-md bg-blue-500 text-white text-xs hover:bg-blue-400"
                >
                  Next Track
                </button>
              </div>
            </div>

            <div className="text-center mb-4">
              <h3 className="text-lg font-medium mb-1">{title}</h3>
            </div>

            <ProgressBar
              progress={playerControls.progress}
              currentTime={playerControls.currentTime}
              duration={playerControls.duration}
              formatTime={playerControls.formatTime}
              onSeek={playerControls.seekTo}
            />

            {/* Connected Users */}
            <div className="flex justify-center space-x-4">
              {[
                { name: "MusicLover", avatar: "🎵" },
                { name: "BeatMaster", avatar: "🎧" },
                { name: "RhythmQ", avatar: "🎤" },
                { name: nickname || "You", avatar: "👤" },
              ].map((user, index) => (
                <div key={index} className="text-center">
                  <div className="w-12 h-12 bg-slate-700 rounded-full flex items-center justify-center mb-1 text-lg">
                    {user.avatar}
                  </div>
                  <p className="text-xs text-slate-400">{user.name}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="w-80 bg-slate-800 border-l border-slate-700 flex flex-col">
          <QueuePanel
            queue={queue}
            onRemoveSong={handleRemoveFromQueue}
            onClearQueue={handleClearQueue}
          />

          <SearchPanel
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            searchResults={searchResults}
            showSearchResults={showSearchResults}
            onShowSearchResults={setShowSearchResults}
            onSearch={handleSearch}
            onResultSelect={handleAddToQueue}
          />

          {/* Chat */}
          <div className="flex-1 flex flex-col">
            <div className="p-4 border-b border-slate-700">
              <h3 className="font-medium">Chat</h3>
            </div>

            <div className="flex-1 p-4">
              <div className="text-slate-400 text-sm italic">
                Welcome to the room, {nickname}!
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
