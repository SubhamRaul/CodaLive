import { languageLabels, type EditorLanguage } from "../../shared/sessions";

// Look for common statements at the beginning of a line.
function detectLanguage(line: string): EditorLanguage | null {
  if (
    /^(?:async\s+)?def\s+\w+\s*\(|^print\s*\(|^(?:if|elif|for|while|class)\s+.+:\s*$/.test(
      line,
    )
  )
    return "python";

  if (
    /^#\s*include\s*<(iostream|vector|string|bits\/stdc\+\+\.h)>/.test(line) ||
    /^(?:using\s+namespace\s+std\b|std::|(?:cout|cin|cerr)\s*(?:<<|>>))/.test(
      line,
    )
  )
    return "cpp";

  if (
    /^#\s*include\s*<(stdio|stdlib|string|math|stdbool)\.h>|^(printf|scanf|puts)\s*\(|^int\s+main\s*\(/.test(
      line,
    )
  )
    return "c";

  if (
    /^(?:export\s+)?(?:type\s+\w+\s*=|interface\s+\w+|(?:const|let|var)\s+[\w$]+\s*:)/.test(
      line,
    ) ||
    /^(?:export\s+)?(?:async\s+)?function\s+\w+\s*\([^)]*\w+\s*:/.test(line)
  )
    return "typescript";

  if (
    /^(?:const|let)\s+[\w$]+\s*=|^(?:async\s+)?function\s+[\w$]+\s*\(|^console\.log\s*\(/.test(
      line,
    )
  )
    return "javascript";

  if (
    /^(?:public\s+class\s+\w+|(?:public\s+)?static\s+void\s+main\s*\()|^System\.out\.print/.test(
      line,
    )
  )
    return "java";

  return null;
}

export function languageWarning(
  code: string,
  expected: EditorLanguage | null,
  candidateSelected = false,
) {
  if (!expected) return "";

  for (const line of code.split("\n")) {
    const detected = detectLanguage(line.trim());
    if (!detected || detected === expected) continue;

    // These languages share syntax. For example, int main() is valid in C++.
    if (expected === "cpp" && detected === "c") continue;
    if (expected === "typescript" && detected === "javascript") continue;
    if (expected === "java" && /^interface\s/.test(line.trim())) continue;

    return (
      "This looks like " +
      languageLabels[detected] +
      (candidateSelected ? ". You selected " : ". The interviewer selected ") +
      languageLabels[expected] +
      "."
    );
  }
  return "";
}
