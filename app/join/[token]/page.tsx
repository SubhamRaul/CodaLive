"use client";
import { useParams } from "next/navigation";
import { CodeXml } from "lucide-react";
import { languageLabels, type Invitation } from "../../../shared/sessions";
import { useSessionData } from "../../interviews/api";

export default function InvitationPage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, retry } = useSessionData<Invitation>(
    "/api/invites/" + encodeURIComponent(token),
  );
  return (
    <main>
      <header className="brand">
        <CodeXml size={32} /> CodaLive
      </header>
      <article>
        {error && (
          <>
            <h1>Cannot open invitation</h1>
            <p role="alert">{error}</p>
            <button onClick={retry}>Retry</button>
          </>
        )}
        {!data && !error && <p role="status">Checking invitation...</p>}
        {data && (
          <>
            <p>Interview invitation</p>
            <h1>{data.title}</h1>
            {data.language && (
              <p>Programming language: {languageLabels[data.language]}</p>
            )}
            <p>Duration: {data.durationMinutes} minutes</p>
            <p>
              {data.status === "ended"
                ? "This interview has ended."
                : "Candidate entry is not available yet."}
            </p>
          </>
        )}
      </article>
    </main>
  );
}
