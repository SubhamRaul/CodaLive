import { formatTime } from "../common/formatTime";

// Separate rows keep a note and a typing start clickable at the same time.
export default function MarkerRow({
  kind,
  times,
  duration,
  seek,
}: {
  kind: "typing" | "note";
  times: number[];
  duration: number;
  seek: (position: number) => void;
}) {
  const label =
    kind === "typing" ? "Candidate started typing" : "Interviewer note";
  return (
    <div className={"marker-row " + kind}>
      {times.map((time, index) => {
        const percent = duration === 0 ? 0 : (time / duration) * 100;
        const description = label + " at " + formatTime(time);
        return (
          <button
            key={index}
            style={{ left: percent + "%" }}
            title={description}
            aria-label={description}
            onClick={() => seek(time)}
          />
        );
      })}
    </div>
  );
}
