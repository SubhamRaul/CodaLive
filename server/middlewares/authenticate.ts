import type { RequestHandler, Response } from "express";
import { parse } from "cookie";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { AuthService } from "../services/auth";

const tokenSchema = z.object({ sub: z.string().uuid() });

export function readUserId(token: string, secret: string) {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    return tokenSchema.parse(payload).sub;
  } catch {
    return null;
  }
}

function requireSignIn(res: Response) {
  res.status(401).json({
    error: { code: "UNAUTHENTICATED", message: "Sign in to continue" },
  });
}

export function createAuthenticate(
  secret: string,
  auth: AuthService,
): RequestHandler {
  return async function authenticate(req, res, next) {
    const token = parse(req.headers.cookie ?? "").session;
    if (!token) return requireSignIn(res);
    const userId = readUserId(token, secret);
    if (!userId) return requireSignIn(res);

    const user = await auth.getUser(userId);
    if (!user) return requireSignIn(res);

    // Only this request's handlers can access res.locals.
    res.locals.user = {
      id: user._id,
      email: user.email,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    next();
  };
}
