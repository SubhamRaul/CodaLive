import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { createAuthController } from "../controllers/authController";
import { createAuthenticate } from "../middlewares/authenticate";
import type { AuthService } from "../services/auth";

export function authRoutes(auth: AuthService, secret: string) {
  const controller = createAuthController(auth, secret);
  const router = Router();
  const authenticate = createAuthenticate(secret, auth);
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: { code: "RATE_LIMITED", message: "Try again in a few minutes" },
    },
  });

  router.post("/signup", authLimiter, controller.signup);
  router.post("/verify", authLimiter, controller.verify);
  router.post("/resend", authLimiter, controller.resend);
  router.post("/google", authLimiter, controller.google);
  router.post("/login", authLimiter, controller.login);
  router.post("/logout", controller.logout);
  router.get("/me", authenticate, controller.profile);
  return router;
}
