import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type GoogleIdentity = {
  initialize(options: {
    client_id: string;
    callback: (result: { credential: string }) => void;
  }): void;
  renderButton(
    element: HTMLElement,
    options: { theme: string; size: string; width: number; text: string },
  ): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } };
  }
}

export default function GoogleButton({
  onCredential,
}: {
  onCredential: (token: string) => void;
}) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const callback = useRef(onCredential);
  useEffect(() => {
    callback.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!ready) return;
    const element = container.current;
    const google = window.google?.accounts.id;
    if (!clientId || !google || !element) {
      setFailed(true);
      return;
    }
    google.initialize({
      client_id: clientId,
      callback: ({ credential }) => callback.current(credential),
    });
    // Google renders an iframe. Match its width to the email fields on resize.
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      const width = Math.min(element.clientWidth, 400);
      if (!width || width === lastWidth) return;
      lastWidth = width;
      element.replaceChildren();
      google.renderButton(element, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        width,
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready, clientId]);
  if (!clientId || failed)
    return <p>Google sign-in is unavailable. Use email to continue.</p>;
  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        onReady={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      <div ref={container} />
      <div className="auth-divider">or continue with email</div>
    </>
  );
}
