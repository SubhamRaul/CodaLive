import { useState, type FormEvent } from "react";
import { joinInterview } from "../../interviews/common/api";

export default function JoinForm({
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
