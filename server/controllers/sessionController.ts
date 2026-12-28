import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { parse } from "cookie";
import { z } from "zod";
import {
  editorLanguages,
  sessionStatuses,
  type SessionDetails,
} from "../../shared/sessions";
import type { Lifecycle } from "../services/lifecycle";
import type { SessionService } from "../services/sessions";

const inviteParams = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const joinSchema = z.strictObject({ name: z.string().trim().min(1).max(80) });

function readGrant(req: Request) {
  const grant = parse(req.headers.cookie ?? "").candidateGrant;
  if (grant && /^[A-Za-z0-9_-]{43}$/.test(grant)) return grant;
}

function setGrant(res: Response, token: string, grant: string) {
  res.cookie("candidateGrant", grant, {
    path: "/api/invites/" + token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

// The invite cookie is scoped to /api/invites and cannot reach Socket.IO.
function setRoomGrant(res: Response, id: string, grant: string) {
  res.cookie("room_" + id, grant, {
    path: "/socket.io",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

const newSessionSchema = z.strictObject({
  candidateEmail: z.string().trim().email().max(254).toLowerCase(),
  language: z
    .enum(editorLanguages, {
      error: "Select a supported programming language",
    })
    .nullable()
    .default(null),
  title: z.string().trim().min(1, "Enter a title").max(120),
  problemStatement: z
    .string()
    .trim()
    .min(1, "Enter a problem statement")
    .max(10000),
  durationMinutes: z.number().int().min(1).max(240),
});

const listSchema = z.strictObject({
  email: z.string().trim().max(254).optional(),
  createdFrom: z.iso.datetime().optional(),
  createdBefore: z.iso.datetime().optional(),
  status: z.enum(sessionStatuses).optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export function createSessionController(
  sessions: SessionService,
  rooms: Lifecycle,
) {
  async function create(req: Request, res: Response) {
    const input = newSessionSchema.parse(req.body);
    const session = await sessions.create(res.locals.user.id, input);
    res.status(201).json({ data: session });
  }

  async function list(req: Request, res: Response) {
    const filters = listSchema.parse(req.query);
    const result = await sessions.list(res.locals.user.id, filters);
    res.set("Cache-Control", "private, no-store");
    res.json({ data: result });
  }

  function show(_req: Request, res: Response) {
    res
      .set("Cache-Control", "private, no-store")
      .json({ data: res.locals.session });
  }

  async function resendInvite(_req: Request, res: Response) {
    // Ownership middleware loads the original recipient. The caller cannot replace it.
    const session: SessionDetails = res.locals.session;
    if (!session.candidateEmail || !session.invitePath) {
      res.status(409).json({
        error: {
          code: "INVITE_UNAVAILABLE",
          message: "This interview has no active email invitation.",
        },
      });
      return;
    }
    const status = await sessions.emailInvite(res.locals.user.id, session);
    if (status === "failed") {
      res.status(502).json({
        error: {
          code: "EMAIL_FAILED",
          message: "Could not send the invitation. Try again or copy the link.",
        },
      });
      return;
    }
    res.json({ data: { inviteEmailStatus: status } });
  }

  async function remove(_req: Request, res: Response) {
    const deleted = await rooms.remove(
      res.locals.user.id,
      res.locals.session.id,
    );
    if (!deleted) {
      res.status(404).json({
        error: { code: "SESSION_NOT_FOUND", message: "Interview not found" },
      });
      return;
    }
    res.json({ data: { deleted: true } });
  }

  async function previewInvite(req: Request, res: Response) {
    const { token } = inviteParams.parse(req.params);
    const grant = readGrant(req);
    const invitation = await sessions.previewInvite(token, grant);
    if (!invitation) {
      res.status(404).json({
        error: { code: "INVALID_INVITE", message: "Invitation not found" },
      });
      return;
    }
    if (invitation.seat === "joined" && invitation.roomId && grant)
      setRoomGrant(res, invitation.roomId, grant);
    // Set the cookie before joining so a lost POST response can be recovered.
    if (!grant && invitation.seat === "available") {
      setGrant(res, token, randomBytes(32).toString("base64url"));
    }
    res.set("Cache-Control", "private, no-store").json({ data: invitation });
  }

  async function join(req: Request, res: Response) {
    const { token } = inviteParams.parse(req.params);
    const { name } = joinSchema.parse(req.body);
    const grant = readGrant(req) ?? randomBytes(32).toString("base64url");
    const invitation = await sessions.join(token, name, grant);
    if (!invitation) {
      res.status(404).json({
        error: { code: "INVALID_INVITE", message: "Invitation not found" },
      });
      return;
    }
    if (invitation.seat === "closed") {
      res.status(410).json({
        error: {
          code: "SESSION_ENDED",
          message: "This interview has ended.",
        },
      });
      return;
    }
    if (invitation.seat !== "joined") {
      res.status(409).json({
        error: {
          code: "SEAT_TAKEN",
          message: "Another browser has already joined this interview.",
        },
      });
      return;
    }
    setGrant(res, token, grant);
    if (invitation.roomId) setRoomGrant(res, invitation.roomId, grant);
    res.set("Cache-Control", "private, no-store").json({ data: invitation });
  }

  return { create, list, show, previewInvite, join, resendInvite, remove };
}
