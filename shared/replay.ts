import type { EditorLanguage } from "./sessions";

export type ReplayEdit = {
  author?: "owner" | "candidate";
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
  problemStatement: string;
  language: EditorLanguage | null;
  durationMs: number;
  initialCode: string;
  edits: ReplayEdit[];
  notes: ReplayNote[];
};

// A typing session begins after five seconds of silence or a change of author.
// Older recordings have no author, so we leave those edits unmarked.
export function typingStarts(edits: ReplayEdit[]) {
  const times: number[] = [];
  let previous: ReplayEdit | undefined;
  for (const edit of edits) {
    if (!edit.insertedText && edit.deleteCount === 0) continue;
    const justStarted =
      previous?.author !== "candidate" ||
      edit.elapsedMs - previous.elapsedMs >= 5000;
    if (edit.author === "candidate" && justStarted) times.push(edit.elapsedMs);
    previous = edit;
  }
  return times;
}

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

  // Only the code changes with time. Every note is a shortcut to its timestamp.
  return { code, notes: replay.notes };
}
