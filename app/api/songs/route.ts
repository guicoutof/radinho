import { NextResponse } from "next/server";
import type { QueueItem } from "@/lib/types";
import type { GetQueueResponse, AddToQueueResponse, AddToQueueRequest } from "@/lib/api-types";
import { prisma } from "@/lib/db";
import {
  validateQueueItemParams,
  formatValidationErrors,
} from "@/lib/api-validation";

/**
 * GET /api/songs
 * 
 * Fetch all songs currently in the queue
 * Returns songs ordered by creation date (newest first)
 * 
 * @returns {GetQueueResponse} Array of queue items or error
 * 
 * @example
 * GET /api/songs
 * 
 * Success (200):
 * {
 *   "success": true,
 *   "data": [
 *     {
 *       "id": 1,
 *       "videoId": "dQw4w9WgXcQ",
 *       "title": "Rick Astley - Never Gonna Give You Up",
 *       "thumbnail": "https://...",
 *       "djId": 1,
 *       "djName": "User123",
 *       "dj": { "id": 1, "name": "User123" },
 *       "createdAt": "2026-04-08T10:30:00Z"
 *     }
 *   ]
 * }
 * 
 * Error (500):
 * { "success": false, "error": "Failed to fetch queue" }
 */
export async function GET(req: Request): Promise<NextResponse<GetQueueResponse>> {
  try {
    const songs = await prisma.queue.findMany({
      orderBy: { createdAt: "desc" },
      include: { dj: true },
    });

    return NextResponse.json({ success: true, data: songs });
  } catch (error) {
    console.error("Queue fetch error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch queue" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/songs
 * 
 * Add a new song to the queue
 * Creates or connects to a DJ user if needed
 * 
 * @param req - Request object with JSON body
 * @param req.body.videoId - YouTube video ID (required, max 50 chars)
 * @param req.body.title - Song title (required, max 200 chars)
 * @param req.body.djName - DJ/user who added the song (required, max 50 chars)
 * @param req.body.thumbnail - Optional thumbnail URL (max 1000 chars)
 * 
 * @returns {AddToQueueResponse} Created queue item or error
 * 
 * @example
 * POST /api/songs
 * Content-Type: application/json
 * 
 * {
 *   "videoId": "dQw4w9WgXcQ",
 *   "title": "Rick Astley - Never Gonna Give You Up",
 *   "djName": "User123",
 *   "thumbnail": "https://..."
 * }
 * 
 * Success (201):
 * {
 *   "success": true,
 *   "data": {
 *     "id": 2,
 *     "videoId": "dQw4w9WgXcQ",
 *     "title": "Rick Astley - Never Gonna Give You Up",
 *     "thumbnail": "https://...",
 *     "djId": 1,
 *     "dj": { "id": 1, "name": "User123" },
 *     "createdAt": "2026-04-08T10:35:00Z"
 *   }
 * }
 * 
 * Error (400):
 * { "success": false, "error": "Missing required field: videoId; Missing required field: title" }
 * 
 * Error (500):
 * { "success": false, "error": "Failed to add song to queue" }
 */
export async function POST(req: Request): Promise<NextResponse<AddToQueueResponse>> {
  try {
    const body = await req.json();

    // Validate parameters
    const validation = validateQueueItemParams(body);
    if (!validation.isValid) {
      return NextResponse.json(
        {
          success: false,
          error: formatValidationErrors(validation.errors),
        },
        { status: 400 }
      );
    }

    const { videoId, title, djName, thumbnail } = validation.data!;

    const song = await prisma.queue.create({
      data: {
        videoId,
        title,
        thumbnail: thumbnail || null,
        dj: {
          connectOrCreate: {
            where: { name: djName },
            create: { name: djName },
          },
        },
      },
      include: { dj: true },
    });

    return NextResponse.json({ success: true, data: song }, { status: 201 });
  } catch (error) {
    console.error("Add song error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to add song to queue" },
      { status: 500 }
    );
  }
}
