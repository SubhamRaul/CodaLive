import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import type { EditRecord, NoteRecord, SessionRecord } from "../server/db/mongo";
import { createLifecycle } from "../server/services/lifecycle";
import { hashInvite } from "../server/services/sessions";

test("room permissions, manual end and delayed expiry", async (t) => {
  const db = await MongoMemoryServer.create({
    binary: { version: "8.3.16" },
    instance: { launchTimeout: 60000 },
  });
  const client = new MongoClient(db.getUri());
  t.after(async () => {
    await client.close();
    await db.stop();
  });
  const sessions = client.db().collection<SessionRecord>("sessions");
  let time = 1000;
  const edits = client.db().collection<EditRecord>("edits");
  const notes = client.db().collection<NoteRecord>("notes");
  const rooms = createLifecycle(sessions, edits, notes, () => time);
  const ownerId = randomUUID();
  const candidate = { grant: "candidate" };
  async function createRoom() {
    const id = randomUUID();
    await sessions.insertOne({
      _id: id,
      ownerId,
      title: "Example",
      durationMinutes: 1,
      language: "javascript",
      problemStatement: "Add two numbers",
      inviteHash: randomUUID(),
      createdAt: new Date(),
      status: "not_started",
      candidate: {
        name: "Alex",
        grantHash: hashInvite(candidate.grant),
        joinedAt: new Date(),
      },
    });
    return id;
  }

  const id = await createRoom();
  const save = async () => {};
  assert.equal(await rooms.join(id, { grant: "wrong" }), null);
  assert.equal(await rooms.join(id, { ownerId: "another" }), null);
  assert.equal(await rooms.change(id, "another", "start"), null);
  assert.equal(await rooms.runEdit(id, candidate, save), false);
  const starts = await Promise.all([
    rooms.change(id, ownerId, "start"),
    rooms.change(id, ownerId, "start"),
  ]);
  assert.equal(starts.filter(Boolean).length, 1);
  assert.equal((await rooms.join(id, candidate))?.deadline, 61000);
  assert.equal(await rooms.runEdit(id, candidate, save), true);
  assert.equal(await rooms.runEdit(id, { grant: "wrong" }, save), false);
  assert.equal(await rooms.change(id, "another", "end"), null);
  time = 2000;
  const end = rooms.change(id, ownerId, "end");
  const edit = rooms.runEdit(id, candidate, save);
  assert.equal((await end)?.endedAt, time);
  assert.equal(await edit, false);
  assert.equal(await rooms.change(id, ownerId, "start"), null);
  const empty = await rooms.getReplay(id, ownerId);
  assert.equal(empty.kind, "ready");
  assert.equal(empty.replay.durationMs, 1000);
  assert.deepEqual(empty.replay.edits, []);
  assert.equal((await rooms.getReplay(id, "another")).kind, "missing");

  // No timer has fired. The edit itself must enforce the deadline.
  const late = await createRoom();
  const unattended = await createRoom();
  await rooms.change(late, ownerId, "start");
  await rooms.change(unattended, ownerId, "start");
  time += 60_000;
  assert.equal(
    await rooms.runEdit(late, candidate, async () => assert.fail("late save")),
    false,
  );
  assert.equal((await sessions.findOne({ _id: late }))?.status, "ended");
  time += 3000;
  await rooms.expireDue();
  assert.equal(
    (await sessions.findOne({ _id: unattended }))?.endedAt?.getTime(),
    time - 3000,
  );
});
