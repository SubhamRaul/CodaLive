export const sessionStatuses = ["not_started", "live", "ended"] as const;
export type SessionStatus = (typeof sessionStatuses)[number];

// Use Monaco's language IDs in the API and store the same values in MongoDB.
export const editorLanguages = ["javascript", "python", "java", "c", "cpp", "typescript"] as const;
export type EditorLanguage = (typeof editorLanguages)[number];

export const languageLabels: Record<EditorLanguage, string> = {
  javascript: "JavaScript",
  python: "Python",
  java: "Java",
  c: "C",
  cpp: "C++",
  typescript: "TypeScript",
};

export type NewSession = {
  candidateEmail: string;
  language: EditorLanguage | null;
  title: string;
  problemStatement: string;
  durationMinutes: number;
};

export type SessionSummary = {
  candidateEmail: string | null;
  id: string;
  title: string;
  language: EditorLanguage | null;
  durationMinutes: number;
  status: SessionStatus;
  createdAt: string;
};

export type InviteEmailStatus = "pending" | "sent" | "failed";

export type SessionDetails = SessionSummary & {
  finalCode?: string;
  candidateName: string | null;
  inviteEmailStatus: InviteEmailStatus | null;
  inviteUrl: string | null;
  problemStatement: string;
  invitePath: string | null;
};

export type SessionList = {
  items: SessionSummary[];  
  page: number;
  totalPages: number;
  total: number;
};

export type RoomState = {
  status: SessionStatus;
  serverTime: number;
  startedAt: number | null;
  deadline: number | null;
  endedAt: number | null;
  problemStatement: string | null;
};

export type Invitation = {
  finalCode?: string;
  roomId: string | null;
  seat: "available" | "joined" | "occupied" | "closed";
  candidateName: string | null;
  title: string;
  language: EditorLanguage | null;
  durationMinutes: number;
  status: SessionStatus;
};
