/**
 * Centralized API client for HTTP requests
 * Uses the standardized response format: { success, data, error }
 */

import type { ApiResponse, ApiListResponse, SearchResult, QueueItem } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

/**
 * Generic fetch wrapper that handles standardized responses
 */
async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: string | null; success: boolean }> {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    const json = await response.json();

    if (!response.ok) {
      return {
        data: null,
        error: json.error || `HTTP ${response.status}`,
        success: false,
      };
    }

    return {
      data: json.data ?? json,
      error: null,
      success: json.success ?? true,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      data: null,
      error: message,
      success: false,
    };
  }
}

/**
 * Search for videos on YouTube
 */
export async function searchVideos(
  query: string,
  maxResults: number = 5
): Promise<{ data: SearchResult[] | null; error: string | null; success: boolean }> {
  const params = new URLSearchParams({
    q: query,
    maxResults: maxResults.toString(),
  });

  return apiFetch<SearchResult[]>(`/api/search?${params}`);
}

/**
 * Get all songs in the queue
 */
export async function getQueue(): Promise<{ data: QueueItem[] | null; error: string | null; success: boolean }> {
  return apiFetch<QueueItem[]>("/api/songs");
}

/**
 * Add a song to the queue
 */
export async function addToQueue(
  videoId: string,
  title: string,
  djName: string,
  thumbnail?: string
): Promise<{ data: QueueItem | null; error: string | null; success: boolean }> {
  return apiFetch<QueueItem>("/api/songs", {
    method: "POST",
    body: JSON.stringify({
      videoId,
      title,
      djName,
      thumbnail,
    }),
  });
}

/**
 * Remove a song from the queue
 */
export async function removeFromQueue(
  songId: number
): Promise<{ data: QueueItem | null; error: string | null; success: boolean }> {
  return apiFetch<QueueItem>(`/api/songs/${songId}`, {
    method: "DELETE",
  });
}

/**
 * Get the next song to play from the queue
 */
export async function getNextSong(): Promise<{ data: QueueItem | null; error: string | null; success: boolean }> {
  return apiFetch<QueueItem>("/api/songs/next");
}
