import { useEffect, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import dynamic from "next/dynamic";
import type { EditorLanguage, RoomState } from "../../../shared/sessions";

// Load Monaco and the browser's Yjs document only when the interview goes live.
const CodeEditor = dynamic(() => import("../editor/CodeEditor"), {
  ssr: false,
  loading: () => <p role="status">Loading editor...</p>,
});

export default function Room({
  id,
  role,
  language,
  onEnded,
  children,
}: {
  children?: (live: boolean) => ReactNode;
  id: string;
  onEnded: () => void;
  language: EditorLanguage | null;
  role: "owner" | "candidate";
}) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connectionId, setConnectionId] = useState<string>();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const connection = io("/room", { auth: { id, role }, forceNew: true });
    let timer: ReturnType<typeof setInterval>;
    connection.on("room:state", (state: RoomState) => {
      if (state.status === "ended") {
        // Fetch the final code through the authenticated HTTP endpoint.
        setConnectionId(undefined);
        onEnded();
        return;
      }
      setConnectionId(connection.id);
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
    connection.on("disconnect", (reason) => {
      setConnectionId(undefined);
      setError(
        reason === "io server disconnect"
          ? "Room access could not be verified. Refresh to try again."
          : "Connection lost. Reconnecting...",
      );
    });

    // Lock immediately when the browser reports an outage, before the heartbeat times out.
    function offline() {
      connection.disconnect();
    }
    function online() {
      connection.connect();
    }
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    connection.on("connect_error", () =>
      setError("Cannot connect to interview. Retrying…"),
    );
    return () => {
      clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      connection.removeAllListeners();
      connection.disconnect();
    };
  }, [id, role, onEnded]);

  async function change(action: "start" | "end") {
    if (
      !socket?.connected ||
      !connectionId ||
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
  const live = room.status === "live";
  return (
    <div className="lobby">
      {error && <p role="alert">{error}</p>}
      <div className={role === "owner" ? "room-controls" : undefined}>
        {live ? (
          <h2>
            Time remaining {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")}
          </h2>
        ) : (
          role === "candidate" && <p>Waiting for the interviewer to start.</p>
        )}
        {role === "owner" && (
          <button
            disabled={!connectionId || busy || (live && !seconds)}
            className={live ? "danger" : ""}
            onClick={() => change(live ? "end" : "start")}
          >
            {live ? "End interview" : "Start interview"}
          </button>
        )}
      </div>
      {live && role === "candidate" && room.problemStatement && (
        <p className="problem">{room.problemStatement}</p>
      )}
      {(live || children) && (
        <div className="editor-layout">
          {children?.(live)}
          {live ? (
            <CodeEditor
              id={id}
              socket={socket}
              connectionId={seconds > 0 ? connectionId : undefined}
              language={language}
              role={role}
            />
          ) : (
            <div className="shared-code editor-waiting">
              <b>Waiting to start</b>
              <p>Start the interview to unlock the editor.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
