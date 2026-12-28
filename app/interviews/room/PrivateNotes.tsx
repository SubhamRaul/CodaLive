import RoomPanel from "./RoomPanel";
import { formatTime } from "../common/formatTime";
import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { maxNoteLength, type Note } from "../../../shared/notes";
import { createNote, notesUrl } from "../common/api";
import { useSessionData } from "../common/useSessionData";

export type Draft = {
  text: string;
  requestId?: string;
};

export default function PrivateNotes({
  id,
  room,
  draft,
  setDraft,
}: {
  id: string;
  room?: { live: boolean; title: string; problem: string };
  draft: Draft;
  setDraft: (draft: Draft) => void;
}) {
  const { data, error, retry } = useSessionData<Note[]>(notesUrl(id));
  const [added, setAdded] = useState<Note[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const notes = [...(data ?? []), ...added];
  const ended = !room;
  const canSave = room?.live && data && !saving && draft.text.trim().length > 0;

  async function saveNote() {
    if (!canSave) return;
    setSaving(true);
    setSaveError("");
    try {
      // Reuse the ID on retry in case only the server's reply was lost.
      const requestId = draft.requestId ?? crypto.randomUUID();
      setDraft({ text: draft.text, requestId });
      const saved = await createNote(id, {
        requestId,
        text: draft.text.trim(),
      });
      setAdded((previous) => [...previous, saved]);
      setDraft({ text: "" });
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save note.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft.text);
      setCopyMessage("Copied");
    } catch {
      setCopyMessage("Select the text and copy it manually.");
    }
  }

  // The interview can end while a save is waiting for its reply.
  const alreadySaved = notes.some((note) => note.requestId === draft.requestId);
  const content = (
    <>
      <p>Only you can see these notes.</p>
      {room?.live && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveNote();
          }}
        >
          <textarea
            aria-label="New private note"
            placeholder="Add an observation..."
            rows={3}
            maxLength={maxNoteLength}
            value={draft.text}
            readOnly={saving}
            onChange={(event) => {
              setDraft({ text: event.target.value });
              setSaveError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void saveNote();
              }
            }}
          />
          <div className="note-hint">
            <span>Ctrl / Cmd + Enter</span>
            <span>
              {draft.text.length} / {maxNoteLength}
            </span>
          </div>
          {saveError && <p role="alert">{saveError}</p>}
          <button disabled={!canSave}>
            {saving ? "Saving note..." : saveError ? "Retry save" : "Save note"}
          </button>
        </form>
      )}
      {ended && draft.text.trim() && !alreadySaved && (
        <div>
          <label>
            Unconfirmed draft
            <textarea readOnly value={draft.text} />
          </label>
          <button className="secondary" onClick={copyDraft}>
            Copy draft
          </button>
          <p role="status">{copyMessage}</p>
        </div>
      )}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={retry}>
            Retry loading notes
          </button>
        </p>
      ) : !data ? (
        <p role="status">Loading notes...</p>
      ) : notes.length === 0 ? (
        <p>No saved notes yet.</p>
      ) : (
        <ol aria-live="polite">
          {notes.map((note) => (
            <li key={note.id}>
              <time dateTime={note.createdAt}>
                {formatTime(note.elapsedMs)}
              </time>
              <p>{note.text}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );

  if (room) {
    return (
      <RoomPanel title={room.title} problem={room.problem} count={notes.length}>
        {room.live ? content : <p>Start the interview to add private notes.</p>}
      </RoomPanel>
    );
  }

  return (
    <aside className="private-notes" aria-label="Private notes">
      <h3>
        <LockKeyhole size={16} /> Private notes
      </h3>
      {content}
    </aside>
  );
}
