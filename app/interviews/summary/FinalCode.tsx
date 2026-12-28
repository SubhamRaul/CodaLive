import { useEffect, useState } from "react";
import ReadOnlyCode from "../editor/ReadOnlyCode";
import type { EditorLanguage } from "../../../shared/sessions";
import { pendingEdits } from "../editor/pendingEdits";

export default function FinalCode({
  id,
  role,
  code,
  language,
}: {
  id: string;
  role: "owner" | "candidate";
  code?: string;
  language: EditorLanguage | null;
}) {
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    const pending = pendingEdits(id, role);
    if (pending.list().length) {
      setUnconfirmed(true);
      pending.clear();
    }
  }, [id, role]);

  return (
    <div className="shared-code">
      <div className="title-row">
        <b>Interview completed</b>
        <span>Final code - Read only</span>
      </div>
      {unconfirmed && (
        <p role="alert">
          Some edits were unconfirmed when the interview ended. Only the final
          saved code is shown.
        </p>
      )}
      {code === undefined ? (
        <p>No final code is available for this interview.</p>
      ) : (
        <ReadOnlyCode label="Final code" code={code} language={language} />
      )}
    </div>
  );
}
