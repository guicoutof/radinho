import { NextResponse } from "next/server";

// Mock data for now - Prisma client has import issues
const mockSongs = [
  {
    id: "1",
    videoId: "dQw4w9WgXcQ",
    title: "Sample Song 1",
    djId: "dj1",
    createdAt: new Date(),
    dj: { id: "dj1", name: "DJ Alex" }
  }
];

export async function GET(req: Request) {
  try {
    return NextResponse.json(mockSongs);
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
    const { videoId, djId, title } = body;

    if (!videoId || !djId) {
      return NextResponse.json(
        { error: "Missing required fields: videoId, djId" },
        { status: 400 }
      );
    }

    const newSong = {
      id: String(mockSongs.length + 1),
      videoId,
      djId,
      title: title || "Unknown",
      createdAt: new Date(),
      dj: { id: djId, name: "DJ User" }
    };

    mockSongs.push(newSong);
    return NextResponse.json(newSong, { status: 201 });
  } catch (error) {
    console.error("Song creation error:", error);
    return NextResponse.json(
      { error: "Failed to add song" },
      { status: 500 }
    );
  }
}
