import type { Lifecycle } from "../services/lifecycle";
import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { createNoteController } from "../controllers/noteController";
import { createReplayController } from "../controllers/replayController";
import { createSessionController } from "../controllers/sessionController";
import { requireSessionOwner } from "../middlewares/requireSessionOwner";
import type { SessionService } from "../services/sessions";

export function sessionRoutes(
  sessions: SessionService,
  authenticate: RequestHandler,
  rooms: Lifecycle,
) {
  const router = Router();
  const controller = createSessionController(sessions, rooms);
  const notes = createNoteController(rooms);
  const checkOwner = requireSessionOwner(sessions);

  const emailLimit = rateLimit({
    windowMs: 60_000,
    limit: 10,
    keyGenerator: (_req, res) => res.locals.user.id,
    message: {
      error: {
        code: "RATE_LIMITED",
        message: "Too many invitations. Try again in a minute.",
      },
    },
  });

  router.get("/invites/:token", controller.previewInvite);
  router.post("/invites/:token/join", controller.join);

  router.use("/sessions", authenticate);

  router.get("/sessions/:id/replay", checkOwner, createReplayController(rooms));
  router.get("/sessions/:id/notes", checkOwner, notes.list);
  router.post("/sessions/:id/notes", checkOwner, notes.create);
  router.post("/sessions", emailLimit, controller.create);
  router.post(
    "/sessions/:id/resend",
    checkOwner,
    emailLimit,
    controller.resendInvite,
  );
  for (const action of ["start", "end"] as const) {
    router.post("/sessions/:id/" + action, checkOwner, async (_req, res) => {
      const state = await rooms.change(
        res.locals.session.id,
        res.locals.user.id,
        action,
      );
      if (!state) {
        res
          .status(409)
          .json({
            error: {
              code: "INVALID_STATE",
              message: "Cannot " + action + " this interview.",
            },
          });
        return;
      }
      res.json({ data: state });
    });
  }
  router.delete("/sessions/:id", checkOwner, controller.remove);
  router.get("/sessions", controller.list);
  router.get("/sessions/:id", checkOwner, controller.show);
  return router;
}
