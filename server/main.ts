import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import next from "next";
import { z } from "zod";
import { database } from "./db/mongo";
import { api } from "./routes/api";
import { attachSockets } from "./sockets";

async function start() {
  const port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(process.env.PORT ?? 3000);
  const dev =
    !process.argv.includes("--production") &&
    process.env.NODE_ENV !== "production";
  const web = next({ dev, port });
  await web.prepare();
  const temporary =
    dev && process.argv.includes("--temporary-db")
      ? await (
          await import("mongodb-memory-server-core")
        ).MongoMemoryServer.create({ binary: { version: "8.3.16" } })
      : undefined;
  const db = database(temporary?.getUri("codalive") ?? process.env.MONGODB_URI);
  const app = express();
  app.disable("x-powered-by");
  app.use("/api", api(db.ping));
  const handle = web.getRequestHandler();
  app.use((req, res) => handle(req, res));
  const http = createServer(app);
  const io = attachSockets(http);
  http.listen(port, () => console.log("CodaLive listening on port", port));
  async function shutdown() {
    await io.close();
    await db.close();
    await temporary?.stop();
    await web.close();
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
start().catch((err) => {
  console.error("Startup failed", err.name);
  process.exit(1);
});
