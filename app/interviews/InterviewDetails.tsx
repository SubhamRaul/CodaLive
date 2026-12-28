import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock3, Copy, Mail, Play, Trash2 } from "lucide-react";
import { languageLabels, type SessionDetails } from "../../shared/sessions";
import FinalCode from "./FinalCode";
import PrivateNotes, { type Draft } from "./PrivateNotes";
import Room from "./Room";
import Status from "./Status";
import { useSessionData, resendInvitation, deleteInterview } from "./api";

function CandidateLink({ link }: { link: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Copied");
    } catch {
      setMessage("Select the link and copy it manually.");
    }
  }
  return (
    <>
      <div className="copy-row">
        <input
          aria-label="Candidate invite link"
          readOnly
          value={link}
          onFocus={(event) => event.target.select()}
        />
        <button onClick={copy}>
          {message === "Copied" ? <Check size={17} /> : <Copy size={17} />}{" "}
          {message === "Copied" ? "Copied" : "Copy link"}
        </button>
      </div>
      <p aria-live="polite">
        {message && message !== "Copied"
          ? message
          : "Only share this link with the intended candidate."}
      </p>
    </>
  );
}

function InvitationActions({ session }: { session: SessionDetails }) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  if (!session.invitePath) return null;
  const link =
    session.inviteUrl ||
    new URL(session.invitePath, window.location.origin).href;

  async function resend() {
    setSending(true);
    setError("");
    setNotice("");
    try {
      await resendInvitation(session.id);
      setNotice("Invitation sent again.");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to resend invitation.",
      );
    } finally {
      setSending(false);
    }
  }

  const statusMessages = {
    sent: "Invitation sent.",
    pending: "Sending has not been confirmed.",
    failed:
      "Interview saved. Email could not be sent. Try again or copy the link.",
  };
  const status = session.inviteEmailStatus
    ? statusMessages[session.inviteEmailStatus]
    : "";
  return (
    <div className="invite">
      <h2>Candidate invite</h2>
      {session.candidateEmail && (
        <>
          <div className="invite-recipient">
            <span>{session.candidateEmail}</span>
            <button className="secondary" disabled={sending} onClick={resend}>
              <Mail size={16} />
              {sending ? "Sending..." : "Resend email"}
            </button>
          </div>
          <p role="status">
            {sending ? "Sending invitation..." : error || notice || status}
          </p>
        </>
      )}
      <CandidateLink link={link} />
    </div>
  );
}

function DeleteInterview({ session }: { session: SessionDetails }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setDeleting(true);
    setError("");
    try {
      await deleteInterview(session.id);
      router.replace("/");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to delete interview.",
      );
      setDeleting(false);
    }
  }

  return (
    <div className="delete-interview">
      {confirming && (
        <p>
          Delete <b>{session.title}</b> permanently? The candidate link will
          stop working. This cannot be undone.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="delete-actions">
        {confirming && (
          <button
            className="secondary"
            disabled={deleting}
            onClick={() => {
              setConfirming(false);
              setError("");
            }}
          >
            Cancel
          </button>
        )}
        <button
          className="danger"
          disabled={deleting}
          onClick={confirming ? remove : () => setConfirming(true)}
        >
          <Trash2 size={16} />
          {deleting
            ? "Deleting..."
            : confirming
              ? "Confirm deletion"
              : "Delete interview"}
        </button>
      </div>
    </div>
  );
}

export default function InterviewDetails({
  id,
  replayUrl,
}: {
  id: string;
  replayUrl: string;
}) {
  // Keep the draft when the live room is replaced by the final code.
  const [draft, setDraft] = useState<Draft>({ text: "" });
  const { data, error, retry } = useSessionData<SessionDetails>(
    "/api/sessions/" + encodeURIComponent(id),
    5000,
  );
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <button className="link" onClick={retry}>
          Retry
        </button>
      </p>
    );
  if (!data) return <p role="status">Loading interview...</p>;
  const notes = (
    <PrivateNotes
      id={id}
      ended={data.status === "ended"}
      draft={draft}
      setDraft={setDraft}
    />
  );

  return (
    <article className="detail">
      <div className="metadata">
        <Status status={data.status} />
        <Clock3 size={16} />
        {data.durationMinutes} min
        {data.language && (
          <span className="badge">{languageLabels[data.language]}</span>
        )}
      </div>
      <h1>{data.title}</h1>
      {data.status === "ended" && (
        <Link className="primary" href={replayUrl}>
          <Play size={16} /> Watch replay
        </Link>
      )}
      {data.status !== "ended" && (
        <div className="lobby" aria-live="polite">
          <h2>Candidate</h2>
          <p>
            {data.candidateName
              ? data.candidateName + " joined the interview."
              : "Waiting for the candidate to join."}
          </p>
        </div>
      )}
      {data.status === "ended" ? (
        <div className="editor-layout">
          <FinalCode
            id={id}
            role="owner"
            code={data.finalCode}
            language={data.language}
          />
          {notes}
        </div>
      ) : (
        <Room
          key={id}
          id={id}
          role="owner"
          language={data.language}
          onEnded={retry}
        >
          {notes}
        </Room>
      )}
      <InvitationActions session={data} />
      {data.status !== "live" && (
        <>
          <h2>Problem statement</h2>
          <p className="problem">{data.problemStatement}</p>
        </>
      )}
      <DeleteInterview session={data} />
    </article>
  );
}
