import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock3, Copy, Mail, Play, Trash2, Users } from "lucide-react";
import { languageLabels, type SessionDetails } from "../../shared/sessions";
import FinalCode from "./FinalCode";
import PrivateNotes, { type Draft } from "./PrivateNotes";
import Room from "./Room";
import Status from "./Status";
import { useSessionData, resendInvitation, deleteInterview } from "./api";

function RoomToolbar({ session }: { session: SessionDetails }) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const link =
    session.inviteUrl ||
    (session.invitePath
      ? new URL(session.invitePath, window.location.origin).href
      : "");

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setManualCopy(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setManualCopy(true);
    }
  }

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

  const deliveryFailed =
    !session.candidateName && session.inviteEmailStatus === "failed";
  return (
    <>
      <div className="room-toolbar">
        <div className="participants" aria-live="polite">
          <span>
            <Users size={17} /> {session.candidateName ? "2/2" : "1/2"}
          </span>
          <span className="participant">Interviewer (you)</span>
          <span
            className={
              session.candidateName ? "participant" : "participant waiting"
            }
          >
            {session.candidateName
              ? session.candidateName + " (candidate)"
              : "Waiting for candidate"}
          </span>
        </div>
        {link && (
          <div className="room-invites">
            <button onClick={copy}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? "Copied" : "Copy link"}
            </button>
            {session.candidateEmail && (
              <button
                className="secondary"
                title={"Resend to " + session.candidateEmail}
                disabled={sending}
                onClick={resend}
              >
                <Mail size={16} /> {sending ? "Sending..." : "Resend email"}
              </button>
            )}
          </div>
        )}
      </div>
      {manualCopy && (
        <label>
          Copy the candidate link manually
          <input
            aria-label="Candidate invite link"
            readOnly
            value={link}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : notice ? (
        <p role="status">{notice}</p>
      ) : (
        deliveryFailed &&
        !sending && (
          <p role="alert">
            Email delivery failed. Resend the invitation or copy the link.
          </p>
        )
      )}
    </>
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
  const noteProps = { id, draft, setDraft };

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
        <>
          <h2>Problem statement</h2>
          <p className="problem">{data.problemStatement}</p>
        </>
      )}
      {data.status === "ended" && (
        <Link className="primary" href={replayUrl}>
          <Play size={16} /> Watch replay
        </Link>
      )}
      {data.status !== "ended" && <RoomToolbar session={data} />}
      {data.status === "ended" ? (
        <div className="editor-layout">
          <FinalCode
            id={id}
            role="owner"
            code={data.finalCode}
            language={data.language}
          />
          <PrivateNotes {...noteProps} />
        </div>
      ) : (
        <Room
          key={id}
          id={id}
          role="owner"
          language={data.language}
          onEnded={retry}
        >
          {(live) => (
            <PrivateNotes
              {...noteProps}
              room={{ live, title: data.title, problem: data.problemStatement }}
            />
          )}
        </Room>
      )}
      {data.status === "ended" && <DeleteInterview session={data} />}
    </article>
  );
}
