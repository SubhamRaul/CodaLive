import express, { type Router } from "express";
import {
  health,
  createReadinessHandler,
} from "../controllers/healthController";
import { handleError, routeNotFound } from "../middlewares/errorHandler";

export function api(pingDatabase: () => Promise<void>, authRoutes?: Router) {
  const router = express.Router();
  router.use(express.json({ limit: "64kb" }));
  router.get("/health", health);
  router.get("/ready", createReadinessHandler(pingDatabase));
  if (authRoutes) router.use("/auth", authRoutes);

  // Express checks routes in order. These handlers must come last.
  router.use(routeNotFound);
  router.use(handleError);
  return router;
}
