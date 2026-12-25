import type { Request, Response } from "express";

export function health(_req: Request, res: Response) {
  res.json({ status: "ok" });
}

export function createReadinessHandler(pingDatabase: () => Promise<void>) {
  return async function ready(_req: Request, res: Response) {
    try {
      await pingDatabase();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({
        error: { code: "DB_UNAVAILABLE", message: "Database unavailable" },
      });
    }
  };
}
