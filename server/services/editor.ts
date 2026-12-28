import { createHash } from "node:crypto";
import { Binary, type Collection } from "mongodb";
import * as Y from "yjs";
import type { EditRecord } from "../db/mongo";
import { describeChange } from "./recording";

type EditorState = {
  snapshot: Uint8Array;
  text: string;
  sequence: number;
  elapsedMs: number;
};

function prepareEdit(current: EditorState, update: Uint8Array) {
  // Only plain text belongs in the code editor.
  for (const item of Y.decodeUpdate(update).structs) {
    if (
      !(item instanceof Y.Item) ||
      !(item.content instanceof Y.ContentString) ||
      item.content.str.includes("\r") ||
      item.parentSub !== null
    )
      throw new Error("Invalid code edit");
  }

  // Validate on a temporary document. Other participants still see the last saved state.
  const doc = new Y.Doc();
  try {
    const code = doc.getText("code");
    Y.applyUpdate(doc, current.snapshot);
    Y.applyUpdate(doc, update);
    if (doc.share.size !== 1 || doc.store.pendingStructs || doc.store.pendingDs)
      throw new Error("Incomplete or unrelated edit");
    const snapshot = Y.encodeStateAsUpdate(doc);
    if (snapshot.byteLength > 512 * 1024) throw new Error("Room too large");
    return { snapshot, text: code.toString() };
  } finally {
    doc.destroy();
  }
}

export function createEditor(edits: Collection<EditRecord>) {
  const cache = new Map<string, EditorState>();

  // First visit after a restart: rebuild the document with its original Yjs IDs.
  async function read(sessionId: string) {
    const cached = cache.get(sessionId);
    if (cached) return cached;

    const doc = new Y.Doc();
    try {
      const code = doc.getText("code");
      let sequence = 0;
      let elapsedMs = 0;
      const history = edits.find({ sessionId }).sort({ sequence: 1 });
      for await (const edit of history) {
        if (edit.sequence !== sequence + 1) throw new Error("Missing edit");
        Y.applyUpdate(doc, edit.update.value());
        sequence = edit.sequence;
        elapsedMs = edit.elapsedMs;
      }
      const state = {
        snapshot: Y.encodeStateAsUpdate(doc),
        text: code.toString(),
        sequence,
        elapsedMs,
      };
      // This is for reconnect or restart the server => 
      // then cache is empty and every read request goes to rebuild it from DB
      // but with cache.set here one read sets it back to cache
      cache.set(sessionId, state);
      return state;
    } finally {
      doc.destroy();
    }
  }

  // Called inside the room queue. Return false for an already saved delivery.
  async function record(
    sessionId: string,
    update: Uint8Array,
    elapsedMs: number,
    author: "owner" | "candidate",
  ) {
    if (!(update instanceof Uint8Array) || update.byteLength > 128 * 1024)
      throw new Error("Invalid edit size");

    // A retry of the same Yjs bytes has the same ID, even after a restart.
    const updateId = createHash("sha256").update(update).digest("hex");
    const existing = await edits.findOne(
      { sessionId, updateId },
      { projection: { _id: 1 } },
    );
    if (existing) return false;

    const current = await read(sessionId);
    const next = prepareEdit(current, update);
    const sequence = current.sequence + 1;
    const change = describeChange(current.text, next.text);
    // Keep timestamps ordered even if the server clock moves backwards.
    const time = Math.max(current.elapsedMs, elapsedMs);

    try {
      await edits.insertOne(
        {
          sessionId,
          updateId,
          author,
          sequence,
          elapsedMs: time,
          ...change,
          update: new Binary(update),
        },
        { writeConcern: { w: "majority" } },
      );
    } catch (error) {
      // A lost database reply can leave the write outcome unknown. Reload on next use.
      cache.delete(sessionId);
      throw error;
    }
    cache.set(sessionId, { ...next, sequence, elapsedMs: time });
    return true;
  }

  return { read, record, clear: (id: string) => cache.delete(id) };
}
