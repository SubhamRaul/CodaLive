import { useEffect, useState } from "react";
import { Editor, loader } from "@monaco-editor/react";
import type { EditorLanguage } from "../../shared/sessions";
import { pendingEdits } from "./pendingEdits";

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
  const [ready, setReady] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    const pending = pendingEdits(id, role);
    if (pending.list().length) {
      setUnconfirmed(true);
      pending.clear();
    }
    loader.config({ paths: { vs: window.location.origin + "/monaco/vs" } });
    setReady(true);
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
        ready && (
          <Editor
            height="55vh"
            theme="vs-dark"
            language={language ?? "plaintext"}
            value={code}
            options={{
              ariaLabel: "Final code",
              readOnly: true,
              domReadOnly: true,
              minimap: { enabled: false },
              renderValidationDecorations: "off",
              scrollBeyondLastLine: false,
              fontSize: 15,
            }}
          />
        )
      )}
    </div>
  );
}
