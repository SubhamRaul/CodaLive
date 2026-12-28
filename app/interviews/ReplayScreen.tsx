import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { LockKeyhole, Pause, Play, RotateCcw } from "lucide-react";
import { frameAt, typingStarts, type Replay } from "../../shared/replay";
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
  const typing = useMemo(() => typingStarts(replay.edits), [replay.edits]);
  const noteTimes = useMemo(
    () => replay.notes.map((note) => note.elapsedMs),
    [replay.notes],
  );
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
      <h2>Problem statement</h2>
      <p className="problem">{replay.problemStatement}</p>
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
        <div className="timeline">
          <MarkerRow
            kind="typing"
            times={typing}
            duration={durationMs}
            seek={seek}
          />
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
          <MarkerRow
            kind="note"
            times={noteTimes}
            duration={durationMs}
            seek={seek}
          />
        </div>
        <span>
          {current} / {total}
        </span>
      </div>
      <div className="timeline-key">
        {typing.length > 0 && (
          <span className="typing">Candidate started typing</span>
        )}
        {noteTimes.length > 0 && <span className="note">Interviewer note</span>}
        {/* On a long recording, nearby dots can overlap. Every timestamp is also available here. */}
        {(typing.length > 1 || noteTimes.length > 1) && (
          <select
            aria-label="Jump to marker"
            value=""
            onChange={(event) => seek(Number(event.target.value))}
          >
            <option value="" disabled>
              Jump to marker
            </option>
            {typing.map((time, index) => (
              <option key={"typing-" + index} value={time}>
                Typing {index + 1} - {formatTime(time)}
              </option>
            ))}
            {noteTimes.map((time, index) => (
              <option key={"note-" + index} value={time}>
                Note {index + 1} - {formatTime(time)}
              </option>
            ))}
          </select>
        )}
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

// Separate rows keep a note and a typing start clickable at the same time.
function MarkerRow({
  kind,
  times,
  duration,
  seek,
}: {
  kind: "typing" | "note";
  times: number[];
  duration: number;
  seek: (position: number) => void;
}) {
  const label =
    kind === "typing" ? "Candidate started typing" : "Interviewer note";
  return (
    <div className={"marker-row " + kind}>
      {times.map((time, index) => {
        const percent = duration === 0 ? 0 : (time / duration) * 100;
        const description = label + " at " + formatTime(time);
        return (
          <button
            key={index}
            style={{ left: percent + "%" }}
            title={description}
            aria-label={description}
            onClick={() => seek(time)}
          />
        );
      })}
    </div>
  );
}
