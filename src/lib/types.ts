/**
 * Centralized type definitions for the Radinho application
 * This is the single source of truth for all domain models
 */

/**
 * YouTube search result
 */
export interface SearchResult {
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

/**
 * Queue item representing a song in the queue
 */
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

/**
 * Queue update data from Socket.IO events
 */
export interface QueueUpdateData {
  queue: QueueItem[];
  currentSong?: QueueItem;
}

/**
 * DJ user model
 */
export interface DJ {
  id: number;
  name: string;
}

/**
 * Standardized API response format
 */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Standardized list API response
 */
export interface ApiListResponse<T> {
  success: boolean;
  data?: T[];
  error?: string;
}
