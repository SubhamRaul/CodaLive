import { createHmac, createHash, randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import type { SessionRecord } from "../db/mongo";
import type {
  NewSession,
  SessionStatus,
  SessionSummary,
  SessionDetails,
  SessionList,
  Invitation,
} from "../../shared/sessions";

export type SessionService = ReturnType<typeof createSessionService>;

function summarize(session: SessionRecord): SessionSummary {
  return {
    id: session._id,
    title: session.title,
    language: session.language ?? null,
    durationMinutes: session.durationMinutes,
    status: session.status,
    createdAt: session.createdAt.toISOString(),
  };
}

function hashInvite(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessionService(
  sessions: Collection<SessionRecord>,
  secret: string,
) {
  // Recreate the same link for the owner without storing the usable token in MongoDB.
  function inviteToken(id: string) {
    return createHmac("sha256", secret)
      .update("candidate-invite:" + id)
      .digest("base64url");
  }

  function details(session: SessionRecord): SessionDetails {
    return {
      ...summarize(session),
      problemStatement: session.problemStatement,
      invitePath:
        session.status === "ended" ? null : "/join/" + inviteToken(session._id),
    };
  }

  async function create(ownerId: string, input: NewSession) {
    const id = randomUUID();
    const session: SessionRecord = {
      ...input,
      _id: id,
      ownerId,
      status: "not_started",
      createdAt: new Date(),
      inviteHash: hashInvite(inviteToken(id)),
    };
    await sessions.insertOne(session);
    return details(session);
  }

  async function list(
    ownerId: string,
    status: SessionStatus | undefined,
    page: number,
    limit: number,
  ): Promise<SessionList> {
    const filter = status ? { ownerId, status } : { ownerId };
    const total = await sessions.countDocuments(filter);
    const records = await sessions
      .find(filter, {
        projection: {
          _id: 1,
          title: 1,
          language: 1,
          status: 1,
          durationMinutes: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();
    return {
      items: records.map(summarize),
      page,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async function findOwned(ownerId: string, id: string) {
    const session = await sessions.findOne({ _id: id, ownerId });
    if (!session) return null;
    return details(session);
  }

  async function previewInvite(token: string): Promise<Invitation | null> {
    const session = await sessions.findOne({ inviteHash: hashInvite(token) });
    if (!session) return null;
    // Candidates only need the public details before joining.
    return {
      title: session.title,
      language: session.language ?? null,
      durationMinutes: session.durationMinutes,
      status: session.status,
    };
  }

  return { create, list, findOwned, previewInvite };
}
