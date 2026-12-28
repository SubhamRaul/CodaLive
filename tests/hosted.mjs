// Public checks only. No login, email, or changes to hosted interviews.
import assert from "node:assert/strict";
import { io } from "socket.io-client";

const url = "https://codalive.onrender.com";

async function checkPage(path, expectedStatus) {
  // Allow time for a sleeping instance to wake up.
  const response = await fetch(url + path, { signal: AbortSignal.timeout(90000) });
  assert.equal(response.status, expectedStatus, path);
  console.log(path, response.status);
  return response.text();
}

await checkPage("/api/health", 200);
await checkPage("/api/ready", 200);
assert.match(await checkPage("/", 200), /CodaLive/);
await checkPage("/api/sessions", 401);

const socket = io(url, { transports: ["websocket"], reconnection: false });
try {
  const reply = await socket.timeout(15000).emitWithAck("probe");
  assert.equal(reply, "ok");
  console.log("Hosted WebSocket probe passed");
} finally {
  socket.close();
}
