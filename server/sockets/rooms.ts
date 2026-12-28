import { parse } from "cookie";
import type { Server } from "socket.io";
import { z } from "zod";
import { readUserId } from "../middlewares/authenticate";
import type { AuthService } from "../services/auth";
import type { Lifecycle } from "../services/lifecycle";

const credentials = z.strictObject({
  id: z.string().uuid(),
  role: z.enum(["owner", "candidate"]),
});

export function attachRooms(
  io: Server,
  rooms: Lifecycle,
  auth: AuthService,
  secret: string,
) {
  const channel = io.of("/room");
  rooms.onChange((id, state) => channel.to(id).emit("room:state", state));

  channel.on("connection", async (socket) => {
    const input = credentials.safeParse(socket.handshake.auth);
    if (!input.success) return socket.disconnect();
    const { id, role } = input.data;
    const cookies = parse(socket.handshake.headers.cookie ?? "");

    async function identify() {
      if (role === "candidate") {
        const grant = cookies["room_" + id];
        return grant ? { grant } : null;
      }
      const ownerId = readUserId(cookies.session ?? "", secret);
      if (!ownerId || !(await auth.getUser(ownerId))) return null;
      return { ownerId };
    }

    let participant;
    try {
      participant = await identify();
      if (!participant || !(await rooms.join(id, participant)))
        return socket.disconnect();
      await socket.join(id);
      // Read again after subscribing so a concurrent start cannot be missed.
      const state = await rooms.join(id, participant);
      if (!state) return socket.disconnect();
      socket.emit("room:state", state);
    } catch {
      return socket.disconnect();
    }

    // Use the authenticated connection, never a room ID supplied with an edit.
    const member = participant;
    function canEdit() {
      return (
        !member.ownerId ||
        readUserId(cookies.session ?? "", secret) === member.ownerId
      );
    }

    socket.on("editor:sync", async (reply) => {
      if (typeof reply !== "function") return;
      try {
        const allowed =
          canEdit() &&
          (await rooms.runEdit(id, member, async () => {
            const state = await rooms.editor.read(id);
            reply(state.snapshot);
          }));
        if (!allowed) reply(null);
      } catch {
        reply(null);
      }
    });

    socket.on("editor:update", async (update, reply) => {
      if (typeof reply !== "function") return;
      try {
        const accepted =
          canEdit() &&
          (await rooms.runEdit(id, member, async (elapsedMs) => {
            const author = "grant" in member ? "candidate" : "owner";
            const saved = await rooms.editor.record(
              id,
              update,
              elapsedMs,
              author,
            );
            // A retry still gets a success reply, but peers already have the edit.
            if (saved) socket.to(id).emit("editor:update", update);
          }));
        reply(accepted);
      } catch {
        reply(false);
      }
    });

    for (const action of ["start", "end"] as const) {
      socket.on("room:" + action, async (reply) => {
        if (typeof reply !== "function") return;
        try {
          const user = await identify();
          if (!user?.ownerId) return reply(false);
          reply(Boolean(await rooms.change(id, user.ownerId, action)));
        } catch {
          reply(false);
        }
      });
    }
  });
}
