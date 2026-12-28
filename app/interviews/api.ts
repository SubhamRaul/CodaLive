import { useCallback, useEffect, useState } from "react";
import type { NewNote, Note } from "../../shared/notes";
import type {
  Invitation,
  NewSession,
  SessionDetails,
} from "../../shared/sessions";

class ConnectionError extends Error {}

async function request<T>(url: string, options: RequestInit): Promise<T> {
  let response;
  let result;
  try {
    response = await fetch(url, { ...options, cache: "no-store" });
    // A connection can also drop while the response body is being read.
    result = await response.json();
  } catch {
    throw new ConnectionError(
      "Unable to reach CodaLive. Check your connection and try again.",
    );
  }
  if (!response.ok) {
    if (response.status >= 500)
      throw new ConnectionError(result.error?.message || "Server unavailable.");
    if (response.status === 401)
      throw new Error("Your session expired. Refresh the page to sign in.");
    const emailError = result.error.fields?.candidateEmail?.[0];
    throw new Error(emailError || result.error.message);
  }
  return result.data;
}

export function joinInterview(token: string, name: string) {
  return request<Invitation>(
    "/api/invites/" + encodeURIComponent(token) + "/join",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    },
  );
}

export function createInterview(input: NewSession) {
  return request<SessionDetails>("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function notesUrl(id: string) {
  return "/api/sessions/" + encodeURIComponent(id) + "/notes";
}

export function createNote(id: string, input: NewNote) {
  return request<Note>(notesUrl(id), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function resendInvitation(id: string) {
  return request<{ inviteEmailStatus: "sent" }>(
    "/api/sessions/" + encodeURIComponent(id) + "/resend",
    { method: "POST" },
  );
}

export function deleteInterview(id: string) {
  return request<{ deleted: boolean }>(
    "/api/sessions/" + encodeURIComponent(id),
    { method: "DELETE" },
  );
}

// Cancel the previous request when the user changes filters or leaves this page.
export function useSessionData<T>(url: string, refreshMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let loaded = false;
    let timer: ReturnType<typeof setTimeout>;
    setData(null);
    setError("");
    async function load() {
      try {
        const result = await request<T>(url, { signal: controller.signal });
        if (!controller.signal.aborted) {
          loaded = true;
          setData(result);
          setError("");
          const ended =
            result &&
            typeof result === "object" &&
            "status" in result &&
            result.status === "ended";
          if (refreshMs > 0 && !ended) timer = setTimeout(load, refreshMs);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // An offline poll should not unmount a live editor or stop future polls.
        if (refreshMs && error instanceof ConnectionError) {
          if (!loaded) setError("Connection interrupted. Retrying...");
          timer = setTimeout(load, refreshMs);
          return;
        }
        setError(
          error instanceof Error
            ? error.message
            : "Unable to load interview data.",
        );
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, attempt, refreshMs]);
  return { data, error, retry };
}
