export const maxNoteLength = 2000;

export type NewNote = {
  requestId: string;
  text: string;
};

export type Note = NewNote & {
  id: string;
  elapsedMs: number;
  createdAt: string;
};
