import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { createSessionController } from "../controllers/sessionController";
import { requireSessionOwner } from "../middlewares/requireSessionOwner";
import type { SessionService } from "../services/sessions";

export function sessionRoutes(
  sessions: SessionService,
  authenticate: RequestHandler,
) {
  const router = Router();
  const controller = createSessionController(sessions);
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
  
  router.post("/sessions", emailLimit, controller.create);
  router.post(
    "/sessions/:id/resend",
    checkOwner,
    emailLimit,
    controller.resendInvite,
  );
  router.delete("/sessions/:id", checkOwner, controller.remove);
  router.get("/sessions", controller.list);
  router.get("/sessions/:id", checkOwner, controller.show);
  return router;
}
