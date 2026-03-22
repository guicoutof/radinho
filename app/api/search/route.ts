import { NextResponse } from "next/server";

interface SearchResult {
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

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q");
  const maxResults = parseInt(searchParams.get("maxResults") || "5", 10);
  console.log("Search query:", q, "Max results:", maxResults);

  if (!q) {
    return NextResponse.json(
      { error: "Missing query param: q" },
      { status: 400 }
    );
  }

  try {
    const API_KEY = process.env.YT_API_KEY;
    
    if (!API_KEY) {
      console.error("YT_API_KEY not set");
      return NextResponse.json(
        { error: "YouTube API key not configured" },
        { status: 500 }
      );
    }

    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=${encodeURIComponent(q)}&key=${API_KEY}&maxResults=${maxResults}`;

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
    
    return NextResponse.json({ results });
  } catch (error) {
    console.error("Search error:", error);
    return NextResponse.json(
      { error: "Failed to search videos" },
      { status: 500 }
    );
  }
}
