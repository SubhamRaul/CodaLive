import type { Request, Response } from "express";
import { z } from "zod";
import {
  editorLanguages,
  sessionStatuses,
  type SessionDetails,
} from "../../shared/sessions";
import type { SessionService } from "../services/sessions";

const newSessionSchema = z.strictObject({
  candidateEmail: z.string().trim().email().max(254).toLowerCase(),
  language: z.enum(editorLanguages, {
    error: "Select a supported programming language",
  }),
  title: z.string().trim().min(1, "Enter a title").max(120),
  problemStatement: z
    .string()
    .trim()
    .min(1, "Enter a problem statement")
    .max(10000),
  durationMinutes: z.number().int().min(1).max(240),
});

const listSchema = z.strictObject({
  status: z.enum(sessionStatuses).optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export function createSessionController(sessions: SessionService) {
  async function create(req: Request, res: Response) {
    const input = newSessionSchema.parse(req.body);
    const session = await sessions.create(res.locals.user.id, input);
    res.status(201).json({ data: session });
  }

  async function list(req: Request, res: Response) {
    const { status, page, limit } = listSchema.parse(req.query);
    const result = await sessions.list(res.locals.user.id, status, page, limit);
    res.json({ data: result });
  }

  function show(_req: Request, res: Response) {
    res.json({ data: res.locals.session });
  }

  async function resendInvite(_req: Request, res: Response) {
    // Ownership middleware loads the original recipient. The caller cannot replace it.
    const session: SessionDetails = res.locals.session;
    if (!session.candidateEmail || !session.invitePath) {
      res
        .status(409)
        .json({
          error: {
            code: "INVITE_UNAVAILABLE",
            message: "This interview has no active email invitation.",
          },
        });
      return;
    }
    const status = await sessions.emailInvite(res.locals.user.id, session);
    if (status === "failed") {
      res
        .status(502)
        .json({
          error: {
            code: "EMAIL_FAILED",
            message:
              "Could not send the invitation. Try again or copy the link.",
          },
        });
      return;
    }
    res.json({ data: { inviteEmailStatus: status } });
  }

  async function remove(_req: Request, res: Response) {
    const deleted = await sessions.remove(
      res.locals.user.id,
      res.locals.session.id,
    );
    if (!deleted) {
      res
        .status(404)
        .json({
          error: { code: "SESSION_NOT_FOUND", message: "Interview not found" },
        });
      return;
    }
    res.json({ data: { deleted: true } });
  }

  async function previewInvite(req: Request, res: Response) {
    const { token } = z
      .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
      .parse(req.params);
    const invitation = await sessions.previewInvite(token);
    if (!invitation) {
      res.status(404).json({
        error: { code: "INVALID_INVITE", message: "Invitation not found" },
      });
      return;
    }
    res.json({ data: invitation });
  }

  return { create, list, show, previewInvite, resendInvite, remove };
}
