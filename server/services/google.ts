import { OAuth2Client } from "google-auth-library";
import { randomUUID } from "node:crypto";
import { MongoServerError, type Collection } from "mongodb";
import type { UserRecord } from "../db/mongo";
import type { createOtpService } from "./otp";
import { AuthError } from "./authError";

const google = new OAuth2Client();

async function verifyCredential(credential: string) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId)
    throw new AuthError(
      "GOOGLE_DISABLED",
      "Google sign-in is unavailable",
      503,
    );
  try {
    const ticket = await google.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    const profile = ticket.getPayload();
    if (!profile?.sub || !profile.email || !profile.email_verified)
      throw new Error("Missing verified identity");
    const email = profile.email.trim().toLowerCase();
    return {
      googleId: profile.sub,
      email,
      ownsMailbox: email.endsWith("@gmail.com") || Boolean(profile.hd),
    };
  } catch {
    throw new AuthError(
      "INVALID_GOOGLE_TOKEN",
      "Google sign-in failed. Please try again.",
      401,
    );
  }
}

export async function googleLogin(
  users: Collection<UserRecord>,
  otp: ReturnType<typeof createOtpService>,
  credential: string,
  code?: string,
) {
  const { googleId, email, ownsMailbox } = await verifyCredential(credential);
  // Google's permanent account ID stays the same when an email changes.
  const linked = await users.findOne({ googleId });
  if (linked) return { userId: linked._id, email: linked.email };

  // Third-party mailboxes can change hands after Google first verified them.
  if (!ownsMailbox) {
    const challengeId = "google:" + googleId + ":" + email;
    if (!code) {
      await otp.createChallenge(challengeId, email);
      return { needsVerification: true, email } as const;
    }
    await otp.verify(challengeId, code);
  }

  const existing = await users.findOne({ email });
  const now = new Date();
  try {
    if (!existing) {
      const userId = randomUUID();
      await users.insertOne({
        _id: userId,
        email,
        googleId,
        emailVerified: true,
        createdAt: now,
        verifiedAt: now,
      });
      return { userId, email };
    }
    // Discard any password set before the mailbox owner proved their identity.
    const update = existing.emailVerified
      ? { $set: { googleId } }
      : {
          $set: { googleId, emailVerified: true, verifiedAt: now },
          $unset: { passwordHash: "" as const },
        };
    const result = await users.updateOne(
      {
        _id: existing._id,
        googleId: { $exists: false },
        emailVerified: existing.emailVerified,
      },
      update,
    );

    if (result.matchedCount === 1) return { userId: existing._id, email };
    
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 11000))
      throw error;
  }

  // Another request may have linked the same account while we were saving.
  // prevent race condition

  const saved = await users.findOne({ googleId });
  if (saved) return { userId: saved._id, email: saved.email };
  throw new AuthError(
    "LINK_CONFLICT",
    "Cannot link this email. Try the original sign-in method.",
    409,
  );
}
