import { useCallback, useEffect, useState } from "react";
import { ConnectionError, request } from "./api";

// Cancel the previous request when the user changes filters or leaves this page.
export function useSessionData<T>(url: string, refreshMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let loaded = false;
    let timer: ReturnType<typeof setTimeout>;
    setData(null);
    setError("");
    async function load() {
      try {
        const result = await request<T>(url, { signal: controller.signal });
        if (!controller.signal.aborted) {
          loaded = true;
          setData(result);
          setError("");
          const ended =
            result &&
            typeof result === "object" &&
            "status" in result &&
            result.status === "ended";
          if (refreshMs > 0 && !ended) timer = setTimeout(load, refreshMs);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // An offline poll should not unmount a live editor or stop future polls.
        if (refreshMs && error instanceof ConnectionError) {
          if (!loaded) setError("Connection interrupted. Retrying...");
          timer = setTimeout(load, refreshMs);
          return;
        }
        setError(
          error instanceof Error
            ? error.message
            : "Unable to load interview data.",
        );
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, attempt, refreshMs]);
  return { data, error, retry };
}
