import { createHmac, createHash, randomUUID } from "node:crypto";
import type { Collection, Filter } from "mongodb";
import type { InvitationSender } from "./email";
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
    candidateEmail: session.candidateEmail ?? null,
    title: session.title,
    language: session.language ?? null,
    durationMinutes: session.durationMinutes,
    status: session.status,
    createdAt: session.createdAt.toISOString(),
  };
}

export function hashInvite(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessionService(
  sessions: Collection<SessionRecord>,
  secret: string,
  sendInvitation: InvitationSender,
  appUrl?: string,
) {
  // Recreate the same link for the owner without storing the usable token in MongoDB.
  function inviteToken(id: string) {
    return createHmac("sha256", secret)
      .update("candidate-invite:" + id)
      .digest("base64url");
  }

  function details(session: SessionRecord): SessionDetails {
    const invitePath =
      session.status === "ended" ? null : "/join/" + inviteToken(session._id);
    const inviteUrl =
      invitePath && appUrl ? new URL(invitePath, appUrl).href : null;
    return {
      ...summarize(session),
      finalCode: session.status === "ended" ? session.finalCode : undefined,
      candidateName: session.candidate?.name ?? null,
      problemStatement: session.problemStatement,
      inviteEmailStatus: session.inviteEmailStatus ?? null,
      invitePath,
      inviteUrl,
    };
  }

  async function emailInvite(ownerId: string, session: SessionDetails) {
    let status: "sent" | "failed" = "sent";
    try {
      if (!session.candidateEmail || !session.inviteUrl)
        throw new Error("Missing invitation details");
      await sendInvitation({
        recipient: session.candidateEmail,
        title: session.title,
        durationMinutes: session.durationMinutes,
        language: session.language,
        link: session.inviteUrl,
      });
    } catch {
      // A mail failure must not undo the saved interview.
      status = "failed";
    }
    await sessions.updateOne(
      { _id: session.id, ownerId },
      { $set: { inviteEmailStatus: status } },
    );
    return status;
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
      inviteEmailStatus: "pending",
    };
    await sessions.insertOne(session);
    const interview = details(session);
    interview.inviteEmailStatus = await emailInvite(ownerId, interview);
    return interview;
  }

  async function list(
    ownerId: string,
    filters: {
      status?: SessionStatus;
      email?: string;
      createdFrom?: string;
      createdBefore?: string;
      page: number;
      limit: number;
    },
  ): Promise<SessionList> {
    const { status, email, createdFrom, createdBefore, page, limit } = filters;
    const filter: Filter<SessionRecord> = { ownerId };
    if (status) filter.status = status;
    if (email) {
      // Search literally, including dots and plus signs in email addresses.
      const literal = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.candidateEmail = new RegExp(literal, "i");
    }
    if (createdFrom || createdBefore) {
      filter.createdAt = {};
      if (createdFrom) filter.createdAt.$gte = new Date(createdFrom);
      if (createdBefore) filter.createdAt.$lt = new Date(createdBefore);
    }
    const total = await sessions.countDocuments(filter);
    const records = await sessions
      .find(filter, {
        projection: {
          _id: 1,
          title: 1,
          candidateEmail: 1,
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

  function candidateView(session: SessionRecord, grant?: string): Invitation {
    const sameBrowser =
      grant && hashInvite(grant) === session.candidate?.grantHash;
    const showFinalCode = session.status === "ended" && sameBrowser;
    let seat: Invitation["seat"] = "available";
    if (session.status === "ended") {
      seat = "closed";
    } else if (session.candidate) {
      seat = sameBrowser ? "joined" : "occupied";
    }

    // Only the browser that claimed the seat may see the candidate's name.
    return {
      seat,
      roomId: seat === "joined" || showFinalCode ? session._id : null,
      finalCode: showFinalCode ? session.finalCode : undefined,
      candidateName: seat === "joined" ? session.candidate!.name : null,
      title: session.title,
      language: session.language ?? null,
      durationMinutes: session.durationMinutes,
      status: session.status,
    };
  }

  async function previewInvite(token: string, grant?: string) {
    const session = await sessions.findOne({ inviteHash: hashInvite(token) });
    return session ? candidateView(session, grant) : null;
  }

  async function join(token: string, name: string, grant: string) {
    // MongoDB checks and claims the seat in one write, even for simultaneous joins.
    const session = await sessions.findOneAndUpdate(
      {
        inviteHash: hashInvite(token),
        status: { $in: ["not_started", "live"] },
        candidate: { $exists: false },
      },
      {
        $set: {
          candidate: {
            name,
            grantHash: hashInvite(grant),
            joinedAt: new Date(),
          },
        },
      },
      { returnDocument: "after" },
    );
    if (session) return candidateView(session, grant);

    // A repeated request from the same browser resumes the original seat.
    return previewInvite(token, grant);
  }

  return { create, list, findOwned, previewInvite, join, emailInvite };
}
