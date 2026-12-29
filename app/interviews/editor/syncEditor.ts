import type { editor } from "monaco-editor";
import type { Socket } from "socket.io-client";
import * as Y from "yjs";
import type { MonacoBinding } from "y-monaco";
import type { pendingEdits } from "./pendingEdits";

// Each connection starts with a fresh document. Old local changes must not
// silently merge into the server snapshot after an outage.
export function syncEditor(
  editor: editor.IStandaloneCodeEditor,
  socket: Socket,
  connectionId: string,
  pending: ReturnType<typeof pendingEdits>,
  setStatus: (message: string) => void,
  setError: (message: string) => void,
) {
  const doc = new Y.Doc();
  let binding: MonacoBinding | undefined;
  let stopped = false;

  function connected() {
    return !stopped && socket.connected && socket.id === connectionId;
  }

  function lock() {
    editor.updateOptions({ readOnly: true });
  }

  function fail() {
    if (!connected()) return;
    lock();
    stopped = true;
    setStatus("Read only");
    setError(
      "Could not confirm your changes. Retry or copy your code before discarding edits.",
    );
  }

  function receive(update: ArrayBuffer) {
    if (connected()) Y.applyUpdate(doc, new Uint8Array(update), socket);
  }

  async function save(update: Uint8Array) {
    const accepted = await socket
      .timeout(10000)
      .emitWithAck("editor:update", update);
    if (!accepted) throw new Error("Edit rejected");
    if (connected()) pending.confirm(update);
  }

  async function send(update: Uint8Array, origin: unknown) {
    if (origin === socket || stopped) return;
    pending.add(update);
    if (!connected()) return;
    setStatus("Saving...");
    try {
      await save(update);
      if (connected() && !pending.list().length) setStatus("Saved");
    } catch {
      fail();
    }
  }

  async function restore() {
    lock();
    setStatus("Restoring code...");
    // CodeEditor has loaded Monaco in the browser before we import its binding.
    const { MonacoBinding } = await import("y-monaco");

    // Preserve the order of edits that depend on each other. Phase 8 deduplicates retries.
    for (const update of pending.list()) {
      if (!connected()) return;
      await save(update);
    }

    if (!connected()) return;
    // Subscribe first so changes arriving during the snapshot request are included too.
    socket.on("editor:update", receive);
    const snapshot = await socket.timeout(10000).emitWithAck("editor:sync");
    if (!connected()) return;
    if (!snapshot) return fail();
    receive(snapshot);
    const model = editor.getModel();
    if (!model) return fail();
    // The server accepts LF line endings so text offsets match on every OS.
    model.setEOL(0);
    binding = new MonacoBinding(doc.getText("code"), model, new Set([editor]));
    doc.on("update", send);
    editor.updateOptions({ readOnly: false });
    setStatus("Synced");
  }

  socket.on("disconnect", lock);
  restore().catch(fail);
  return () => {
    stopped = true;
    lock();
    socket.off("disconnect", lock);
    socket.off("editor:update", receive);
    binding?.destroy();
    doc.destroy();
  };
}
