import * as Y from "yjs";

export function createEditor() {
  // Each room keeps its own Yjs history, including edits needed by late joiners.
  const snapshots = new Map<string, Uint8Array>();

  const empty = Y.encodeStateAsUpdate(new Y.Doc());

  function read(id: string) {
    return snapshots.get(id) ?? empty;
  }

  function apply(id: string, update: Uint8Array) {
    if (!(update instanceof Uint8Array) || update.byteLength > 128 * 1024)
      throw new Error("Invalid edit size");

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

    // Try the change on a copy so a malformed update cannot damage the room.
    const doc = new Y.Doc();
    try {
      doc.getText("code");
      Y.applyUpdate(doc, read(id));
      Y.applyUpdate(doc, update);
      if (
        doc.share.size !== 1 ||
        doc.store.pendingStructs ||
        doc.store.pendingDs
      )
        throw new Error("Incomplete or unrelated edit");
      const snapshot = Y.encodeStateAsUpdate(doc);
      if (snapshot.byteLength > 512 * 1024) throw new Error("Room too large");
      snapshots.set(id, snapshot);
    } finally {
      doc.destroy();
    }
  }

  return { read, apply, clear: (id: string) => snapshots.delete(id) };
}
