import { useEffect, useRef, useState } from "react";
import { loader } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import type { Socket } from "socket.io-client";
import * as Y from "yjs";
import {
  editorLanguages,
  languageLabels,
  type EditorLanguage,
} from "../../shared/sessions";
import { languageWarning } from "./languageWarning";
import { bindCode } from "./bindCode";

export default function CodeEditor({
  socket,
  role,
  language,
}: {
  socket: Socket;
  role: "owner" | "candidate";
  language: EditorLanguage | null;
}) {
  const canChoose = role === "candidate" && !language;
  const picker = useRef<HTMLSelectElement>(null);
  const changeLanguage = useRef<((value: string) => void) | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Loading editor...");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const doc = new Y.Doc();
    let editor: editor.IStandaloneCodeEditor | undefined;
    let unbind: (() => void) | undefined;
    let warningTimer: ReturnType<typeof setTimeout>;
    let closed = false;
    let pending = 0;

    function fail() {
      if (closed) return;
      editor?.updateOptions({ readOnly: true });
      setError(
        "Code could not sync. Copy any unsent changes before refreshing.",
      );
    }

    function receive(update: ArrayBuffer) {
      Y.applyUpdate(doc, new Uint8Array(update), socket);
    }

    async function send(update: Uint8Array, origin: unknown) {
      // Applying a received update also fires Yjs's update event.
      if (origin === socket || closed) return;
      pending++;
      setStatus("Syncing...");
      try {
        const accepted = await socket
          .timeout(10000)
          .emitWithAck("editor:update", update);
        if (!accepted) fail();
      } catch {
        fail();
      } finally {
        pending--;
        if (!closed && !pending) setStatus("Synced");
      }
    }

    async function open() {
      // Monaco workers need an absolute URL to load language services.
      loader.config({ paths: { vs: window.location.origin + "/monaco/vs" } });
      const monaco = await loader.init();
      if (closed) return;
      socket.on("editor:update", receive);
      const snapshot = await socket.timeout(10000).emitWithAck("editor:sync");
      if (closed || !container.current) return;
      if (!snapshot) return fail();
      receive(snapshot);
      editor = monaco.editor.create(container.current, {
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
      const model = editor.getModel()!;
      unbind = bindCode(model, doc);
      const code = doc.getText("code");

      function checkLanguage() {
        const selected = editorLanguages.find(
          (name) => name === model.getLanguageId(),
        );
        setWarning(
          selected ? languageWarning(code.toString(), selected, canChoose) : "",
        );
      }

      // Recheck existing code immediately when the candidate switches languages.
      changeLanguage.current = (value) => {
        monaco.editor.setModelLanguage(model, value);
        checkLanguage();
      };
      checkLanguage();
      code.observe(() => {
        clearTimeout(warningTimer);
        warningTimer = setTimeout(checkLanguage, 400);
      });
      doc.on("update", send);
      setStatus("Synced");
    }

    open().catch(fail);
    return () => {
      closed = true;
      clearTimeout(warningTimer);
      socket.off("editor:update", receive);
      changeLanguage.current = null;
      unbind?.();
      editor?.dispose();
      doc.destroy();
    };
  }, [socket, language, canChoose]);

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
              onChange={(event) => changeLanguage.current?.(event.target.value)}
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
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          <span role="status">{status}</span>
        )}
      </div>
      {warning && (
        <p className="language-warning" role="status">
          {warning}
        </p>
      )}
      <div className="code-surface" ref={container} />
    </div>
  );
}
