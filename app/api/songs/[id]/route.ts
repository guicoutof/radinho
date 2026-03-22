import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const songId = parseInt(id, 10);

    if (!songId || isNaN(songId)) {
      return NextResponse.json(
        { error: "Invalid song ID" },
        { status: 400 }
      );
    }

    const deletedSong = await prisma.queue.delete({
      where: { id: songId },
    });

    return NextResponse.json({ message: "Song removed", deletedSong }, { status: 200 });
  } catch (error) {
    console.error("Delete song error:", error);
    return NextResponse.json(
      { error: "Failed to remove song" },
      { status: 500 }
    );
  }
}