import { createHash, randomInt, randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import type { OtpChallengeRecord } from "../db/mongo";
import type { CodeSender } from "./email";
import { AuthError } from "./authError";

const OTP_LIFETIME_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function hashCode(challengeId: string, code: string) {
  return createHash("sha256")
    .update(challengeId + ":" + code)
    .digest("hex");
}

function attemptsExceeded() {
  return new AuthError(
    "TOO_MANY_ATTEMPTS",
    "Request a new verification code",
    429,
  );
}

export function invalidCode() {
  return new AuthError("INVALID_CODE", "Code is invalid or expired", 400);
}

export function createOtpService(
  challenges: Collection<OtpChallengeRecord>,
  sendCode: CodeSender,
  now: () => Date,
) {
  async function createChallenge(userId: string, email: string) {
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const challengeId = randomUUID();
    // A resend invalidates earlier codes for this account.
    await challenges.updateMany(
      { userId, consumedAt: { $exists: false } },
      { $set: { consumedAt: now() } },
    );
    await challenges.insertOne({
      _id: challengeId,
      userId,
      codeHash: hashCode(challengeId, code),
      expiresAt: new Date(now().getTime() + OTP_LIFETIME_MS),
      attempts: 0,
    });
    await sendCode(email, code);
  }

  async function verify(userId: string, code: string) {
    const challenge = await challenges.findOne({
      userId,
      consumedAt: { $exists: false },
    });
    if (!challenge || challenge.expiresAt <= now()) throw invalidCode();
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) throw attemptsExceeded();

    // Check eligibility again in the write so concurrent requests cannot reuse a code.
    const activeChallenge = {
      _id: challenge._id,
      consumedAt: { $exists: false },
      expiresAt: { $gt: now() },
      attempts: { $lt: OTP_MAX_ATTEMPTS },
    };
    if (hashCode(challenge._id, code) !== challenge.codeHash) {
      const previous = await challenges.findOneAndUpdate(
        activeChallenge,
        { $inc: { attempts: 1 } },
        { returnDocument: "before" },
      );
      if (previous && previous.attempts + 1 >= OTP_MAX_ATTEMPTS)
        throw attemptsExceeded();
      throw invalidCode();
    }

    const consumed = await challenges.findOneAndUpdate(
      activeChallenge,
      { $set: { consumedAt: now() } },
      { returnDocument: "before" },
    );
    if (!consumed) throw invalidCode();
  }
  return { createChallenge, verify };
}
