import { randomUUID } from "node:crypto";
import { MongoServerError, type Collection } from "mongodb";
import type { UserRecord, OtpChallengeRecord } from "../db/mongo";
import { hashPassword, matchesPassword } from "../utils/password";
import { createOtpService, invalidCode } from "./otp";
import { AuthError } from "./authError";
import type { CodeSender } from "./email";
import { googleLogin } from "./google";

export type AuthService = ReturnType<typeof createAuthService>;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function createAuthService(
  users: Collection<UserRecord>,
  challenges: Collection<OtpChallengeRecord>,
  sendCode: CodeSender,
  now: () => Date = () => new Date(),
  platformAdminId = process.env.PLATFORM_ADMIN_USER_ID?.trim(),
) {
  const otp = createOtpService(challenges, sendCode, now);
  return {
    async loginWithGoogle(credential: string, code?: string) {
      return googleLogin(users, otp, credential, code);
    },
    async signup(emailInput: string, password: string) {
      const email = normalizeEmail(emailInput);
      const user: UserRecord = {
        _id: randomUUID(),
        email,
        passwordHash: await hashPassword(password),
        emailVerified: false,
        createdAt: now(),
      };
      try {
        // The unique email index also covers simultaneous signups.
        await users.insertOne(user);
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) {
          throw new AuthError(
            "EMAIL_IN_USE",
            "An account already uses this email",
            409,
          );
        }
        throw error;
      }
      await otp.createChallenge(user._id, email);
      return { userId: user._id, email: user.email };
    },

    async resendCode(emailInput: string) {
      const email = normalizeEmail(emailInput);
      const user = await users.findOne({ email, emailVerified: false });
      if (user) await otp.createChallenge(user._id, email);
      return { sent: true };
    },

    async verifyCode(emailInput: string, code: string) {
      const user = await users.findOne({
        email: normalizeEmail(emailInput),
        emailVerified: false,
      });
      if (!user) throw invalidCode();
      await otp.verify(user._id, code);
      const result = await users.updateOne(
        { _id: user._id, emailVerified: false },
        { $set: { emailVerified: true, verifiedAt: now() } },
      );
      if (!result.matchedCount) throw invalidCode();
      return { userId: user._id, email: user.email };
    },

    async login(emailInput: string, password: string) {
      const user = await users.findOne({ email: normalizeEmail(emailInput) });
      if (
        !user?.passwordHash ||
        !(await matchesPassword(password, user.passwordHash))
      ) {
        throw new AuthError(
          "INVALID_CREDENTIALS",
          "Email or password is incorrect",
          401,
        );
      }
      if (!user.emailVerified) {
        throw new AuthError(
          "EMAIL_NOT_VERIFIED",
          "Verify your email before signing in",
          403,
        );
      }
      return { userId: user._id, email: user.email };
    },

    async getUser(userId: string) {
      const user = await users.findOne({ _id: userId, emailVerified: true });
      if (!user) return null;

      // Resolve the role from server configuration on each session check.
      return {
        _id: user._id,
        email: user.email,
        isPlatformAdmin: !!platformAdminId && user._id === platformAdminId,
      };
    },
  };
}
