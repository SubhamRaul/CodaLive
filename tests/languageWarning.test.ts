import test from "node:test";
import assert from "node:assert/strict";
import { languageWarning } from "../app/interviews/editor/languageWarning";
import {
  editorLanguages,
  languageLabels,
  type EditorLanguage,
} from "../shared/sessions";

test("language warnings respect the selected language and unrestricted mode", () => {
  const samples: Record<EditorLanguage, string> = {
    javascript: "console.log(42);",
    java: "System.out.println(42);",
    python: "print(42)",
    c: "#include <stdio.h>\nint main(void) { return 0; }",
    cpp: "#include <iostream>\nint main() { std::cout << 42; }",
    typescript: "const count: number = 42;\nconsole.log(count);",
  };
  for (const language of editorLanguages) {
    const code = samples[language];
    assert.equal(languageWarning(code, null), "");
    assert.equal(languageWarning(code, language), "");
    const other = language === "python" ? "java" : "python";
    assert.ok(languageWarning(code, other).includes(languageLabels[language]));
  }
  assert.equal(languageWarning("int n = 1;", "c"), "");
  assert.equal(languageWarning('int main() {\n printf("hi");\n}', "cpp"), "");
  assert.equal(languageWarning("const n = 1;", "typescript"), "");
  assert.match(languageWarning("std::cout << 42;", "c"), /C\+\+/);
  assert.match(
    languageWarning("let n: number = 1;", "javascript"),
    /TypeScript/,
  );
});
