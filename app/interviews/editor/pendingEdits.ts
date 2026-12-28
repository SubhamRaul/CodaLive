// Keep only unconfirmed Yjs edits, separately for each room, role and browser tab.
export function pendingEdits(id: string, role: string) {
  const key = "pending-edits:" + role + ":" + id;
  let updates: Uint8Array[] = [];

  try {
    const saved: string[] = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    updates = saved.map((value) =>
      Uint8Array.from(atob(value), (c) => c.charCodeAt(0)),
    );
  } catch {
    // Browser storage can be disabled. The in-memory queue still works on reconnect.
  }

  function persist() {
    try {
      if (!updates.length) {
        sessionStorage.removeItem(key);
        return;
      }
      // Session storage accepts strings. Encode the exact bytes for a safe retry.
      const saved = updates.map((update) => {
        let bytes = "";
        for (const byte of update) bytes += String.fromCharCode(byte);
        return btoa(bytes);
      });
      sessionStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // Continue in memory if this tab runs out of storage.
    }
  }

  function add(update: Uint8Array) {
    updates.push(update);
    persist();
  }

  function confirm(update: Uint8Array) {
    updates = updates.filter((item) => item !== update);
    persist();
  }

  function clear() {
    updates = [];
    persist();
  }

  return { add, confirm, clear, list: () => updates.slice() };
}
