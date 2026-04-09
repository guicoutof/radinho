import { NextRequest, NextResponse } from "next/server";
import type { RemoveFromQueueResponse } from "@/lib/api-types";
import { prisma } from "@/lib/db";
import { validateQueueItemId, formatValidationErrors } from "@/lib/api-validation";

/**
 * DELETE /api/songs/[id]
 * 
 * Remove a song from the queue by ID
 * 
 * @param request - NextRequest object
 * @param params - Route parameters
 * @param params.params.id - Queue item ID to delete (required, must be positive integer)
 * 
 * @returns {RemoveFromQueueResponse} Deleted queue item or error
 * 
 * @example
 * DELETE /api/songs/1
 * 
 * Success (200):
 * {
 *   "success": true,
 *   "data": {
 *     "id": 1,
 *     "videoId": "dQw4w9WgXcQ",
 *     "title": "Rick Astley - Never Gonna Give You Up",
 *     "thumbnail": "https://...",
 *     "djId": 1,
 *     "createdAt": "2026-04-08T10:30:00Z"
 *   }
 * }
 * 
 * Error (400):
 * { "success": false, "error": "Invalid queue item ID: must be a positive number" }
 * 
 * Error (500):
 * { "success": false, "error": "Failed to remove song" }
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<RemoveFromQueueResponse>> {
  try {
    const { id } = await params;

    // Validate ID parameter
    const validation = validateQueueItemId(id);
    if (!validation.isValid) {
      return NextResponse.json(
        {
          success: false,
          error: formatValidationErrors(validation.errors),
        },
        { status: 400 }
      );
    }

    const songId = validation.data!;

    const deletedSong = await prisma.queue.delete({
      where: { id: songId },
    });

    return NextResponse.json({ success: true, data: deletedSong }, { status: 200 });
  } catch (error) {
    console.error("Delete song error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to remove song" },
      { status: 500 }
    );
  }
}