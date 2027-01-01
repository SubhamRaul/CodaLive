import type {
  NewSession,
  SessionStatus,
  InviteEmailStatus,
} from "../../shared/sessions";
import { MongoClient, type Binary } from "mongodb";

export type UserRecord = {
  _id: string;
  email: string;
  passwordHash?: string;
  googleId?: string;
  emailVerified: boolean;
  createdAt: Date;
  verifiedAt?: Date;
};

export type CompanyRecord = {
  _id: string;
  name: string;
  website: string;
  requesterId: string; // userId requesting the company be added to the system
  status: "pending" | "active" | "rejected";
  createdAt: Date;
  updatedAt: Date;
};

export type MembershipRecord = {
  _id: string;
  companyId: string;
  userId: string;
  role: "company_admin" | "interviewer";
  status: "pending" | "approved" | "rejected" | "revoked";
  designation?: string;
  department?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type OtpChallengeRecord = {
  _id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt?: Date;
};

// Interviews created before email invitations have no recipient.
export type SessionRecord = Omit<NewSession, "candidateEmail"> & {
  candidate?: {
    name: string;
    grantHash: string;
    joinedAt: Date;
  };
  candidateEmail?: string;
  inviteEmailStatus?: InviteEmailStatus;
  _id: string;
  ownerId: string;
  status: SessionStatus;
  startedAt?: Date;
  deadline?: Date;
  endedAt?: Date;
  finalCode?: string;
  createdAt: Date;
  inviteHash: string;
};

export type NoteRecord = {
  sessionId: string;
  ownerId: string;
  requestId: string;
  text: string;
  elapsedMs: number;
  createdAt: Date;
};

export type EditRecord = {
  // Older recordings do not identify who typed an edit.
  author?: "owner" | "candidate";
  sessionId: string;
  updateId: string;
  sequence: number;
  elapsedMs: number;
  offset: number;
  deleteCount: number;
  insertedText: string;
  update: Binary;
};

export function database(uri: string) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  return {
    async ping() {
      await client.db().command({ ping: 1 });
    },
    async connect() {
      await client.connect();
      const db = client.db();
      const users = db.collection<UserRecord>("users");
      const companies = db.collection<CompanyRecord>("companies");
      const memberships = db.collection<MembershipRecord>("memberships");
      // Approval and revocation update the same membership for each role.
      await memberships.createIndex(
        { companyId: 1, userId: 1, role: 1 },
        { unique: true },
      );
      const challenges = db.collection<OtpChallengeRecord>("otpChallenges");
      await users.createIndex({ email: 1 }, { unique: true });
      await users.createIndex({ googleId: 1 }, { unique: true, sparse: true });
      await challenges.createIndex({ userId: 1, expiresAt: -1 });
      // MongoDB cleans up expired codes in the background. Verification checks expiry immediately.
      await challenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

      const sessions = db.collection<SessionRecord>("sessions");
      await sessions.createIndex({ status: 1, deadline: 1 });
      // Newest first, with the ID breaking ties when creation times match.
      await sessions.createIndex({ ownerId: 1, createdAt: -1, _id: -1 });
      await sessions.createIndex({
        ownerId: 1,
        status: 1,
        createdAt: -1,
        _id: -1,
      });
      await sessions.createIndex({ inviteHash: 1 }, { unique: true });
      const edits = db.collection<EditRecord>("edits");
      await edits.createIndex({ sessionId: 1, sequence: 1 }, { unique: true });
      await edits.createIndex({ sessionId: 1, updateId: 1 }, { unique: true });

      const notes = db.collection<NoteRecord>("notes");
      await notes.createIndex({ sessionId: 1, elapsedMs: 1, _id: 1 });
      await notes.createIndex({ sessionId: 1, requestId: 1 }, { unique: true });
      return { users, companies, memberships, challenges, sessions, edits, notes };
    },
    close: async () => client.close(),
  };
}
