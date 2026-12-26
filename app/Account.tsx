import { Suspense, useEffect, useState, type FormEvent } from "react";
import { LogOut } from "lucide-react";
import Dashboard from "./interviews/Dashboard";
import GoogleButton from "./GoogleButton";

type Mode = "login" | "signup" | "verify";
export default function Account() {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [signedIn, setSignedIn] = useState("");
  const [credential, setCredential] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    async function restoreSession() {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store" });
        if (response.ok) setSignedIn((await response.json()).data.email);
        else if (response.status !== 401)
          setMessage("Unable to check your session.");
      } catch {
        setMessage("Check your connection and try again.");
      } finally {
        setBusy(false);
      }
    }
    void restoreSession();
  }, []);

  function changeMode(next: Mode) {
    setMode(next);
    setMessage("");
    setCredential("");
  }

  async function submit(
    action: Mode | "google" | "resend" | "logout",
    body: Record<string, string>,
  ) {
    setMessage("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const { data, error } = await response.json();
      if (!response.ok) {
        if (error.code === "EMAIL_NOT_VERIFIED") changeMode("verify");
        setMessage(error.message);
        return;
      }
      if (data.needsVerification) {
        setEmail(data.email);
        setCredential(body.credential || "");
        setMode("verify");
      } else if (data.sent) {
        setMessage("Check your inbox for a new code.");
      } else {
        setSignedIn(data.email || "");
        changeMode("login");
      }
    } catch {
      setMessage("Unable to reach CodaLive. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (mode === "verify") {
      const code = String(form.get("code"));
      if (credential) void submit("google", { credential, code });
      else void submit("verify", { email, code });
    } else {
      void submit(mode, { email, password: String(form.get("password")) });
    }
  }

  if (signedIn)
    return (
      <div className="workspace">
        <div className="account-bar">
          <span>{signedIn}</span>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => submit("logout", {})}
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
        {message && <p role="alert">{message}</p>}
        <Suspense fallback={<p>Loading interviews...</p>}>
          <Dashboard />
        </Suspense>
      </div>
    );

  const titles = {
    login: "Sign in",
    signup: "Create account",
    verify: "Check your email",
  };
  return (
    <article>
      <h1>{titles[mode]}</h1>
      {mode !== "verify" && !busy && (
        <GoogleButton
          onCredential={(credential) => submit("google", { credential })}
        />
      )}
      <form key={mode} onSubmit={handleSubmit}>
        {mode === "verify" ? (
          <>
            <p>
              Enter the six-digit code for {email}. Codes expire after 10
              minutes.
            </p>
            <label>
              Verification code
              <input
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
              />
            </label>
          </>
        ) : (
          <>
            <label>
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
              />
            </label>
          </>
        )}
        <button disabled={busy}>
          {busy
            ? "Please wait..."
            : mode === "verify"
              ? "Verify code"
              : titles[mode]}
        </button>
      </form>
      <p role="status">{message}</p>
      {mode === "verify" && (
        <button
          className="link"
          disabled={busy}
          onClick={() =>
            credential
              ? submit("google", { credential })
              : submit("resend", { email })
          }
        >
          Resend code
        </button>
      )}
      <button
        className="link"
        disabled={busy}
        onClick={() => changeMode(mode === "login" ? "signup" : "login")}
      >
        {mode === "login" ? "Create account" : "Back to sign in"}
      </button>
    </article>
  );
}
