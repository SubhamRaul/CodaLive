import { useState } from "react";
import { Check, Copy, Mail, Users } from "lucide-react";
import type { SessionDetails } from "../../../shared/sessions";
import { resendInvitation } from "../common/api";

export default function RoomToolbar({ session }: { session: SessionDetails }) {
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
