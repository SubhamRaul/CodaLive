import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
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
} from "../../../shared/sessions";
import Status, { labels } from "../common/Status";
import { useSessionData } from "../common/useSessionData";

type Props = { query: URLSearchParams; status?: SessionStatus };

function listUrl(query: URLSearchParams) {
  const filters = new URLSearchParams(query);
  const day = filters.get("created");
  if (day) {
    // Match the local calendar day shown in the Created column.
    const start = new Date(day + "T00:00:00");
    if (Number.isFinite(start.getTime())) {
      const next = new Date(start);
      next.setDate(start.getDate() + 1);
      filters.set("createdFrom", start.toISOString());
      filters.set("createdBefore", next.toISOString());
      filters.delete("created");
    }
  }
  return "/api/sessions?" + filters;
}

export default function InterviewList({ query, status }: Props) {
  const router = useRouter();
  const { data, error, retry } = useSessionData<SessionList>(listUrl(query));
  const email = query.get("email") ?? "";
  const created = query.get("created") ?? "";
  const filtered = email || created;

  function statusLink(value?: SessionStatus) {
    const next = new URLSearchParams(query);
    next.delete("page");
    if (value) next.set("status", value);
    else next.delete("status");
    return next.size ? "/?" + next : "/";
  }

  function search(form: HTMLFormElement) {
    const values = new FormData(form);
    const next = new URLSearchParams();
    const address = String(values.get("email")).trim();
    const day = String(values.get("created"));
    if (status) next.set("status", status);
    if (address) next.set("email", address);
    if (day) next.set("created", day);
    router.push(next.size ? "/?" + next : "/");
  }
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
        <Link href={statusLink()} aria-current={!status ? "page" : undefined}>
          All
        </Link>
        {sessionStatuses.map((value) => (
          <Link
            key={value}
            href={statusLink(value)}
            aria-current={status === value ? "page" : undefined}
          >
            {labels[value]}
          </Link>
        ))}
      </nav>

      <form
        className="interview-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          search(event.currentTarget);
        }}
      >
        <label>
          Candidate email
          <input
            type="search"
            name="email"
            defaultValue={email}
            maxLength={254}
            placeholder="Search by email or part of it"
          />
        </label>
        <label>
          Created on
          <input type="date" name="created" defaultValue={created} />
        </label>
        <button>
          <Search size={16} /> Search
        </button>
        {filtered && (
          <Link href={status ? "/?status=" + status : "/"}>Clear filters</Link>
        )}
      </form>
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
            {filtered
              ? "No matching interviews"
              : status || data.page > 1
                ? "No interviews here"
                : "Create your first interview"}
          </h2>
          {filtered || status || data.page > 1 ? (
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
              <span className="candidate-column">Candidate email</span>
              <span>Status</span>
              <span className="duration-column">Duration</span>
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
                  <span className="candidate-column">
                    {item.candidateEmail ?? "No email"}
                  </span>
                  <Status status={item.status} />
                  <span className="duration-column">
                    {item.durationMinutes} min
                  </span>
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
