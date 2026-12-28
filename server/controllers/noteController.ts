import type { Request, Response } from "express";
import { z } from "zod";
import { maxNoteLength } from "../../shared/notes";
import type { Lifecycle } from "../services/lifecycle";

const noteSchema = z.strictObject({
  requestId: z.string().uuid(),
  text: z.string().trim().min(1).max(maxNoteLength),
});

export function createNoteController(rooms: Lifecycle) {
  async function list(_req: Request, res: Response) {
    res.set("Cache-Control", "private, no-store");
    const notes = await rooms.listNotes(
      res.locals.session.id,
      res.locals.user.id,
    );
    res.json({ data: notes });
  }

  async function create(req: Request, res: Response) {
    res.set("Cache-Control", "private, no-store");
    const input = noteSchema.parse(req.body);
    const result = await rooms.addNote(
      res.locals.session.id,
      res.locals.user.id,
      input,
    );

    if (result.kind === "missing") {
      res.status(404).json({
        error: { code: "SESSION_NOT_FOUND", message: "Interview not found" },
      });
      return;
    }
    if (result.kind === "closed") {
      res.status(409).json({
        error: {
          code: "NOT_LIVE",
          message: "Notes can only be saved during a live interview.",
        },
      });
      return;
    }
    if (result.kind === "conflict") {
      res.status(409).json({
        error: {
          code: "NOTE_CONFLICT",
          message: "This request already saved a different note.",
        },
      });
      return;
    }
    res
      .status(result.kind === "created" ? 201 : 200)
      .json({ data: result.note });
  }

  return { list, create };
}
