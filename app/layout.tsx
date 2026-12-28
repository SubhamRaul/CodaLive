import "@fontsource-variable/inter";
import "./style.css";
import "./auth/auth.css";
import "./interviews/dashboard/dashboard.css";
import "./interviews/summary/summary.css";
import "./interviews/editor/editor.css";
import "./interviews/room/room.css";
import "./interviews/replay/replay.css";

export const metadata = { title: "CodaLive | Interview room" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
