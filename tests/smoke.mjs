// Run after npm run build. Only uses an isolated, disposable database.
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { io } from "socket.io-client";
import assert from "node:assert/strict";

const db = await MongoMemoryServer.create({ binary: { version: "8.3.16" } });
const uri = db.getUri("smoke");
const client = new MongoClient(uri);
const port = "36471";
const url = "http://127.0.0.1:" + port;
const app = spawn(process.execPath, ["build/server/main.js", "--production"], {
  env: {
    ...process.env,
    PORT: port,
    MONGODB_URI: uri,
    AUTH_SECRET: randomBytes(32).toString("hex"),
  },
  stdio: "inherit",
});
try {
  const collection = client.db().collection("probe");
  const { insertedId } = await collection.insertOne({ ok: true });
  assert.equal((await collection.findOne({ _id: insertedId }))?.ok, true);
  for (let i = 0; i < 50; i++) {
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
  console.log("Production smoke passed");
} finally {
  app.kill();
  await client.close();
  await db.stop();
}
