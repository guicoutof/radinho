/**
 * API request and response type definitions
 * Provides type contracts for all API endpoints
 */

import type { SearchResult, QueueItem } from "@/lib/types";

/**
 * GET /api/search - Search YouTube videos
 */
export interface SearchRequest {
  q: string;
  maxResults?: number;
}

export interface SearchResponse {
  success: boolean;
  data?: SearchResult[];
  error?: string;
}

/**
 * GET /api/songs - Fetch all songs in queue
 */
export interface GetQueueRequest {
  // No body parameters for GET
}

export interface GetQueueResponse {
  success: boolean;
  data?: QueueItem[];
  error?: string;
}

/**
 * POST /api/songs - Add song to queue
 */
export interface AddToQueueRequest {
  videoId: string;
  title: string;
  djName: string;
  thumbnail?: string;
}

export interface AddToQueueResponse {
  success: boolean;
  data?: QueueItem;
  error?: string;
}

/**
 * DELETE /api/songs/[id] - Remove song from queue
 */
export interface RemoveFromQueueRequest {
  id: string;
}

export interface RemoveFromQueueResponse {
  success: boolean;
  data?: QueueItem;
  error?: string;
}

/**
 * Generic error response for all endpoints
 */
export interface ErrorResponse {
  success: false;
  error: string;
}
