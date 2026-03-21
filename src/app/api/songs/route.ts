import { NextResponse } from "next/server";
import { PrismaClient } from "../../../../app/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const connectionString = process.env.DATABASE_URL;
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

export async function GET(req: Request) {
  try {
    const songs = await prisma.queue.findMany({
      orderBy: { createdAt: "desc" },
      include: { dj: true },
    });
    return NextResponse.json(songs);
  } catch (error) {
    console.error("Songs fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch songs" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { videoId, djId } = body;

    if (!videoId || !djId) {
      return NextResponse.json(
        { error: "Missing required fields: videoId, djId" },
        { status: 400 }
      );
    }

    const song = await prisma.queue.create({
      data: { videoId, djId },
    });

    return NextResponse.json(song, { status: 201 });
  } catch (error) {
    console.error("Song creation error:", error);
    return NextResponse.json(
      { error: "Failed to add song" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Missing query param: id" },
        { status: 400 }
      );
    }

    await prisma.queue.delete({
      where: { id: parseInt(id) },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Song deletion error:", error);
    return NextResponse.json(
      { error: "Failed to delete song" },
      { status: 500 }
    );
  }
}
