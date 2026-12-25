"use client";
import { useState, useEffect } from "react";
import { io } from "socket.io-client";
import { CodeXml } from "lucide-react";

export default function Home() {
  const [online, setOnline] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    const socket = io();
    socket.on("connect", () =>
      socket
        .timeout(5000)
        .emit("probe", (err: Error | null, value: string) =>
          setOnline(socket.connected && !err && value === "ok"),
        ),
    );
    socket.on("disconnect", () => setOnline(false));
    const check = () =>
      fetch("/api/ready", { cache: "no-store" })
        .then((r) => setReady(r.ok))
        .catch(() => setReady(false));
    void check();
    const timer = setInterval(check, 15000);
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);
  return (
    <main>
      <header>
        <CodeXml size={32} /> CodaLive
      </header>
      <h1>Interview room</h1>
      <p>Service status</p>
      <section aria-live="polite">
        <div>
          Live connection{" "}
          <strong data-ok={online}>
            {online ? "Connected" : "Connecting..."}
          </strong>
        </div>
        <div>
          Database{" "}
          <strong data-ok={ready}>
            {ready === null ? "Checking..." : ready ? "Ready" : "Unavailable"}
          </strong>
        </div>
      </section>
    </main>
  );
}
