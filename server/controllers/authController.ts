import type { Request, Response, CookieOptions } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { AuthService } from "../services/auth";

const emailSchema = z.object({ email: z.string().trim().email().max(254) });
const credentialsSchema = emailSchema.extend({
  password: z.string().min(12).max(128),
});
const verificationSchema = emailSchema.extend({
  code: z.string().regex(/^\d{6}$/),
});

export function createAuthController(auth: AuthService, secret: string) {
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };

  // All sign-in methods share the same seven-day session.
  function startSession(
    res: Response,
    user: { userId: string; email: string },
  ) {
    const token = jwt.sign({}, secret, {
      subject: user.userId,
      algorithm: "HS256",
      expiresIn: "7d",
    });
    res.cookie("session", token, {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.json({ data: { email: user.email } });
  }

  async function signup(req: Request, res: Response) {
    const { email, password } = credentialsSchema.parse(req.body);
    const user = await auth.signup(email, password);
    res
      .status(201)
      .json({ data: { email: user.email, needsVerification: true } });
  }

  async function verify(req: Request, res: Response) {
    const { email, code } = verificationSchema.parse(req.body);
    const user = await auth.verifyCode(email, code);
    startSession(res, user);
  }

  async function resend(req: Request, res: Response) {
    const { email } = emailSchema.parse(req.body);
    await auth.resendCode(email);
    res.json({ data: { sent: true } });
  }

  async function login(req: Request, res: Response) {
    const { email, password } = credentialsSchema.parse(req.body);
    const user = await auth.login(email, password);
    startSession(res, user);
  }

  async function google(req: Request, res: Response) {
    const input = z
      .object({
        credential: z.string().min(1).max(8192),
        code: verificationSchema.shape.code.optional(),
      })
      .parse(req.body);
    const result = await auth.loginWithGoogle(input.credential, input.code);
    if (result.needsVerification) {
      res.status(202).json({ data: result });
      return;
    }
    startSession(res, result);
  }
  
  function logout(_req: Request, res: Response) {
    res.clearCookie("session", cookieOptions);
    res.json({ data: { signedOut: true } });
  }

  function profile(_req: Request, res: Response) {
    const { email, isPlatformAdmin } = res.locals.user;
    res.json({ data: { email, isPlatformAdmin } });
  }

  return { google, signup, verify, resend, login, logout, profile };
}
