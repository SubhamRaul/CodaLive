import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { editorLanguages, languageLabels } from "../../shared/sessions";
import { createInterview } from "./api";

export default function NewInterview() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const candidateEmail = String(form.get("candidateEmail")).trim();
    const title = String(form.get("title")).trim();
    const problemStatement = String(form.get("problemStatement")).trim();
    const language = editorLanguages.find(
      (value) => value === form.get("language"),
    );
    if (!language) {
      setError("Select a programming language.");
      return;
    }
    const durationMinutes = Number(form.get("durationMinutes"));
    if (!title || !problemStatement) {
      setError("Enter a title and a problem statement.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const interview = await createInterview({
        candidateEmail,
        title,
        problemStatement,
        language,
        durationMinutes,
      });
      router.replace("/?interview=" + interview.id);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to create the interview.",
      );
      setSaving(false);
    }
  }

  return (
    <article className="editor-form">
      <h1>New interview</h1>
      <form onSubmit={submit}>
        <label>
          Interview title
          <input
            name="title"
            placeholder="e.g. Frontend engineering interview"
            maxLength={120}
            required
          />
        </label>
        <label>
          Candidate email
          <input
            type="email"
            name="candidateEmail"
            placeholder="candidate@example.com"
            maxLength={254}
            required
          />
        </label>
        <label>
          Problem statement
          <textarea
            name="problemStatement"
            placeholder="Describe the task, constraints and example inputs."
            rows={9}
            maxLength={10000}
            required
          />
        </label>
        <div className="interview-settings">
          <label>
            Programming language
            <select name="language" required defaultValue="">
              <option value="" disabled>
                Choose a language
              </option>
              {editorLanguages.map((language) => (
                <option key={language} value={language}>
                  {languageLabels[language]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Duration in minutes (1 to 240)
            <input
              type="number"
              name="durationMinutes"
              min={1}
              max={240}
              defaultValue={45}
              required
            />
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <button disabled={saving}>
          {saving
            ? "Saving and sending..."
            : "Create interview and send invite"}
        </button>
      </form>
    </article>
  );
}
