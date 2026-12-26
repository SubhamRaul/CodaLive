import "dotenv/config";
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
import { createSessionService } from "./services/sessions";
import { sessionRoutes } from "./routes/sessions";
import { createAuthenticate } from "./middlewares/authenticate";

async function start() {
  const { MONGODB_URI, AUTH_SECRET } = process.env;
  if (!MONGODB_URI?.trim()) {
    console.error("Set MONGODB_URI in .env before starting CodaLive.");
    process.exit(1);
  }
  if (!AUTH_SECRET || AUTH_SECRET.trim().length < 32) {
    console.error("Set AUTH_SECRET in .env to at least 32 characters.");
    process.exit(1);
  }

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

  const db = database(MONGODB_URI);
  const { users, challenges, sessions } = await db.connect();
  const auth = createAuthService(users, challenges, createCodeSender());
  const authenticationRoutes = authRoutes(auth, AUTH_SECRET);

  const sessionService = createSessionService(sessions, AUTH_SECRET);
  const authenticate = createAuthenticate(AUTH_SECRET, auth);
  const interviewRoutes = sessionRoutes(sessionService, authenticate);

  const app = express();
  app.disable("x-powered-by");
  app.use("/api", api(db.ping, authenticationRoutes, interviewRoutes));
  // Next.js handles page requests after Express handles the API.
  const handle = web.getRequestHandler();
  app.use((req, res) => handle(req, res));
  const http = createServer(app);
  const io = attachSockets(http);
  http.listen(port, () => console.log("CodaLive listening on port", port));

  async function shutdown() {
    await io.close();
    await db.close();
    await web.close();
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
start().catch((err) => {
  console.error("Startup failed", err.name);
  process.exit(1);
});
