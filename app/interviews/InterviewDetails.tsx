import { useState } from "react";
import { Check, Clock3, Copy } from "lucide-react";
import { languageLabels, type SessionDetails } from "../../shared/sessions";
import Status from "./Status";
import { useSessionData } from "./api";

function CandidateLink({ path }: { path: string }) {
  const link = new URL(path, window.location.origin).href;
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
    <div className="invite">
      <h2>Candidate invite</h2>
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
    </div>
  );
}

export default function InterviewDetails({ id }: { id: string }) {
  const { data, error, retry } = useSessionData<SessionDetails>(
    "/api/sessions/" + encodeURIComponent(id),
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
      {data.invitePath && <CandidateLink path={data.invitePath} />}
      <h2>Problem statement</h2>
      <p className="problem">{data.problemStatement}</p>
    </article>
  );
}
