import type { NewNote, Note } from "../../../shared/notes";
import type {
  Invitation,
  NewSession,
  SessionDetails,
} from "../../../shared/sessions";

export class ConnectionError extends Error {}

export async function request<T>(
  url: string,
  options: RequestInit,
): Promise<T> {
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
