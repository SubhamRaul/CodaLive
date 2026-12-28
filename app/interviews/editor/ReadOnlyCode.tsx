import { memo, useEffect, useState } from "react";
import { Editor, loader } from "@monaco-editor/react";
import type { EditorLanguage } from "../../../shared/sessions";

// A timer tick often leaves the text unchanged. Skip those Monaco updates.
export default memo(function ReadOnlyCode({
  label,
  language,
  code,
}: {
  label: string;
  language: EditorLanguage | null;
  code: string;
}) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loader.config({ paths: { vs: window.location.origin + "/monaco/vs" } });
    setReady(true);
  }, []);

  if (!ready) return <p role="status">Loading editor...</p>;
  return (
    <Editor
      height="55vh"
      theme="vs-dark"
      language={language ?? "plaintext"}
      value={code}
      options={{
        ariaLabel: label,
        readOnly: true,
        domReadOnly: true,
        minimap: { enabled: false },
        renderValidationDecorations: "off",
        scrollBeyondLastLine: false,
        fontSize: 15,
      }}
    />
  );
});
