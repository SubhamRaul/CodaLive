import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LockKeyhole, Pause, Play, RotateCcw } from "lucide-react";
import { frameAt, type Replay } from "../../shared/replay";
import { languageLabels } from "../../shared/sessions";
import { useSessionData } from "./api";
import { formatTime } from "./formatTime";
import ReadOnlyCode from "./ReadOnlyCode";

export default function ReplayScreen({
  id,
  summaryUrl,
}: {
  id: string;
  summaryUrl: string;
}) {
  const { data, error, retry } = useSessionData<Replay>(
    "/api/sessions/" + encodeURIComponent(id) + "/replay",
  );

  return (
    <article className="detail replay">
      <div className="title-row">
        <span className="badge">Interview replay</span>
        <Link href={summaryUrl}>View summary</Link>
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={retry}>
            Retry
          </button>
        </p>
      ) : data ? (
        <ReplayPlayer replay={data} />
      ) : (
        <p role="status">Loading replay...</p>
      )}
    </article>
  );
}

function ReplayPlayer({ replay }: { replay: Replay }) {
  const [timeMs, setTimeMs] = useState(0);
  // null means paused. When playing, remember where and when playback began.
  const [start, setStart] = useState<{
    position: number;
    clock: number;
  } | null>(null);
  const { durationMs } = replay;
  const playing = start !== null;
  const finished = timeMs === durationMs;
  const frame = frameAt(replay, timeMs);
  const noteList = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!start) return;
    const { position, clock } = start;

    function tick() {
      // Use elapsed time so a delayed timer cannot slow down the recording.
      const elapsed = Math.floor(performance.now() - clock);
      const next = Math.min(position + elapsed, durationMs);
      setTimeMs(next);
      if (next === durationMs) setStart(null);
    }

    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [start, durationMs]);

  useEffect(() => {
    const list = noteList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [frame.notes.length]);

  function playFrom(position: number) {
    setTimeMs(position);
    setStart({ position, clock: performance.now() });
  }

  function togglePlayback() {
    if (playing) setStart(null);
    else playFrom(finished ? 0 : timeMs);
  }

  function seek(position: number) {
    if (playing && position < durationMs) {
      playFrom(position);
    } else {
      setStart(null);
      setTimeMs(position);
    }
  }

  const buttonText = playing
    ? "Pause"
    : finished && durationMs > 0
      ? "Play again"
      : "Play";
  const current = formatTime(timeMs);
  const total = formatTime(durationMs);
  return (
    <>
      <h1>{replay.title}</h1>
      <div className="replay-controls">
        <button onClick={togglePlayback} disabled={durationMs === 0}>
          {playing ? (
            <Pause size={16} />
          ) : finished ? (
            <RotateCcw size={16} />
          ) : (
            <Play size={16} />
          )}
          {buttonText}
        </button>
        <input
          aria-label="Replay position"
          aria-valuetext={current + " of " + total}
          type="range"
          min={0}
          max={durationMs}
          step={1}
          value={timeMs}
          disabled={durationMs === 0}
          onChange={(event) => seek(event.target.valueAsNumber)}
        />
        <span>
          {current} / {total}
        </span>
      </div>
      {replay.edits.length === 0 && <p>No code edits were recorded.</p>}
      <div className="editor-layout">
        <div className="shared-code">
          <div className="title-row">
            <b>
              {replay.language ? languageLabels[replay.language] : "Plain text"}
            </b>
            <span>Read only</span>
          </div>
          <ReadOnlyCode
            label="Replay code"
            code={frame.code}
            language={replay.language}
          />
        </div>
        <aside className="private-notes" aria-label="Private notes">
          <h3>
            <LockKeyhole size={16} /> Private notes
          </h3>
          {replay.notes.length === 0 ? (
            <p>No notes were recorded.</p>
          ) : frame.notes.length === 0 ? (
            <p>First note at {formatTime(replay.notes[0].elapsedMs)}</p>
          ) : (
            <ol ref={noteList} aria-live="polite">
              {frame.notes.map((note) => (
                <li key={note.id}>
                  <button className="link" onClick={() => seek(note.elapsedMs)}>
                    {formatTime(note.elapsedMs)}
                  </button>
                  <p>{note.text}</p>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </>
  );
}
