import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import * as Y from "yjs";
import { frameAt } from "../shared/replay";
import { database } from "../server/db/mongo";
import { createLifecycle } from "../server/services/lifecycle";
import { describeChange } from "../server/services/recording";

test("replacements preserve shared text and whole Unicode characters", () => {
  assert.deepEqual(describeChange("abc123xyz", "abc45xyz"), {
    offset: 3,
    deleteCount: 3,
    insertedText: "45",
  });
  assert.deepEqual(describeChange("a\u{1f600}b", "a\u{1f603}b"), {
    offset: 1,
    deleteCount: 2,
    insertedText: "\u{1f603}",
  });
});

test("record in order, recover after restart and rebuild final text at expiry", async (t) => {
  const mongo = await MongoMemoryServer.create({
    binary: { version: "8.3.16" },
    instance: { launchTimeout: 60000 },
  });
  const db = database(mongo.getUri());
  t.after(async () => {
    await db.close();
    await mongo.stop();
  });
  const { sessions, edits, notes } = await db.connect();
  const id = randomUUID();
  const ownerId = randomUUID();
  await sessions.insertOne({
    _id: id,
    ownerId,
    title: "Test",
    durationMinutes: 1,
    language: null,
    problemStatement: "Demo",
    inviteHash: randomUUID(),
    createdAt: new Date(),
    status: "not_started",
  });
  let time = 1000;
  const rooms = createLifecycle(sessions, edits, notes, () => time);
  await rooms.change(id, ownerId, "start");

  const doc = new Y.Doc();
  const code = doc.getText("code");
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  code.insert(0, "Hello \u{1f600}");
  doc.transact(() => {
    code.delete(6, 2);
    code.insert(6, "\u{1f603}");
  });
  code.delete(0, 6);

  // Queue all edits together at the same server time, including a repeated delivery.
  time += 200;
  const results: boolean[] = [];
  const deliveries = [...updates, updates[0]];
  await Promise.all(
    deliveries.map((update) =>
      rooms.runEdit(id, { ownerId }, async (elapsedMs) => {
        results.push(await rooms.editor.record(id, update, elapsedMs, "owner"));
      }),
    ),
  );
  assert.deepEqual(results, [true, true, true, false]);

  const restarted = createLifecycle(sessions, edits, notes, () => time);
  assert.equal((await restarted.editor.read(id)).text, code.toString());
  time += 100;
  code.insert(2, "\nDone");
  await restarted.runEdit(id, { ownerId }, async (elapsedMs) => {
    await restarted.editor.record(id, updates[3], elapsedMs, "owner");
  });
  time += 60_000;
  await restarted.expireDue();

  const history = await edits
    .find({ sessionId: id })
    .sort({ sequence: 1 })
    .toArray();
  assert.deepEqual(
    history.map((edit) => edit.sequence),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    history.map((edit) => edit.elapsedMs),
    [200, 200, 200, 300],
  );

  // Replay using only text edits. No Yjs calls or saved snapshots are needed.
  let replay = "";
  const frames = [];
  for (const { offset, deleteCount, insertedText } of history) {
    replay =
      replay.slice(0, offset) +
      insertedText +
      replay.slice(offset + deleteCount);
    frames.push(replay);
  }
  assert.deepEqual(frames, [
    "Hello \u{1f600}",
    "Hello \u{1f603}",
    "\u{1f603}",
    "\u{1f603}\nDone",
  ]);
  const ended = await sessions.findOne({ _id: id });
  assert.equal(ended?.status, "ended");
  assert.equal(ended.finalCode, code.toString());
  assert.equal(replay, ended.finalCode);
  const result = await restarted.getReplay(id, ownerId);
  assert.equal(result.kind, "ready");
  assert.equal(result.replay.durationMs, 60_000);
  assert.equal(frameAt(result.replay, 200).code, frames[2]);
  assert.equal(frameAt(result.replay, 60_000).code, ended.finalCode);

  // A gap in the sequence must still make the recording unavailable.
  await edits.updateOne(
    { sessionId: id, sequence: 4 },
    { $set: { sequence: 5 } },
  );
  assert.equal((await restarted.getReplay(id, ownerId)).kind, "unavailable");
  assert.equal(await restarted.remove(ownerId, id), true);
  assert.equal(await edits.countDocuments({ sessionId: id }), 0);
  doc.destroy();
});
