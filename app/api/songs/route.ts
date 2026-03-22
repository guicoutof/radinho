import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export async function GET(req: Request) {
  try {
    const songs = await prisma.queue.findMany({
      orderBy: { createdAt: "desc" },
      include: { dj: true },
    });

    return NextResponse.json(songs);
  } catch (error) {
    console.error("Queue fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch queue" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { videoId, title, djName, thumbnail } = body;

    // Validate required fields
    if (!videoId || !title || !djName) {
      return NextResponse.json(
        { error: "Missing required fields: videoId, title, djName" },
        { status: 400 }
      );
    }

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

    return NextResponse.json(song, { status: 201 });
  } catch (error) {
    console.error("Add song error:", error);
    return NextResponse.json(
      { error: "Failed to add song to queue" },
      { status: 500 }
    );
  }
}
