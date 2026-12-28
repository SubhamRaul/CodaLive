import type { Collection } from "mongodb";
import type { Note } from "../../shared/notes";
import { frameAt, type Replay, type ReplayEdit } from "../../shared/replay";
import type { EditRecord, SessionRecord } from "../db/mongo";

// Leave binary Yjs updates and internal IDs in MongoDB.
async function readEdits(edits: Collection<EditRecord>, sessionId: string) {
  return edits
    .find({ sessionId })
    .sort({ sequence: 1 })
    .project<ReplayEdit>({
      _id: 0,
      author: 1,
      sequence: 1,
      elapsedMs: 1,
      offset: 1,
      deleteCount: 1,
      insertedText: 1,
    })
    .toArray();
}

// A missing edit or an invalid range can change intermediate frames even if
// the last edit happens to restore the expected final code.
function hasValidHistory(replay: Replay) {
  let length = replay.initialCode.length;
  let previousTime = 0;
  let expectedSequence = 1;

  for (const edit of replay.edits) {
    if (edit.sequence !== expectedSequence) return false;
    if (
      !Number.isSafeInteger(edit.elapsedMs) ||
      edit.elapsedMs < previousTime ||
      edit.elapsedMs > replay.durationMs
    )
      return false;

    if (
      !Number.isSafeInteger(edit.offset) ||
      edit.offset < 0 ||
      !Number.isSafeInteger(edit.deleteCount) ||
      edit.deleteCount < 0 ||
      edit.offset + edit.deleteCount > length ||
      typeof edit.insertedText !== "string"
    )
      return false;

    length = length - edit.deleteCount + edit.insertedText.length;
    previousTime = edit.elapsedMs;
    expectedSequence++;
  }
  return true;
}

export async function buildReplay(
  room: SessionRecord,
  edits: Collection<EditRecord>,
  notes: Note[],
) {
  if (!room.startedAt || !room.endedAt || room.finalCode === undefined)
    return null;
  const durationMs = room.endedAt.getTime() - room.startedAt.getTime();
  if (!Number.isSafeInteger(durationMs) || durationMs < 0) return null;

  const replay: Replay = {
    title: room.title,
    problemStatement: room.problemStatement,
    language: room.language,
    durationMs,
    initialCode: "", // Every live editor currently starts empty.
    edits: await readEdits(edits, room._id),
    notes: notes.map(({ id, text, elapsedMs }) => ({ id, text, elapsedMs })),
  };

  if (!hasValidHistory(replay)) return null;
  const lastFrame = frameAt(replay, durationMs);
  if (lastFrame.code !== room.finalCode) return null;
  return replay;
}
