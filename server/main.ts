import "dotenv/config";
import { randomBytes } from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import next from "next";
import { z } from "zod";
import { database } from "./db/mongo";
import { api } from "./routes/api";
import { attachSockets } from "./sockets";
import { createAuthService } from "./services/auth";
import { createCodeSender } from "./services/email";
import { authRoutes } from "./routes/auth";

async function startTemporaryDatabase() {
  const { MongoMemoryServer } = await import("mongodb-memory-server-core");
  return MongoMemoryServer.create({ binary: { version: "8.3.16" } });
}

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

  const useTemporaryDatabase = dev && process.argv.includes("--temporary-db");
  const temporary = useTemporaryDatabase
    ? await startTemporaryDatabase()
    : undefined;
  const uri = temporary?.getUri("codalive") ?? process.env.MONGODB_URI;
  const db = database(uri);

  const authSecret = process.env.AUTH_SECRET;
  if (
    process.env.NODE_ENV === "production" &&
    (!authSecret || authSecret.length < 32)
  ) {
    throw new Error(
      "AUTH_SECRET must contain at least 32 characters in production",
    );
  }
  const sessionSecret = authSecret ?? randomBytes(32).toString("hex");

  let authenticationRoutes;
  if (uri) {
    const collections = await db.connect();
    const auth = createAuthService(
      collections.users,
      collections.challenges,
      createCodeSender(),
    );
    authenticationRoutes = authRoutes(auth, sessionSecret);
  }

  const app = express();
  app.disable("x-powered-by");
  app.use("/api", api(db.ping, authenticationRoutes));
  // Next.js handles page requests after Express handles the API.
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
