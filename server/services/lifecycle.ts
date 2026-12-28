import type { RoomState } from "../../shared/sessions";
import type { Collection } from "mongodb";
import type { NewNote } from "../../shared/notes";
import { createNoteService } from "./notes";
import type { EditRecord, NoteRecord, SessionRecord } from "../db/mongo";
import { hashInvite } from "./sessions";
import { buildReplay } from "./replay";
import { createEditor } from "./editor";

export type Lifecycle = ReturnType<typeof createLifecycle>;
export type Participant = { ownerId: string } | { grant: string };

export function createLifecycle(
  sessions: Collection<SessionRecord>,
  edits: Collection<EditRecord>,
  noteRecords: Collection<NoteRecord>,
  now = Date.now,
) {
  const pending = new Map<string, Promise<void>>();
  const editor = createEditor(edits);
  const notes = createNoteService(noteRecords);
  let broadcast = (_id: string, _state: RoomState) => {};

  // Each room waits for its previous operation. Other rooms can run independently.
  // need to understand
  async function inOrder<T>(id: string, work: () => Promise<T>) {
    const previous = pending.get(id) ?? Promise.resolve();
    const result = previous.then(work);
    // A failed database operation must not block the next request.
    const done = result.then(
      () => {},
      () => {},
    );
    pending.set(id, done);
    try {
      return await result;
    } finally {
      if (pending.get(id) === done) pending.delete(id);
    }
  }

  function snapshot(room: SessionRecord): RoomState {
    return {
      status: room.status,
      serverTime: now(),
      deadline: room.deadline?.getTime() ?? null,
      startedAt: room.startedAt?.getTime() ?? null,
      endedAt: room.endedAt?.getTime() ?? null,
      problemStatement: room.status === "live" ? room.problemStatement : null,
    };
  }

  async function finish(room: SessionRecord, endedAt: Date) {
    // Save the actual editor text independently of the replacements used for replay.
    const finalCode = (await editor.read(room._id)).text;
    const ended = await sessions.findOneAndUpdate(
      { _id: room._id, status: "live" },
      { $set: { status: "ended", endedAt, finalCode } },
      { returnDocument: "after" },
    );
    if (ended) {
      editor.clear(room._id);
      broadcast(room._id, snapshot(ended));
    }
    return ended;
  }

  async function checkDeadline(room: SessionRecord) {
    if (
      room.status === "live" &&
      room.deadline &&
      now() >= room.deadline.getTime()
    ) {
      return finish(room, room.deadline);
    }
    return room;
  }

  // finds room by id and access of perticepent and checks is the room is live or not
  async function load(id: string, participant: Participant) {
    const access =
      "ownerId" in participant
        ? { ownerId: participant.ownerId }
        : { "candidate.grantHash": hashInvite(participant.grant) };
    const room = await sessions.findOne({ _id: id, ...access });
    return room && checkDeadline(room);
  }

  function join(id: string, participant: Participant) {
    return inOrder(id, async () => {
      const room = await load(id, participant);
      return room && snapshot(room);
    });
  }

  function change(id: string, ownerId: string, action: "start" | "end") {
    return inOrder(id, async () => {
      const room = await load(id, { ownerId });
      if (!room) return null;
      const time = now();
      if (action === "end") {
        if (room.status !== "live" || !room.deadline) return null;
        const ended = await finish(
          room,
          new Date(Math.min(time, room.deadline.getTime())),
        );
        return ended && snapshot(ended);
      }
      // The status filter prevents a second start from resetting the clock.
      const started = await sessions.findOneAndUpdate(
        { _id: id, ownerId, status: "not_started" },
        {
          $set: {
            status: "live",
            startedAt: new Date(time),
            deadline: new Date(time + room.durationMinutes * 60_000),
          },
        },
        { returnDocument: "after" },
      );
      if (!started) return null;
      const state = snapshot(started);
      broadcast(id, state);
      return state;
    });
  }

  function liveTime(room: SessionRecord | null) {
    const time = now();
    if (
      room?.status !== "live" ||
      !room.startedAt ||
      !room.deadline ||
      time >= room.deadline.getTime()
    )
      return null;
    return {
      elapsedMs: time - room.startedAt.getTime(),
      createdAt: new Date(time),
    };
  }

  function runEdit(
    id: string,
    participant: Participant,
    save: (elapsedMs: number) => Promise<void>,
  ) {
    return inOrder(id, async () => {
      const room = await load(id, participant);
      const timing = liveTime(room);
      if (!timing) return false;
      await save(timing.elapsedMs);
      return true;
    });
  }

  function addNote(id: string, ownerId: string, input: NewNote) {
    return inOrder(id, async () => {
      const room = await load(id, { ownerId });
      if (!room) return { kind: "missing" } as const;

      // A saved note can be retried even if the interview ended before the reply arrived.
      const previous = await notes.findByRequestId(
        id,
        ownerId,
        input.requestId,
      );
      if (previous) {
        if (previous.text !== input.text) return { kind: "conflict" } as const;
        return { kind: "existing", note: previous } as const;
      }

      const timing = liveTime(room);
      if (!timing) return { kind: "closed" } as const;
      const note = await notes.create({
        sessionId: id,
        ownerId,
        requestId: input.requestId,
        text: input.text,
        ...timing,
      });
      return { kind: "created", note } as const;
    });
  }

  function getReplay(id: string, ownerId: string) {
    return inOrder(id, async () => {
      const room = await load(id, { ownerId });
      if (!room) return { kind: "missing" } as const;
      if (room.status !== "ended") return { kind: "not_ended" } as const;

      const privateNotes = await notes.list(id, ownerId);
      const replay = await buildReplay(room, edits, privateNotes);
      if (!replay) return { kind: "unavailable" } as const;
      return { kind: "ready", replay } as const;
    });
  }

  function remove(ownerId: string, id: string) {
    return inOrder(id, async () => {
      const result = await sessions.deleteOne({ _id: id, ownerId });
      if (!result.deletedCount) return false;
      editor.clear(id);
      await edits.deleteMany({ sessionId: id });
      await notes.removeBySession(id, ownerId);
      return true;
    });
  }

  // Also picks up interviews left live when the server restarted.
  async function expireDue() {
    const due = sessions.find(
      { status: "live", deadline: { $lte: new Date(now()) } },
      { projection: { _id: 1 } },
    );
    for await (const { _id } of due) {
      await inOrder(_id, async () => {
        const room = await sessions.findOne({ _id });
        if (room) await checkDeadline(room);
      });
    }
  }

  return {
    editor,
    join,
    change,
    runEdit,
    addNote,
    listNotes: notes.list,
    getReplay,
    remove,
    expireDue,
    onChange(listener: typeof broadcast) {
      broadcast = listener;
    },
  };
}
