import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { createServer } from "node:http";
import { io } from "socket.io-client";
import { api } from "../server/routes/api";
import { attachSockets } from "../server/sockets";

test("health, readiness, errors and socket acknowledgement", async (t) => {
  let available = false;
  const server = createServer(
    express().use(
      "/api",
      api(async () => {
        if (!available) throw new Error("private details");
      }),
    ),
  );
  const sockets = attachSockets(server);
  t.after(async () => {
    await sockets.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const url = "http://127.0.0.1:" + addr.port;
  assert.equal((await fetch(url + "/api/health")).status, 200);
  const down = await fetch(url + "/api/ready");
  assert.equal(down.status, 503);
  assert.deepEqual(await down.json(), {
    error: { code: "DB_UNAVAILABLE", message: "Database unavailable" },
  });
  available = true;
  assert.equal((await fetch(url + "/api/ready")).status, 200);
  assert.equal((await fetch(url + "/api/missing")).status, 404);
  const bad = await fetch(url + "/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "BAD_REQUEST");
  const socket = io(url, { transports: ["websocket"], reconnection: false });
  try {
    assert.equal(await socket.timeout(4000).emitWithAck("probe"), "ok");
  } finally {
    socket.close();
  }
});
