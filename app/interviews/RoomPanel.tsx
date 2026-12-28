import { useState, type ReactNode } from "react";
import { BookOpen, LockKeyhole } from "lucide-react";

export default function RoomPanel({
  title,
  problem,
  count,
  children,
}: {
  title: string;
  problem: string;
  count: number;
  children: ReactNode;
}) {
  const [tab, setTab] = useState("problem");

  return (
    <aside
      className="private-notes room-panel"
      aria-label="Interview materials"
    >
      <div
        className="room-tabs"
        role="tablist"
        aria-label="Interview materials"
      >
        {["problem", "notes"].map((name) => (
          <button
            key={name}
            id={name + "-tab"}
            role="tab"
            aria-controls={name + "-panel"}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              const next = name === "problem" ? "notes" : "problem";
              setTab(next);
              document.getElementById(next + "-tab")?.focus();
            }}
          >
            {name === "problem" ? (
              <>
                <BookOpen size={16} /> Problem
              </>
            ) : (
              <>
                <LockKeyhole size={16} /> Private notes <span>{count}</span>
              </>
            )}
          </button>
        ))}
      </div>
      {/* Hide inactive content so switching tabs keeps the draft and scroll position. */}
      <div
        id="problem-panel"
        role="tabpanel"
        aria-labelledby="problem-tab"
        hidden={tab !== "problem"}
        tabIndex={0}
      >
        <h3>{title}</h3>
        <p className="problem">{problem}</p>
      </div>
      <div
        id="notes-panel"
        role="tabpanel"
        aria-labelledby="notes-tab"
        hidden={tab !== "notes"}
        tabIndex={0}
      >
        {children}
      </div>
    </aside>
  );
}
