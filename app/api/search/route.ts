import { NextResponse } from "next/server";
import type { SearchResult } from "@/lib/types";
import type { SearchResponse } from "@/lib/api-types";
import { validateSearchParams, formatValidationErrors } from "@/lib/api-validation";

/**
 * GET /api/search
 * 
 * Search for videos on YouTube
 * 
 * @param req - Request object containing query parameters
 * @param req.searchParams.q - Search query (required)
 * @param req.searchParams.maxResults - Maximum number of results (default: 5, max: 50)
 * 
 * @returns {SearchResponse} Array of search results or error
 * 
 * @example
 * GET /api/search?q=rick+roll&maxResults=10
 * 
 * Success (200):
 * {
 *   "success": true,
 *   "data": [
 *     {
 *       "videoId": "dQw4w9WgXcQ",
 *       "title": "Rick Astley - Never Gonna Give You Up",
 *       "thumbnail": { "url": "...", "width": 320, "height": 180 },
 *       "channelTitle": "Rick Astley",
 *       "description": "..."
 *     }
 *   ]
 * }
 * 
 * Error (400):
 * { "success": false, "error": "Missing query param: q" }
 * 
 * Error (500):
 * { "success": false, "error": "Failed to search videos" }
 */
export async function GET(req: Request): Promise<NextResponse<SearchResponse>> {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q");
  const maxResults = searchParams.get("maxResults");

  // Validate parameters
  const validation = validateSearchParams(q, maxResults);
  if (!validation.isValid) {
    return NextResponse.json(
      {
        success: false,
        error: formatValidationErrors(validation.errors),
      },
      { status: 400 }
    );
  }

  const { q: query, maxResults: limit } = validation.data!;
  console.log("Search query:", query, "Max results:", limit);

  try {
    const API_KEY = process.env.YT_API_KEY;

    if (!API_KEY) {
      console.error("YT_API_KEY not set");
      return NextResponse.json(
        { success: false, error: "YouTube API key not configured" },
        { status: 500 }
      );
    }

    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=${encodeURIComponent(
      query
    )}&key=${API_KEY}&maxResults=${limit}`;
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`YouTube API failed with status ${response.status}`);
    }

    const data = await response.json();

    // Transform raw YouTube API response into SearchResult format
    const results: SearchResult[] = (data.items || []).map((item: any) => ({
      videoId: item.id.videoId,
      title: item.snippet.title,
      thumbnail: item.snippet.thumbnails.medium || item.snippet.thumbnails.default,
      channelTitle: item.snippet.channelTitle,
      description: item.snippet.description,
    }));

    return NextResponse.json({ success: true, data: results });
  } catch (error) {
    console.error("Search error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to search videos" },
      { status: 500 }
    );
  }
}
