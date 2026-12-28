import Link from "next/link";
import { useState } from "react";
import { Clock3, Play } from "lucide-react";
import { languageLabels, type SessionDetails } from "../../shared/sessions";
import Status from "./common/Status";
import { useSessionData } from "./common/useSessionData";
import PrivateNotes, { type Draft } from "./room/PrivateNotes";
import Room from "./room/Room";
import RoomToolbar from "./room/RoomToolbar";
import DeleteInterview from "./summary/DeleteInterview";
import FinalCode from "./summary/FinalCode";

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
