import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { database } from "../server/db/mongo";
import { createLifecycle } from "../server/services/lifecycle";

test("private notes use the room clock and survive retries and restarts", async (t) => {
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
  const owner = randomUUID();
  const other = randomUUID();
  await sessions.insertOne({
    _id: id,
    ownerId: owner,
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
  const input = { text: "Explained edge cases", requestId: randomUUID() };
  assert.equal((await rooms.addNote(id, owner, input)).kind, "closed");
  await rooms.change(id, owner, "start");
  time += 12345;
  assert.equal((await rooms.addNote(id, other, input)).kind, "missing");

  // A duplicate arrives before the first save finishes.
  const [first, retry] = await Promise.all([
    rooms.addNote(id, owner, input),
    rooms.addNote(id, owner, input),
  ]);
  assert.equal(first.kind, "created");
  assert.equal(retry.kind, "existing");
  assert.deepEqual(retry.note, first.note);
  assert.equal(first.note.elapsedMs, 12345);
  assert.equal(first.note.createdAt, new Date(time).toISOString());
  const changed = { ...input, text: "Different text" };
  assert.equal((await rooms.addNote(id, owner, changed)).kind, "conflict");

  // The same millisecond can contain two different notes.
  await rooms.addNote(id, owner, { text: "Second", requestId: randomUUID() });
  time += 100;
  await rooms.addNote(id, owner, { text: "Third", requestId: randomUUID() });
  const restarted = createLifecycle(sessions, edits, notes, () => time);
  const saved = await restarted.listNotes(id, owner);
  assert.deepEqual(
    saved.map((note) => note.text),
    [input.text, "Second", "Third"],
  );
  assert.deepEqual(await restarted.listNotes(id, other), []);
  assert.deepEqual(await restarted.listNotes(randomUUID(), owner), []);

  time = 61000; // Deadline reached, but the background timer hasn't fired.
  const late = { text: "Too late", requestId: randomUUID() };
  assert.equal((await restarted.addNote(id, owner, late)).kind, "closed");
  assert.equal((await sessions.findOne({ _id: id }))?.status, "ended");
  assert.deepEqual(await restarted.addNote(id, owner, input), retry);
  assert.equal(await restarted.remove(other, id), false);
  assert.deepEqual(await restarted.listNotes(id, owner), saved);
  assert.equal(await restarted.remove(owner, id), true);
  assert.equal(await notes.countDocuments({ sessionId: id }), 0);
});
