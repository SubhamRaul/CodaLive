import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { sessionStatuses } from "../../shared/sessions";
import NewInterview from "./NewInterview";
import InterviewDetails from "./InterviewDetails";
import InterviewList from "./InterviewList";

export default function Dashboard() {
  const query = useSearchParams();
  const interview = query.get("interview");
  const status = sessionStatuses.find((value) => value === query.get("status"));
  const page = Number(query.get("page") || 1);
  const listQuery = new URLSearchParams();
  if (status) listQuery.set("status", status);
  if (Number.isInteger(page) && page > 1 && page <= 1000000)
    listQuery.set("page", String(page));

  if (!interview)
    return (
      <InterviewList
        key={listQuery.toString()}
        query={listQuery}
        status={status}
      />
    );

  return (
    <>
      <Link className="return" href={listQuery.size ? "/?" + listQuery : "/"}>
        <ArrowLeft size={17} /> Back to interviews
      </Link>
      {interview === "new" ? (
        <NewInterview />
      ) : (
        <InterviewDetails key={interview} id={interview} />
      )}
    </>
  );
}
