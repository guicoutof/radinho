import { Server } from "socket.io";
import { createServer } from "http";

const server = createServer();
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  // Track listeners in the room
  const roomId = "radinho-room";
  socket.join(roomId);

  const updateListeners = () => {
    const room = io.sockets.adapter.rooms.get(roomId);
    const count = room ? room.size : 0;
    io.to(roomId).emit("listeners:updated", { count });
  };

  updateListeners();

  socket.on("join-room", (roomId) => {
    socket.join(roomId);
    console.log(`Client ${socket.id} joined room ${roomId}`);
    updateListeners();
  });

  socket.on("queue:add", (data) => {
    socket.to(roomId).emit("queue:song-added", data);
  });

  socket.on("queue:remove", (data) => {
    socket.to(roomId).emit("queue:song-removed", data);
  });

  socket.on("queue:update", (data) => {
    io.to(roomId).emit("queue:updated", { queue: data.queue || [] });
  });

  socket.on("song:started", (data) => {
    socket.to(roomId).emit("song:started", data);
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
    updateListeners();
  });
});

const PORT = process.env.SOCKET_PORT || 3001;
server.listen(PORT, () => {
  console.log(`Socket.IO server running on port ${PORT}`);
});