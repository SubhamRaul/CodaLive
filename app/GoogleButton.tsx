import Script from "next/script";
import { useRef, useState } from "react";

type GoogleIdentity = {
  initialize(options: {
    client_id: string;
    callback: (result: { credential: string }) => void;
  }): void;
  renderButton(
    element: HTMLElement,
    options: { theme: string; size: string; width: number },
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
  function showButton() {
    const google = window.google?.accounts.id;
    if (!clientId || !google || !container.current) {
      setFailed(true);
      return;
    }
    google.initialize({
      client_id: clientId,
      callback: ({ credential }) => onCredential(credential),
    });
    container.current.replaceChildren();
    google.renderButton(container.current, {
      theme: "outline",
      size: "large",
      width: 320,
    });
  }
  if (!clientId || failed)
    return <p>Google sign-in is unavailable. Use email to continue.</p>;
  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        onReady={showButton}
        onError={() => setFailed(true)}
      />
      <div ref={container} />
    </>
  );
}
