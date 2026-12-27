import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import dynamic from "next/dynamic";
import type { EditorLanguage, RoomState } from "../../shared/sessions";

// Load Monaco and the browser's Yjs document only when the interview goes live.
const CodeEditor = dynamic(() => import("./CodeEditor"), {
  ssr: false,
  loading: () => <p role="status">Loading editor...</p>,
});

export default function Room({
  id,
  role,
  language,
}: {
  id: string;
  language: EditorLanguage | null;
  role: "owner" | "candidate";
}) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const connection = io("/room", { auth: { id, role } });
    let timer: ReturnType<typeof setInterval>;
    connection.on("room:state", (state: RoomState) => {
      setSocket(connection);
      setRoom(state);
      setError("");
      clearInterval(timer);
      if (state.status !== "live" || !state.deadline) return;
      // Only measure elapsed time locally. The server sets the remaining time.
      const remaining = state.deadline - state.serverTime;
      const received = performance.now();
      function tick() {
        const elapsed = performance.now() - received;
        setSeconds(Math.max(0, Math.ceil((remaining - elapsed) / 1000)));
      }
      tick();
      timer = setInterval(tick, 250);
    });
    connection.on("disconnect", () => {
      clearInterval(timer);
      setSocket(null);
      setError("Room disconnected. Refresh if the connection does not return.");
    });
    connection.on("connect_error", () =>
      setError("Cannot connect to interview. Retrying…"),
    );
    return () => {
      clearInterval(timer);
      connection.removeAllListeners();
      connection.disconnect();
    };
  }, [id, role]);

  async function change(action: "start" | "end") {
    if (
      !socket ||
      (action === "end" &&
        !window.confirm("End this interview for both participants?"))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const success = await socket.timeout(5000).emitWithAck("room:" + action);
      if (!success)
        setError(
          "Unable to " + action + " interview. Refresh to check its status.",
        );
    } catch {
      setError("Could not confirm the change. Refresh to check its status.");
    } finally {
      setBusy(false);
    }
  }

  if (!socket || !room)
    return <p role="status">{error || "Connecting to interview…"}</p>;
  if (room.status === "ended")
    return <p role="status">This interview has ended.</p>;
  const live = room.status === "live";
  return (
    <div className="lobby">
      {live ? (
        <>
          <h2>
            Time remaining {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")}
          </h2>
          {room.problemStatement && (
            <p className="problem">{room.problemStatement}</p>
          )}
        </>
      ) : (
        role === "candidate" && <p>Waiting for the interviewer to start.</p>
      )}
      {role === "owner" && (
        <button
          disabled={busy || (live && !seconds)}
          className={live ? "danger" : ""}
          onClick={() => change(live ? "end" : "start")}
        >
          {live ? "End interview" : "Start interview"}
        </button>
      )}
      {live && seconds > 0 && (
        <CodeEditor socket={socket} language={language} role={role} />
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
