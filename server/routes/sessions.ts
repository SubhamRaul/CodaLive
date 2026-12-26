import { Router, type RequestHandler } from "express";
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

  router.get("/invites/:token", controller.previewInvite);

  router.use("/sessions", authenticate);
  router.post("/sessions", controller.create);
  router.get("/sessions", controller.list);
  router.get("/sessions/:id", checkOwner, controller.show);
  return router;
}
