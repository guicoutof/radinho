"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Volume2, VolumeX, Search, Users, Music, Plus, Trash2 } from "lucide-react";
import { Slider } from "@/components/Slider/slider";
import { SearchResults } from "@/components/SearchResults";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import type { YouTubePlayer } from "@/lib/youtube-types";
// YouTube types are declared globally in @/lib/youtube-types.ts

interface SearchResult {
  videoId: string;
  title: string;
  thumbnail: {
    url: string;
    width: number;
    height: number;
  };
  channelTitle: string;
  description: string;
}

interface QueueItem {
  id: number;
  videoId: string;
  title: string;
  thumbnail?: string;
  djId?: number;
  djName?: string;
  dj?: { id: number; name: string };
  createdAt: string | Date;
}

export default function MusicRoom() {
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoId, setVideoId] = useState("dQw4w9WgXcQ");
  const [ready, setReady] = useState(false);
  const [volume, setVolume] = useState(33);
  const [isMuted, setIsMuted] = useState(false);
  const [previousVolume, setPreviousVolume] = useState(33);
  const [searchQuery, setSearchQuery] = useState("");
  const [chatMessage, setChatMessage] = useState("");
  const [title, setTitle] = useState("No song playing");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);

  const [nickname, setNickname] = useState("");
  const [tempNickname, setTempNickname] = useState("");

  // New state for queue and search
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const queueRef = useRef<QueueItem[]>([]);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [listenersOnline, setListenersOnline] = useState(1);

  const [currentPlayingId, setCurrentPlayingId] = useState<number | null>(null);
  const currentPlayingIdRef = useRef<number | null>(null);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    currentPlayingIdRef.current = currentPlayingId;
  }, [currentPlayingId]);

  const playSong = (song: QueueItem, emit = true) => {
    setVideoId(song.videoId);
    setTitle(song.title);
    setCurrentPlayingId(song.id);
    setIsPlaying(true);
    if (playerRef.current?.loadVideoById) {
      playerRef.current.loadVideoById(song.videoId);
      playerRef.current.playVideo();
    }
    if (emit) {
      emitSongStarted(song.id.toString(), Date.now());
    }
  };

  const syncPlayback = () => {
    if (!queue.length) return;
    const active = queue[0];
    if (!active) return;
    playSong(active);
  };

  const playNextSong = async () => {
    const endedSongId = currentPlayingIdRef.current;
    if (endedSongId !== null) {
      await removeFromQueue(endedSongId);
    }

    const nextSong = queueRef.current.find((song) => song.id !== endedSongId);
    if (nextSong) {
      playSong(nextSong);
    } else {
      setVideoId("dQw4w9WgXcQ");
      setTitle("No song playing");
      setCurrentPlayingId(null);
      setIsPlaying(false);
      if (playerRef.current?.stopVideo) playerRef.current.stopVideo();
    }
  };

  const handleSongEnded = async () => {
    const endedSongId = currentPlayingIdRef.current;
    if (endedSongId !== null) {
      await removeFromQueue(endedSongId);
      // `queue` state update will trigger `useEffect` and auto-play the new first song
    }
  };

  // WebSocket integration
  const { emitQueueUpdate, emitSongAdded, emitSongRemoved, emitSongStarted, onSongStarted, onQueueUpdated, onSongAdded, onSongRemoved, onListenersUpdated } = useQueueSocket();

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
      setQueue((prev) => prev.filter((item) => item.id.toString() !== songId.toString()));
    });

    onSongStarted((data) => {
      const { songId, startTime } = data;
      const song = queueRef.current.find((s) => s.id.toString() === songId);
      if (song && song.id.toString() !== String(currentPlayingIdRef.current)) {
        const elapsed = (Date.now() - startTime) / 1000;
        playSong(song, false);
        setTimeout(() => {
          if (playerRef.current?.seekTo) {
            playerRef.current.seekTo(elapsed, true);
          }
        }, 1000);
      }
    });

    onListenersUpdated((data) => {
      setListenersOnline(data.count);
    });
  }, []);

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
  }, [nickname]);

  // Auto-play first song in queue when queue data changes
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

  const joinRoom = () => {
    const cleaned = tempNickname.trim();
    if (!cleaned) return;
    localStorage.setItem("radinho-nickname", cleaned);
    setNickname(cleaned);
  };

  // Fetch queue from API
  const fetchQueue = async () => {
    try {
      const response = await fetch("/api/songs");
      if (response.ok) {
        const data = await response.json();
        setQueue(
          data.map((item: any) => ({
            ...item,
            djName: item.dj?.name || item.djName || String(item.djId),
          }))
        );
      }
    } catch (error) {
      console.error("Failed to fetch queue:", error);
    }
  };

  // Add song to queue
  const addToQueue = async (result: SearchResult) => {
    try {
      const response = await fetch("/api/songs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: result.videoId,
          title: result.title,
          thumbnail: result.thumbnail.url,
          djName: nickname || "Anonymous",
        }),
      });

      if (response.ok) {
        const newSong = await response.json();
        setQueue((prev) => {
          const updated = [
            ...prev,
            {
              ...newSong,
              djName: newSong.dj?.name || nickname || "Anonymous",
            },
          ];
          emitQueueUpdate({ queue: updated });
          return updated;
        });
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
    } catch (error) {
      console.error("Failed to add song to queue:", error);
    }
  };

  const removeFromQueue = async (songId: number) => {
    try {
      const response = await fetch(`/api/songs/${songId}`, {
        method: "DELETE",
      });

      if (response.ok) {
        setQueue((prev) => {
          const updated = prev.filter((song) => song.id !== songId);
          emitQueueUpdate({ queue: updated });
          return updated;
        });
        emitSongRemoved(songId.toString());
      } else {
        console.error("Failed to remove song from queue");
      }
    } catch (error) {
      console.error("Error removing song from queue:", error);
    }
  };

  const clearQueue = async () => {
    try {
      // Optional: call delete for each song to persist removal through API
      await Promise.all(
        queue.map((song) =>
          fetch(`/api/songs/${song.id}`, {
            method: "DELETE",
          })
        )
      );

      setQueue([]);
      emitQueueUpdate({ queue: [] });
    } catch (error) {
      console.error("Failed to clear queue:", error);
    }
  };

  async function handleSearch() {
    if (!searchQuery.trim()) {
      setShowSearchResults(false);
      return;
    }

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(searchQuery)}`);
      const data = await res.json();

      if (data.results && data.results.length > 0) {
        setSearchResults(data.results);
        setShowSearchResults(true);
      } else {
        setSearchResults([]);
        setShowSearchResults(false);
      }
    } catch (error) {
      console.error("Search failed:", error);
      setSearchResults([]);
      setShowSearchResults(false);
    }
  }

  useEffect(() => {
    function loadPlayer() {
      playerRef.current = new window.YT.Player("yt-player", {
        height: "0",
        width: "0",
        // videoId,
        playerVars: {
          playsinline: 1,
        },
        events: {
          onReady: () => setReady(true),
          onStateChange: (event: any) => {
            if (event.data === 0) {
              // YouTube ended state
              handleSongEnded();
            }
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

  useEffect(() => {
    if (ready && playerRef.current && videoId) {
      playerRef.current.loadVideoById(videoId);
      playerRef.current.playVideo();
    }
  }, [ready, videoId]);

  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.setVolume(volume);
    }
  }, [volume]);

  const changeVolume = (newVolume: number) => {
    if (newVolume < 0) newVolume = 0;
    if (newVolume > 100) newVolume = 100;
    setVolume(newVolume);
    if (isMuted) setIsMuted(false);
  };

  const toggleMute = () => {
    if (isMuted) {
      // Unmute
      setVolume(previousVolume);
      setIsMuted(false);
    } else {
      // Mute
      setPreviousVolume(volume);
      setVolume(0);
      setIsMuted(true);
    }
  };

  useEffect(() => {
    console.log({ ready });
    if (ready && playerRef.current) {
      playerRef.current.setVolume(volume);
      playerRef.current.playVideo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Atualiza o tempo a cada 500ms
  useEffect(() => {
    if (!ready) return;

    const interval = setInterval(() => {
      if (playerRef.current?.getCurrentTime) {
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
  }, [ready]);

  function formatTime(sec: number) {
    if (!sec || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" + s : s}`;
  }

  const connectedUsers = [
    { name: "MusicLover", avatar: "🎵" },
    { name: "BeatMaster", avatar: "🎧" },
    { name: "RhythmQ", avatar: "🎤" },
    { name: nickname || "You", avatar: "👤" },
  ];

  if (!nickname) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 text-white px-4">
        <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-2xl p-6 shadow-xl">
          <div className="mb-4 text-center">
            <div className="mx-auto mb-3 w-12 h-12 rounded-full bg-violet-500 flex items-center justify-center text-xl">🎧</div>
            <h1 className="text-2xl font-bold">Entrar na sala</h1>
            <p className="text-slate-300 mt-1">Escolha seu apelido para entrar no room</p>
          </div>
          <div className="space-y-3">
            <label className="text-sm text-slate-300">Apelido</label>
            <input
              value={tempNickname}
              onChange={(e) => setTempNickname(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") joinRoom();
              }}
              className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-violet-400"
              placeholder="Seu apelido"
              maxLength={20}
              autoFocus
            />
            <button
              onClick={joinRoom}
              className="w-full px-3 py-2 rounded-lg bg-violet-500 text-white font-semibold hover:bg-violet-400 transition"
            >
              Entrar no room
            </button>
            <p className="text-xs text-slate-400">
              Seu apelido será armazenado no browser e carregado automaticamente na próxima visita.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 text-white">
      <div id="yt-player"></div>
      {/* Header */}
      <header className="bg-slate-800 p-4 flex items-center justify-between border-b border-slate-700">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-gradient-to-r from-purple-500 to-pink-500 rounded-full flex items-center justify-center">
            <Music className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold">Radinho</h1>
        </div>

        <div className="flex items-center space-x-2 bg-slate-700 px-3 py-1 rounded-full">
          <Users className="w-4 h-4 text-emerald-400" />
          <span className="text-sm">{listenersOnline} Listeners Online</span>
        </div>
      </header>

      <div className="flex h-[calc(100vh-80px)]">
        {/* Main Content */}
        <div className="flex-1 p-6">
          {/* Turntables */}
          <div className="flex justify-center items-center space-x-4 mb-8">
            <button
              onClick={() => {
                if (queue.length > 0) {
                  const song = queue[0];
                  if (song) {
                    playSong(song);
                  }
                }
              }}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-semibold"
            >
              Sync Playback
            </button>
            <span className="text-slate-400">Use this button to force synchronization across listeners.</span>
          </div>

          {/* Now Playing */}
          <div className="bg-slate-800 rounded-lg p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2">
                <Music className="w-5 h-5 text-purple-400" />
                <span className="font-medium">Now Playing</span>
              </div>

              {/* Volume Control */}
              <div className="flex items-center justify-center space-x-4">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={toggleMute}
                  className="hover:bg-slate-700"
                >
                  {isMuted ? (
                    <VolumeX className="w-5 h-5 text-pink-500" />
                  ) : (
                    <Volume2 className="w-5 h-5 text-slate-400" />
                  )}
                </Button>
                <div className="w-64 bg-slate-700 h-2 rounded-full">
                  <Slider
                    value={[volume]}
                    onValueChange={(val) => changeVolume(val[0])}
                    className="h-2 rounded-full transition-all duration-200"
                  />
                </div>
              </div>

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
                  onClick={playNextSong}
                  className="px-3 py-1 rounded-md bg-blue-500 text-white text-xs hover:bg-blue-400"
                >
                  Next Track
                </button>
              </div>
            </div>

            <div className="text-center mb-4">
              <h3 className="text-lg font-medium mb-1">{title}</h3>
              {/* <p className="text-slate-400 text-sm">Upload a song to start</p> */}
            </div>

            {/* Progress Bar */}
            <div className="flex items-center space-x-3 mb-4">
              <span className="text-sm text-slate-400">
                {formatTime(currentTime)}
              </span>
              <div className="flex-1 bg-slate-700 h-1 rounded-full">
                <div
                  className={`bg-purple-400 h-1 rounded-full transition-all duration-150`}
                  style={{ width: `${progress}%` }}
                ></div>
              </div>
              <span className="text-sm text-slate-400">
                {formatTime(duration)}
              </span>
            </div>

            {/* Connected Users */}
            <div className="flex justify-center space-x-4">
              {connectedUsers.map((user, index) => (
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
          {/* Song Queue */}
          <div className="p-4 border-b border-slate-700">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium">Song Queue ({queue.length})</h3>
              {queue.length > 0 && (
                <button
                  onClick={clearQueue}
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
                queue.map((song) => (
                  <div key={song.id} className="bg-slate-700 p-3 rounded-lg">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{song.title}</p>
                        <p className="text-slate-400 text-xs">
                          Added by {song.djName || song.djId}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {song.thumbnail && (
                          <img
                            src={song.thumbnail}
                            alt={song.title}
                            className="w-10 h-10 rounded object-cover"
                          />
                        )}
                        <button
                          onClick={() => removeFromQueue(song.id)}
                          className="text-red-300 hover:text-red-100 bg-red-500/20 p-1 rounded"
                          aria-label="Delete song from queue"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Search */}
          <div className="p-4 border-b border-slate-700 relative">
            <div className="flex space-x-2">
              <div className="flex-1 relative">
                <Input
                  type="text"
                  placeholder="Search for songs, artists, genres..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    // Remove automatic search - only search on button click
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleSearch();
                    }
                  }}
                  className="bg-slate-700 border-slate-600 text-white placeholder-slate-400 text-sm"
                />
                <SearchResults
                  results={searchResults}
                  onSelect={addToQueue}
                  isVisible={showSearchResults}
                  onClose={() => setShowSearchResults(false)}
                />
              </div>
              <Button
                size="sm"
                className="bg-pink-500 hover:bg-pink-600"
                onClick={handleSearch}
              >
                <Search className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-slate-400 text-xs mt-2 italic">
              Click search or press Enter to find music...
            </p>
          </div>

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

            <div className="p-4 border-t border-slate-700">
              <div className="flex space-x-2">
                <Input
                  type="text"
                  placeholder="Type a message..."
                  value={chatMessage}
                  onChange={(e) => setChatMessage(e.target.value)}
                  className="bg-slate-700 border-slate-600 text-white placeholder-slate-400 text-sm"
                  onKeyPress={(e) => {
                    if (e.key === "Enter" && chatMessage.trim()) {
                      // Handle send message
                      setChatMessage("");
                    }
                  }}
                />
                <Button
                  size="sm"
                  className="bg-pink-500 hover:bg-pink-600"
                  onClick={() => {
                    if (chatMessage.trim()) {
                      // Handle send message
                      setChatMessage("");
                    }
                  }}
                >
                  Send
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
