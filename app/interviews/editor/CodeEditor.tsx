import { useEffect, useMemo, useRef, useState } from "react";
import { loader } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import type { Socket } from "socket.io-client";
import {
  editorLanguages,
  languageLabels,
  type EditorLanguage,
} from "../../../shared/sessions";
import { languageWarning } from "./languageWarning";
import { pendingEdits } from "./pendingEdits";
import { syncEditor } from "./syncEditor";

export default function CodeEditor({
  id,
  socket,
  connectionId,
  role,
  language,
}: {
  id: string;
  socket: Socket;
  connectionId?: string;
  role: "owner" | "candidate";
  language: EditorLanguage | null;
}) {
  const canChoose = !language;
  const picker = useRef<HTMLSelectElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<editor.IStandaloneCodeEditor>();
  const pending = useMemo(() => pendingEdits(id, role), [id, role]);
  const [status, setStatus] = useState("Loading editor...");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [discarded, setDiscarded] = useState(false);

  // Keep Monaco on screen during outages. Only the Yjs binding gets replaced.
  useEffect(() => {
    let instance: editor.IStandaloneCodeEditor | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;

    async function open() {
      loader.config({ paths: { vs: window.location.origin + "/monaco/vs" } });
      const monaco = await loader.init();
      if (closed || !container.current) return;
      instance = monaco.editor.create(container.current, {
        readOnly: true,
        language: language ?? picker.current?.value ?? "plaintext",
        renderValidationDecorations: language ? "on" : "off",
        theme: "vs-dark",
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 15,
        scrollBeyondLastLine: false,
        padding: { top: 14 },
        ariaLabel: "Shared code",
      });
      const model = instance.getModel()!;
      function checkLanguage() {
        const selected = editorLanguages.find(
          (name) => name === model.getLanguageId(),
        );
        setWarning(
          selected
            ? languageWarning(
                model.getValue(),
                selected,
                canChoose || role === "owner",
              )
            : "",
        );
      }
      model.onDidChangeLanguage(checkLanguage);
      model.onDidChangeContent(() => {
        clearTimeout(timer);
        timer = setTimeout(checkLanguage, 400);
      });
      setEditor(instance);
    }
    open().catch(() =>
      setError("Unable to load the editor. Refresh to retry."),
    );
    return () => {
      closed = true;
      clearTimeout(timer);
      instance?.dispose();
    };
  }, [language, canChoose, role]);

  useEffect(() => {
    if (!editor || !connectionId) return;
    setError("");
    return syncEditor(
      editor,
      socket,
      connectionId,
      pending,
      setStatus,
      setError,
    );
  }, [editor, socket, connectionId, pending, attempt]);

  async function changeLanguage(value: string) {
    const monaco = await loader.init();
    const model = editor?.getModel();
    if (model) monaco.editor.setModelLanguage(model, value);
  }

  function restoreSavedCode() {
    if (
      !window.confirm("Discard unconfirmed changes and reload the saved code?")
    )
      return;
    pending.clear();
    setDiscarded(true);
    setAttempt(attempt + 1);
  }

  return (
    <div className="shared-code">
      <div className="title-row">
        <b>Shared code{language && " - " + languageLabels[language]}</b>
        {canChoose && (
          <label className="language-picker">
            Language
            <select
              ref={picker}
              defaultValue="plaintext"
              onChange={(event) => changeLanguage(event.target.value)}
            >
              <option value="plaintext">Plain text</option>
              {editorLanguages.map((value) => (
                <option key={value} value={value}>
                  {languageLabels[value]}
                </option>
              ))}
            </select>
          </label>
        )}
        <span role="status">{connectionId ? status : "Read only"}</span>
      </div>
      {error && connectionId && (
        <div role="alert">
          {error}{" "}
          {editor && (
            <>
              <button onClick={() => setAttempt(attempt + 1)}>Retry</button>
              {pending.list().length > 0 && (
                <button className="secondary" onClick={restoreSavedCode}>
                  Discard unconfirmed edits
                </button>
              )}
            </>
          )}
        </div>
      )}
      {discarded && <p role="alert">Unconfirmed edits were discarded.</p>}
      {warning && (
        <p className="language-warning" role="status">
          {warning}
        </p>
      )}
      <div className="code-surface" ref={container} />
    </div>
  );
}
