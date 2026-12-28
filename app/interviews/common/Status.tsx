import type { SessionStatus } from "../../../shared/sessions";
export const labels = {
  not_started: "Not started",
  live: "Live",
  ended: "Ended",
};

export default function Status({ status }: { status: SessionStatus }) {
  return <span className={"badge " + status}>{labels[status]}</span>;
}
