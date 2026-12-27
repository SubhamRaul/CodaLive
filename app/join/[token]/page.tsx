"use client";
import FinalCode from "../../interviews/FinalCode";
import Room from "../../interviews/Room";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CodeXml } from "lucide-react";
import { languageLabels, type Invitation } from "../../../shared/sessions";
import { joinInterview, useSessionData } from "../../interviews/api";

function JoinForm({
  token,
  onJoined,
}: {
  token: string;
  onJoined: () => void;
}) {
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    if (!name) {
      setError("Enter your name to join.");
      return;
    }
    setJoining(true);
    setError("");
    try {
      await joinInterview(token, name);
      onJoined();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not join. Try again.",
      );
      setJoining(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <label>
        Your name
        <input
          name="name"
          autoComplete="name"
          maxLength={80}
          required
          disabled={joining}
        />
      </label>
      <p>
        Use this browser throughout your interview. Only one candidate can join.
      </p>
      {error && <p role="alert">{error}</p>}
      <button disabled={joining}>
        {joining ? "Joining..." : "Join interview"}
      </button>
    </form>
  );
}

export default function InvitationPage() {
  const { token } = useParams<{ token: string }>();
  return <CandidateLobby key={token} token={token} />;
}

function CandidateLobby({ token }: { token: string }) {
  const { data, error, retry } = useSessionData<Invitation>(
    "/api/invites/" + encodeURIComponent(token),
    5000,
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
        {data &&
          !error &&
          data.seat === "closed" &&
          (data.roomId ? (
            <FinalCode
              id={data.roomId}
              role="candidate"
              code={data.finalCode}
              language={data.language}
            />
          ) : (
            <p>This interview has ended.</p>
          ))}
        {data && !error && data.seat !== "closed" && (
          <>
            <p>Interview invitation</p>
            <h1>{data.title}</h1>
            {data.language && (
              <p>Programming language: {languageLabels[data.language]}</p>
            )}
            <p>Duration: {data.durationMinutes} minutes</p>
            {data.seat === "available" && (
              <JoinForm token={token} onJoined={retry} />
            )}
            {data.seat === "occupied" && (
              <p role="alert">
                This seat is taken. If you already joined, reopen the link in
                your original browser.
              </p>
            )}
            {data.seat === "joined" && (
              <div>
                <h2>Welcome, {data.candidateName}</h2>
                {data.roomId && (
                  <Room
                    id={data.roomId}
                    role="candidate"
                    onEnded={retry}
                    language={data.language}
                  />
                )}
              </div>
            )}
          </>
        )}
      </article>
    </main>
  );
}
