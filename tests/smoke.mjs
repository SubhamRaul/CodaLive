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
    const candidateCookie = joined.headers
      .getSetCookie()
      .find((value) => value.startsWith("candidateGrant="))
      .split(";")[0];
    async function preview(cookie) {
      const response = await fetch(url + "/api/invites/" + token, {
        headers: { cookie },
      });
      return (await response.json()).data;
    }
    const authorized = await preview(candidateCookie);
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
