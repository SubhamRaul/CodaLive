import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";

export function api(ping: () => Promise<void>) {
  const router = express.Router();
  router.use(express.json({ limit: "64kb" }));
  router.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  router.get("/ready", async (_req, res) => {
    try {
      await ping();
      res.json({ status: "ready" });
    } catch {
      res
        .status(503)
        .json({
          error: { code: "DB_UNAVAILABLE", message: "Database unavailable" },
        });
    }
  });
  router.use((_req, res) => {
    res
      .status(404)
      .json({ error: { code: "NOT_FOUND", message: "Unknown API route" } });
  });
  const handle: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof z.ZodError) {
      res
        .status(400)
        .json({
          error: {
            code: "INVALID_INPUT",
            message: "Invalid request",
            fields: err.flatten().fieldErrors,
          },
        });
      return;
    }
    if (err.status >= 400 && err.status < 500) {
      res
        .status(err.status)
        .json({
          error: {
            code: "BAD_REQUEST",
            message:
              err.type === "entity.parse.failed"
                ? "Malformed JSON"
                : "Invalid request",
          },
        });
      return;
    }
    res
      .status(500)
      .json({
        error: { code: "INTERNAL_ERROR", message: "Unexpected server error" },
      });
  };
  router.use(handle);
  return router;
}
