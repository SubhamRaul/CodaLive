import { Server } from "socket.io";
import type { Server as HttpServer } from "node:http";
export function attachSockets(http: HttpServer) {
  const io = new Server(http);
  io.on("connection", (socket) => {
    socket.on("probe", (ack) => {
      if (typeof ack === "function") ack("ok");
    });
  });
  return io;
}
