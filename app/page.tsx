"use client";
import { useState, useEffect } from "react";
import Account from "./Account";
import { io } from "socket.io-client";
import { CodeXml } from "lucide-react";

export default function Home() {
  const [online, setOnline] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    const socket = io();
    socket.on("connect", () => {
      socket
        .timeout(5000)
        .emit("probe", (error: Error | null, reply: string) => {
          setOnline(socket.connected && !error && reply === "ok");
        });
    });
    socket.on("disconnect", () => setOnline(false));

    async function checkDatabase() {
      try {
        const response = await fetch("/api/ready", { cache: "no-store" });
        setReady(response.ok);
      } catch {
        setReady(false);
      }
    }

    void checkDatabase();
    const timer = setInterval(checkDatabase, 15000);
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);
  let databaseStatus = "Checking...";
  if (ready !== null) databaseStatus = ready ? "Ready" : "Unavailable";

  return (
    <main>
      <header className="brand">
        <CodeXml size={32} /> CodaLive
      </header>
      <Account />
      <details className="service-status">
        <summary>Service status</summary>
        <section aria-live="polite">
          <div>
            Live connection{" "}
            <strong data-ok={online}>
              {online ? "Connected" : "Connecting..."}
            </strong>
          </div>
          <div>
            Database <strong data-ok={ready}>{databaseStatus}</strong>
          </div>
        </section>
      </details>
    </main>
  );
}
