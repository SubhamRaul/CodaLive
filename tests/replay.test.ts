import assert from "node:assert/strict";
import test from "node:test";
import {
  applyEdit,
  frameAt,
  typingStarts,
  type Replay,
} from "../shared/replay";

const empty: Replay = {
  title: "Demo",
  problemStatement: "Demo problem",
  language: null,
  durationMs: 5000,
  initialCode: "",
  edits: [],
  notes: [],
};

test("empty history preserves the starting text, even for a zero-length interview", () => {
  assert.deepEqual(frameAt(empty, 0), { code: "", notes: [] });
  assert.equal(
    frameAt({ ...empty, durationMs: 0, initialCode: "start" }, 100).code,
    "start",
  );
});

const recording: Replay = {
  ...empty,
  edits: [
    {
      sequence: 1,
      elapsedMs: 1000,
      offset: 0,
      deleteCount: 0,
      insertedText: "Hello World",
    },
    {
      sequence: 2,
      elapsedMs: 2000,
      offset: 6,
      deleteCount: 5,
      insertedText: "Java",
    },
    {
      sequence: 3,
      elapsedMs: 2000,
      offset: 10,
      deleteCount: 0,
      insertedText: "Script",
    },
    {
      sequence: 4,
      elapsedMs: 4000,
      offset: 0,
      deleteCount: 6,
      insertedText: "",
    },
  ],
  notes: [
    { id: "a", elapsedMs: 1500, text: "First observation" },
    { id: "b", elapsedMs: 2000, text: "Second observation" },
  ],
};

test("equal timestamps include all edits in sequence", () => {
  assert.equal(frameAt(recording, 999).code, "");
  assert.equal(frameAt(recording, 1000).code, "Hello World");
  assert.deepEqual(frameAt(recording, 1999), {
    code: "Hello World",
    notes: recording.notes,
  });
  assert.deepEqual(frameAt(recording, 2000), {
    code: "Hello JavaScript",
    notes: recording.notes,
  });
});

test("seeking changes the code but keeps every note available", () => {
  const last = frameAt(recording, recording.durationMs);
  assert.deepEqual(frameAt(recording, 0).notes, recording.notes);
  assert.equal(last.code, "JavaScript");
  assert.deepEqual(frameAt(recording, 1000), {
    code: "Hello World",
    notes: recording.notes,
  });
  assert.deepEqual(frameAt(recording, -1), {
    code: "",
    notes: recording.notes,
  });
  assert.deepEqual(frameAt(recording, 9000), last);
});

test("replacement uses UTF-16 offsets, including emoji and newlines", () => {
  const edit = {
    sequence: 1,
    elapsedMs: 0,
    offset: 2,
    deleteCount: 2,
    insertedText: "\n\u{1f603}",
  };
  assert.equal(applyEdit("\u{1f600}AB!", edit), "\u{1f600}\n\u{1f603}!");
  assert.equal(
    frameAt({ ...empty, initialCode: "abcd", edits: [edit] }, 0).code,
    "ab\n\u{1f603}",
  );
});

test("candidate markers skip unknown authors and group continuous typing", () => {
  const edit = recording.edits[0];
  assert.deepEqual(
    typingStarts([
      edit,
      { ...edit, author: "owner", elapsedMs: 1500 },
      { ...edit, author: "candidate", elapsedMs: 2000 },
      { ...edit, author: "candidate", elapsedMs: 2500 },
      { ...edit, author: "candidate", elapsedMs: 7500 },
      { ...edit, author: "owner", elapsedMs: 7600 },
      { ...edit, author: "candidate", elapsedMs: 7700 },
    ]),
    [2000, 7500, 7700],
  );
});
