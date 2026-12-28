import type { EditorLanguage } from "./sessions";

export type ReplayEdit = {
  sequence: number;
  elapsedMs: number;
  offset: number;
  deleteCount: number;
  insertedText: string;
};

export type ReplayNote = {
  id: string;
  elapsedMs: number;
  text: string;
};

export type Replay = {
  title: string;
  language: EditorLanguage | null;
  durationMs: number;
  initialCode: string;
  edits: ReplayEdit[];
  notes: ReplayNote[];
};

// One replacement covers insertion (deleteCount = 0) and deletion (insertedText = "").
export function applyEdit(code: string, edit: ReplayEdit) {
  const before = code.slice(0, edit.offset);
  const after = code.slice(edit.offset + edit.deleteCount);
  return before + edit.insertedText + after;
}

export function frameAt(replay: Replay, timeMs: number) {
  const position = Math.max(0, Math.min(timeMs, replay.durationMs));
  // Starting over makes backward jumps work without undoing individual edits.
  let code = replay.initialCode;
  for (const edit of replay.edits) {
    if (edit.elapsedMs > position) break;
    code = applyEdit(code, edit);
  }

  const notes = replay.notes.filter((note) => note.elapsedMs <= position);
  return { code, notes };
}
