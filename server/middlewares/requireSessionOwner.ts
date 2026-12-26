import type { RequestHandler } from "express";
import { z } from "zod";
import type { SessionService } from "../services/sessions";

export function requireSessionOwner(sessions: SessionService): RequestHandler {
  return async (req, res, next) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const session = await sessions.findOwned(res.locals.user.id, id);
    // A missing session and someone else's session give the same response.
    if (!session) {
      res.status(404).json({
        error: { code: "SESSION_NOT_FOUND", message: "Interview not found" },
      });
      return;
    }
    res.locals.session = session;
    next();
  };
}
