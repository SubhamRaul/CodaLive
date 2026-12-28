import Link from "next/link";
import {
  Plus,
  Play,
  FileCode2,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
} from "lucide-react";
import {
  languageLabels,
  sessionStatuses,
  type SessionStatus,
  type SessionList,
} from "../../shared/sessions";
import Status, { labels } from "./Status";
import { useSessionData } from "./api";

type Props = { query: URLSearchParams; status?: SessionStatus };

export default function InterviewList({ query, status }: Props) {
  const { data, error, retry } = useSessionData<SessionList>(
    "/api/sessions?" + query,
  );
  function pageLink(page: number) {
    const next = new URLSearchParams(query);
    next.set("page", String(page));
    return "/?" + next;
  }
  const createLink = new URLSearchParams(query);
  createLink.set("interview", "new");
  return (
    <>
      <div className="title-row">
        <h1>Interviews</h1>
        <Link className="primary" href={"/?" + createLink}>
          <Plus size={18} /> New interview
        </Link>
      </div>
      <nav className="filters" aria-label="Filter by status">
        <Link href="/" aria-current={!status ? "page" : undefined}>
          All
        </Link>
        {sessionStatuses.map((value) => (
          <Link
            key={value}
            href={"/?status=" + value}
            aria-current={status === value ? "page" : undefined}
          >
            {labels[value]}
          </Link>
        ))}
      </nav>

      {error && (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Loading interviews...</p>}
      {data && data.items.length === 0 && (
        <div className="empty-state">
          <CalendarDays size={36} aria-hidden />
          <h2>
            {status || data.page > 1
              ? "No interviews here"
              : "Create your first interview"}
          </h2>
          {status || data.page > 1 ? (
            <Link href="/">Show all interviews</Link>
          ) : (
            <p>
              Set a coding problem and a time limit to get a candidate invite
              link.
            </p>
          )}
        </div>
      )}
      {data && data.items.length > 0 && (
        <>
          <div className="interview-list">
            <div className="columns column-labels">
              <span>Interview</span>
              <span>Status</span>
              <span>Duration</span>
              <span>Created</span>
            </div>
            {data.items.map((item) => {
              const detail = new URLSearchParams(query);
              detail.set("interview", item.id);
              return (
                <div className="columns interview-row" key={item.id}>
                  <Link className="item-title" href={"/?" + detail}>
                    <FileCode2 size={20} />
                    <span>
                      {item.title}
                      {item.language && (
                        <small>{languageLabels[item.language]}</small>
                      )}
                    </span>
                  </Link>
                  <Status status={item.status} />
                  <span>{item.durationMinutes} min</span>
                  <time dateTime={item.createdAt}>
                    {new Date(item.createdAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </time>
                  {item.status === "ended" ? (
                    <Link
                      className="replay-link"
                      href={"/?" + detail + "&view=replay"}
                    >
                      <Play size={14} /> Replay
                    </Link>
                  ) : (
                    <ChevronRight size={18} />
                  )}
                </div>
              );
            })}
          </div>
          <nav className="pagination" aria-label="Interview pages">
            <span>
              {data.total} {data.total === 1 ? "interview" : "interviews"}
            </span>
            {data.page > 1 && (
              <Link href={pageLink(data.page - 1)}>
                <ChevronLeft size={16} />
                Previous
              </Link>
            )}
            <span>
              Page {data.page} of {data.totalPages}
            </span>
            {data.page < data.totalPages && (
              <Link href={pageLink(data.page + 1)}>
                Next
                <ChevronRight size={16} />
              </Link>
            )}
          </nav>
        </>
      )}
    </>
  );
}
