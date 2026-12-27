import type { editor } from "monaco-editor";
import * as Y from "yjs";

// Both Monaco and Y.Text count offsets in UTF-16 units. Use one character per newline.
export function bindCode(model: editor.ITextModel, doc: Y.Doc) {
  const code = doc.getText("code");
  model.setValue(code.toString());
  model.setEOL(0); // LF
  let applyingRemoteEdit = false;

  const listener = model.onDidChangeContent(({ changes }) => {
    if (applyingRemoteEdit) return;
    doc.transact(() => {
      // Start at the end so earlier offsets stay valid for multi-cursor edits.
      for (const change of [...changes].sort(
        (a, b) => b.rangeOffset - a.rangeOffset,
      )) {
        if (change.rangeLength)
          code.delete(change.rangeOffset, change.rangeLength);
        if (change.text) code.insert(change.rangeOffset, change.text);
      }
    }, model);
  });

  function showChanges(event: Y.YTextEvent) {
    if (event.transaction.origin === model) return;
    applyingRemoteEdit = true;
    try {
      let offset = 0;
      for (const part of event.delta) {
        if (part.retain) {
          offset += part.retain;
          continue;
        }
        const text = typeof part.insert === "string" ? part.insert : "";
        const start = model.getPositionAt(offset);
        const end = model.getPositionAt(offset + (part.delete ?? 0));
        model.applyEdits([
          {
            range: {
              startLineNumber: start.lineNumber,
              startColumn: start.column,
              endLineNumber: end.lineNumber,
              endColumn: end.column,
            },
            text,
          },
        ]);
        offset += text.length;
      }
    } finally {
      applyingRemoteEdit = false;
    }
  }

  code.observe(showChanges);
  return () => {
    listener.dispose();
    code.unobserve(showChanges);
  };
}
