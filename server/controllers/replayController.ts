import type { RequestHandler } from "express";
import type { Lifecycle } from "../services/lifecycle";

export function createReplayController(rooms: Lifecycle): RequestHandler {
  return async function showReplay(_req, res) {
    res.set("Cache-Control", "private, no-store");
    const result = await rooms.getReplay(
      res.locals.session.id,
      res.locals.user.id,
    );

    if (result.kind === "missing") {
      res.status(404).json({
        error: { code: "SESSION_NOT_FOUND", message: "Interview not found" },
      });
      return;
    }
    if (result.kind === "not_ended") {
      res.status(409).json({
        error: {
          code: "NOT_ENDED",
          message: "Replay is available after the interview ends.",
        },
      });
      return;
    }
    if (result.kind === "unavailable") {
      res.status(409).json({
        error: {
          code: "REPLAY_UNAVAILABLE",
          message: "The recording could not be verified.",
        },
      });
      return;
    }
    res.json({ data: result.replay });
  };
}
