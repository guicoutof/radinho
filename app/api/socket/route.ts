import { NextRequest } from "next/server";
import { Server as SocketIOServer } from "socket.io";
import { Server as HTTPServer } from "http";

// Global Socket.IO server instance
let io: SocketIOServer | null = null;

export async function GET(request: NextRequest) {
  // Initialize Socket.IO server if not already done
  if (!io) {
    const httpServer = new HTTPServer();
    io = new SocketIOServer(httpServer, {
      cors: {
        origin: "*",
        methods: ["GET", "POST"]
      }
    });

    io.on("connection", (socket) => {
      console.log("Client connected:", socket.id);

      socket.on("join-room", (roomId: string) => {
        socket.join(roomId);
        console.log(`Client ${socket.id} joined room ${roomId}`);
      });

      socket.on("queue:add", (data) => {
        socket.broadcast.emit("queue:song-added", data);
      });

      socket.on("queue:remove", (data) => {
        socket.broadcast.emit("queue:song-removed", data);
      });

      socket.on("song:started", (data) => {
        socket.broadcast.emit("song:started", data);
      });

      socket.on("disconnect", () => {
        console.log("Client disconnected:", socket.id);
      });
    });

    // Start the HTTP server on a port
    const port = process.env.SOCKET_PORT || 3001;
    httpServer.listen(port, () => {
      console.log(`Socket.IO server running on port ${port}`);
    });
  }

  return new Response(JSON.stringify({
    message: "Socket.IO server initialized",
    port: process.env.SOCKET_PORT || 3001
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}