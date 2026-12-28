import type { Collection, WithId } from "mongodb";
import type { Note } from "../../shared/notes";
import type { NoteRecord } from "../db/mongo";

function toNote(record: WithId<NoteRecord>): Note {
  return {
    id: record._id.toHexString(),
    requestId: record.requestId,
    text: record.text,
    elapsedMs: record.elapsedMs,
    createdAt: record.createdAt.toISOString(),
  };
}

export function createNoteService(notes: Collection<NoteRecord>) {
  async function create(record: NoteRecord) {
    const result = await notes.insertOne(record);
    return toNote({ ...record, _id: result.insertedId });
  }

  async function findByRequestId(
    sessionId: string,
    ownerId: string,
    requestId: string,
  ) {
    const record = await notes.findOne({ sessionId, ownerId, requestId });
    return record && toNote(record);
  }

  async function list(sessionId: string, ownerId: string) {
    const records = await notes
      .find({ sessionId, ownerId })
      .sort({ elapsedMs: 1, _id: 1 })
      .toArray();
    return records.map(toNote);
  }

  function removeBySession(sessionId: string, ownerId: string) {
    return notes.deleteMany({ sessionId, ownerId });
  }

  return { create, findByRequestId, list, removeBySession };
}
