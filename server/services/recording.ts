// Example: "let x = 10" -> "let x = 25" replaces two characters at offset 8.
export function describeChange(before: string, after: string) {
  let offset = 0;
  while (offset < before.length && before[offset] === after[offset]) {
    offset++;
  }

  // Emoji can occupy two UTF-16 positions. Keep the whole character in the edit.
  if (isLowSurrogate(before, offset)) offset--;

  let oldEnd = before.length;
  let newEnd = after.length;
  while (
    oldEnd > offset &&
    newEnd > offset &&
    before[oldEnd - 1] === after[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  if (isLowSurrogate(before, oldEnd)) {
    oldEnd++;
    newEnd++;
  }

  return {
    offset,
    deleteCount: oldEnd - offset,
    insertedText: after.slice(offset, newEnd),
  };
}

function isLowSurrogate(text: string, index: number) {
  const unit = text.charCodeAt(index);
  return unit >= 0xdc00 && unit <= 0xdfff;
}
