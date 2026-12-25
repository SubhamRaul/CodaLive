import { MongoClient } from "mongodb";

export type UserRecord = {
  _id: string;
  email: string;
  passwordHash: string;
  emailVerified: boolean;
  createdAt: Date;
  verifiedAt?: Date;
};

export type OtpChallengeRecord = {
  _id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt?: Date;
};

export function database(uri?: string) {
  const client = uri
    ? new MongoClient(uri, { serverSelectionTimeoutMS: 3000 })
    : null;
  return {
    async ping() {
      if (!client) throw new Error("Missing MONGODB_URI");
      await client.db().command({ ping: 1 });
    },
    async connect() {
      if (!client) throw new Error("Missing MONGODB_URI");
      await client.connect();
      const db = client.db();
      const users = db.collection<UserRecord>("users");
      const challenges = db.collection<OtpChallengeRecord>("otpChallenges");
      await users.createIndex({ email: 1 }, { unique: true });
      await challenges.createIndex({ userId: 1, expiresAt: -1 });
      // MongoDB cleans up expired codes in the background. Verification checks expiry immediately.
      await challenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      return { users, challenges };
    },
    close: async () => client?.close(),
  };
}
