// Run after npm run build. Only uses an isolated, disposable database.
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import jwt from "jsonwebtoken";
import { once } from "node:events";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import * as Y from "yjs";
import { io } from "socket.io-client";
import assert from "node:assert/strict";

const db = await MongoMemoryServer.create({
  binary: { version: "8.3.16" },
  instance: { launchTimeout: 60000 },
});
const uri = db.getUri("smoke");
const client = new MongoClient(uri);
const port = "36471";
const url = "http://127.0.0.1:" + port;
const secret = randomBytes(32).toString("hex");
const app = spawn(process.execPath, ["build/server/main.js", "--production"], {
  env: {
    ...process.env,
    PORT: port,
    APP_URL: url,
    RESEND_API_KEY: "",
    SMTP_HOST: "",
    MONGODB_URI: uri,
    AUTH_SECRET: secret,
  },
  stdio: "inherit",
});
try {
  const collection = client.db().collection("probe");
  const { insertedId } = await collection.insertOne({ ok: true });
  assert.equal((await collection.findOne({ _id: insertedId }))?.ok, true);
  for (let i = 0; i < 200; i++) {
    if (app.exitCode !== null) throw Error("Server exited");
    if (await fetch(url + "/api/health").catch(() => null)) break;
    await delay(300);
  }
  assert.equal((await fetch(url + "/api/ready")).status, 200);
  assert.match(await (await fetch(url)).text(), /CodaLive/);
  const socket = io(url, { transports: ["websocket"] });
  try {
    assert.equal(await socket.timeout(5000).emitWithAck("probe"), "ok");
  } finally {
    socket.close();
  }

  const ownerId = randomUUID();
  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  await client.db().collection("users").insertOne({
    _id: ownerId,
    email: "sample@example.com",
    emailVerified: true,
  });
  await client
    .db()
    .collection("sessions")
    .insertOne({
      _id: id,
      ownerId,
      title: "Demo",
      language: "python",
      durationMinutes: 1,
      status: "not_started",
      createdAt: new Date(),
      problemStatement: "Add two numbers",
      inviteHash: createHash("sha256").update(token).digest("hex"),
    });
  const joined = await fetch(url + "/api/invites/" + token + "/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Alex" }),
  });
  assert.equal(joined.status, 200);
  const grant = joined.headers
    .getSetCookie()
    .find((value) => value.startsWith("room_" + id + "="));
  assert.ok(grant);
  const ownerCookie = "session=" + jwt.sign({ sub: ownerId }, secret);
  function connect(role, cookie) {
    return io(url + "/room", {
      auth: { id, role },
      extraHeaders: { cookie },
      transports: ["websocket"],
      forceNew: true,
    });
  }
  function nextState(socket) {
    return once(socket, "room:state", {
      signal: AbortSignal.timeout(5000),
    }).then(([state]) => state);
  }
  const owner = connect("owner", ownerCookie);
  const candidate = connect("candidate", grant.split(";")[0]);
  const stranger = connect("candidate", "room_" + id + "=invalid");
  try {
    const [waiting] = await Promise.all([
      nextState(candidate),
      nextState(owner),
      once(stranger, "disconnect", { signal: AbortSignal.timeout(5000) }),
    ]);
    assert.equal(waiting.problemStatement, null);
    assert.equal(
      await candidate.timeout(5000).emitWithAck("room:start"),
      false,
    );
    assert.equal(
      await candidate.timeout(5000).emitWithAck("editor:sync"),
      null,
    );
    // A valid edit must be rejected even if a client bypasses the disabled editor.
    const early = new Y.Doc();
    early.getText("code").insert(0, "before start");
    for (const socket of [owner, candidate]) {
      const accepted = await socket
        .timeout(5000)
        .emitWithAck("editor:update", Y.encodeStateAsUpdate(early));
      assert.equal(accepted, false);
    }
    early.destroy();
    assert.equal(
      await client.db().collection("edits").countDocuments({ sessionId: id }),
      0,
    );
    function getReplay(cookie) {
      return fetch(url + "/api/sessions/" + id + "/replay", {
        headers: { cookie },
      });
    }
    assert.equal((await getReplay(ownerCookie)).status, 409);
    const notesUrl = url + "/api/sessions/" + id + "/notes";
    const input = { requestId: randomUUID(), text: "  Private observation  " };
    function postNote(cookie, body = input) {
      return fetch(notesUrl, {
        method: "POST",
        headers: { cookie, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }
    assert.equal((await postNote(ownerCookie)).status, 409);
    const live = nextState(candidate);
    assert.equal(await owner.timeout(5000).emitWithAck("room:start"), true);
    assert.equal((await live).problemStatement, "Add two numbers");
    assert.equal(await candidate.timeout(5000).emitWithAck("room:end"), false);
    assert.equal(
      await candidate
        .timeout(5000)
        .emitWithAck("editor:update", new Uint8Array([255])),
      false,
    );
    for (const invalid of [
      { ...input, text: " " },
      { ...input, text: "a".repeat(2001) },
      { ...input, requestId: "invalid" },
      { ...input, elapsedMs: 12345 },
    ]) {
      assert.equal((await postNote(ownerCookie, invalid)).status, 400);
    }
    const liveReplay = await getReplay(ownerCookie);
    assert.equal(liveReplay.status, 409);
    assert.equal((await liveReplay.json()).error.code, "NOT_ENDED");
    const created = await postNote(ownerCookie);
    assert.equal(created.status, 201);
    const note = (await created.json()).data;
    assert.equal(note.text, input.text.trim());
    assert.equal((await postNote(ownerCookie)).status, 200);
    assert.equal(
      (await postNote(ownerCookie, { ...input, text: "changed" })).status,
      409,
    );

    const otherId = randomUUID();
    await client.db().collection("users").insertOne({
      _id: otherId,
      email: "other@example.com",
      emailVerified: true,
    });
    const otherCookie = "session=" + jwt.sign({ sub: otherId }, secret);
    for (const [cookie, expected] of [
      [grant.split(";")[0], 401],
      [otherCookie, 404],
    ]) {
      const response = await fetch(notesUrl, { headers: { cookie } });
      assert.equal(response.status, expected);
      assert.equal((await response.text()).includes(note.text), false);
      assert.equal((await postNote(cookie)).status, expected);
    }
    const detail = await fetch(url + "/api/sessions/" + id, {
      headers: { cookie: ownerCookie },
    });
    assert.equal((await detail.text()).includes(note.text), false);
    console.log("Note validation and owner-only access passed");

    // Reject a real database insert in this disposable database only.
    const edits = client.db().collection("edits");
    const doc = new Y.Doc();
    doc.getText("code").insert(0, "print(42)");
    const update = Y.encodeStateAsUpdate(doc);
    const send = () =>
      candidate.timeout(5000).emitWithAck("editor:update", update);
    const received = [];
    owner.on("editor:update", (bytes) => received.push(bytes));
    await client
      .db()
      .command({ collMod: "edits", validator: { sessionId: { $ne: id } } });
    try {
      assert.equal(await send(), false);
      assert.equal(await edits.countDocuments({ sessionId: id }), 0);
      const check = new Y.Doc();
      Y.applyUpdate(
        check,
        await owner.timeout(5000).emitWithAck("editor:sync"),
      );
      assert.equal(check.getText("code").toString(), "");
      assert.equal(received.length, 0);
      check.destroy();
    } finally {
      await client.db().command({ collMod: "edits", validator: {} });
    }

    assert.equal(await send(), true);
    const saved = await edits.findOne({ sessionId: id });
    assert.equal(saved.sequence, 1);
    assert.equal(saved.insertedText, "print(42)");
    assert.equal(await send(), true);
    assert.equal(await edits.countDocuments({ sessionId: id }), 1);
    doc.destroy();

    const ownerEnded = nextState(owner);
    const ended = nextState(candidate);
    const result = await fetch(url + "/api/sessions/" + id + "/end", {
      method: "POST",
      headers: { cookie: ownerCookie },
    });
    assert.equal(result.status, 200);
    assert.equal((await ended).status, "ended");
    await ownerEnded;
    assert.equal(received.length, 1);
    const session = await client
      .db()
      .collection("sessions")
      .findOne({ _id: id });
    assert.equal(session.finalCode, "print(42)");
    const listed = await fetch(notesUrl, { headers: { cookie: ownerCookie } });
    assert.equal(listed.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await listed.json()).data, [note]);
    assert.equal(
      (await postNote(ownerCookie, { ...input, requestId: randomUUID() }))
        .status,
      409,
    );
    const candidateCookie = joined.headers
      .getSetCookie()
      .find((value) => value.startsWith("candidateGrant="))
      .split(";")[0];
    for (const [cookie, status] of [
      ["", 401],
      [candidateCookie + "; " + grant.split(";")[0], 401],
      [otherCookie, 404],
    ]) {
      const denied = await getReplay(cookie);
      assert.equal(denied.status, status);
      assert.equal("data" in (await denied.json()), false);
    }

    const response = await getReplay(ownerCookie);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const replay = (await response.json()).data;
    assert.equal(replay.durationMs, session.endedAt - session.startedAt);
    assert.equal(replay.initialCode, "");
    assert.deepEqual(replay.edits, [
      {
        sequence: 1,
        elapsedMs: saved.elapsedMs,
        author: "candidate",
        offset: 0,
        deleteCount: 0,
        insertedText: "print(42)",
      },
    ]);
    assert.deepEqual(replay.notes, [
      { id: note.id, elapsedMs: note.elapsedMs, text: note.text },
    ]);
    console.log("Replay restricted to the owner of an ended interview");

    async function preview(cookie) {
      const response = await fetch(url + "/api/invites/" + token, {
        headers: { cookie },
      });
      return (await response.json()).data;
    }
    const authorized = await preview(candidateCookie);
    assert.equal(JSON.stringify(authorized).includes(note.text), false);
    assert.equal(authorized.finalCode, "print(42)");
    assert.equal(authorized.seat, "closed");
    assert.equal(authorized.candidateName, null);
    for (const cookie of [
      "",
      "candidateGrant=" + randomBytes(32).toString("base64url"),
    ]) {
      const visitor = await preview(cookie);
      assert.equal(visitor.seat, "closed");
      assert.equal(visitor.roomId, null);
      assert.equal("finalCode" in visitor, false);
    }
    console.log("Final code restricted to the original candidate grant");

    // Damage only the disposable recording. Neither case should return a replay.
    for (const change of [
      { offset: 99 },
      { offset: 0, insertedText: "wrong" },
    ]) {
      await edits.updateOne({ sessionId: id }, { $set: change });
      const failed = await getReplay(ownerCookie);
      assert.equal(failed.status, 409);
      assert.equal((await failed.json()).error.code, "REPLAY_UNAVAILABLE");
    }
    console.log("Invalid ranges and mismatched final frames rejected");
    assert.equal(await send(), false);
    console.log("Failed write, duplicate delivery and manual end passed");
    assert.equal(await owner.timeout(5000).emitWithAck("editor:sync"), null);
  } finally {
    owner.close();
    candidate.close();
    stranger.close();
  }
  if (process.argv.includes("--editor")) {
    const { testEditor } = await import("./editor.mjs");
    await testEditor(client.db(), url, ownerId, ownerCookie);
  }
  console.log("Production smoke passed");
} finally {
  app.kill();
  await client.close();
  await db.stop();
}
