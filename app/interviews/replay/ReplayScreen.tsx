import Link from "next/link";
import type { Replay } from "../../../shared/replay";
import { useSessionData } from "../common/useSessionData";
import ReplayPlayer from "./ReplayPlayer";

export default function ReplayScreen({
  id,
  summaryUrl,
}: {
  id: string;
  summaryUrl: string;
}) {
  const { data, error, retry } = useSessionData<Replay>(
    "/api/sessions/" + encodeURIComponent(id) + "/replay",
  );

  return (
    <article className="detail replay">
      <div className="title-row">
        <span className="badge">Interview replay</span>
        <Link href={summaryUrl}>View summary</Link>
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={retry}>
            Retry
          </button>
        </p>
      ) : data ? (
        <ReplayPlayer replay={data} />
      ) : (
        <p role="status">Loading replay...</p>
      )}
    </article>
  );
}
