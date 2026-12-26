import { useEffect, useState } from "react";
import type { NewSession, SessionDetails } from "../../shared/sessions";

async function request<T>(url: string, options: RequestInit): Promise<T> {
  let response;
  try {
    response = await fetch(url, { ...options, cache: "no-store" });
  } catch {
    throw new Error(
      "Unable to reach CodaLive. Check your connection and try again.",
    );
  }
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401)
      throw new Error("Your session expired. Refresh the page to sign in.");
    const emailError = result.error.fields?.candidateEmail?.[0];
    throw new Error(emailError || result.error.message);
  }
  return result.data;
}

export function createInterview(input: NewSession) {
  return request<SessionDetails>("/api/sessions", {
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
export function useSessionData<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    async function load() {
      try {
        const result = await request<T>(url, { signal: controller.signal });
        if (!controller.signal.aborted) setData(result);
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(
          error instanceof Error
            ? error.message
            : "Unable to load interview data.",
        );
      }
    }
    void load();
    return () => controller.abort();
  }, [url, attempt]);
  return { data, error, retry: () => setAttempt(attempt + 1) };
}
