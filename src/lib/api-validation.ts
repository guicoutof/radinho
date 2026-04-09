/**
 * Shared validation utilities for API routes
 * Ensures consistent parameter validation across all endpoints
 */

export interface ValidationResult<T> {
  isValid: boolean;
  data?: T;
  errors: string[];
}

/**
 * Validate YouTube search parameters
 */
export function validateSearchParams(
  query: string | null,
  maxResults: string | null = "5"
): ValidationResult<{ q: string; maxResults: number }> {
  const errors: string[] = [];

  // Validate query
  if (!query || typeof query !== "string") {
    errors.push("Missing required parameter: q");
  } else if (query.trim().length === 0) {
    errors.push("Query parameter cannot be empty");
  } else if (query.length > 500) {
    errors.push("Query parameter cannot exceed 500 characters");
  }

  // Validate maxResults
  let parsedMaxResults = 5;
  if (maxResults) {
    parsedMaxResults = Math.max(1, Math.min(50, parseInt(maxResults, 10))) || 5;
  }

  if (errors.length > 0) {
    return { isValid: false, errors };
  }

  return {
    isValid: true,
    data: { q: query!.trim(), maxResults: parsedMaxResults },
    errors: [],
  };
}

/**
 * Validate queue item creation parameters
 */
export function validateQueueItemParams(
  body: any
): ValidationResult<{
  videoId: string;
  title: string;
  djName: string;
  thumbnail?: string;
}> {
  const errors: string[] = [];
  const { videoId, title, djName, thumbnail } = body || {};

  if (!videoId || typeof videoId !== "string") {
    errors.push("Missing required field: videoId");
  } else if (videoId.length > 50) {
    errors.push("videoId cannot exceed 50 characters");
  }

  if (!title || typeof title !== "string") {
    errors.push("Missing required field: title");
  } else if (title.length > 200) {
    errors.push("title cannot exceed 200 characters");
  }

  if (!djName || typeof djName !== "string") {
    errors.push("Missing required field: djName");
  } else if (djName.length > 50) {
    errors.push("djName cannot exceed 50 characters");
  }

  if (thumbnail && typeof thumbnail !== "string") {
    errors.push("thumbnail must be a string");
  } else if (thumbnail && thumbnail.length > 1000) {
    errors.push("thumbnail URL cannot exceed 1000 characters");
  }

  if (errors.length > 0) {
    return { isValid: false, errors };
  }

  return {
    isValid: true,
    data: { videoId, title, djName, thumbnail },
    errors: [],
  };
}

/**
 * Validate queue item ID
 */
export function validateQueueItemId(id: string): ValidationResult<number> {
  const errors: string[] = [];

  if (!id || typeof id !== "string") {
    errors.push("Missing required parameter: id");
  }

  const parsed = parseInt(id, 10);
  if (isNaN(parsed) || parsed <= 0) {
    errors.push("Invalid queue item ID: must be a positive number");
  }

  if (errors.length > 0) {
    return { isValid: false, errors };
  }

  return {
    isValid: true,
    data: parsed,
    errors: [],
  };
}

/**
 * Format validation errors for API response
 */
export function formatValidationErrors(errors: string[]): string {
  return errors.join("; ");
}
