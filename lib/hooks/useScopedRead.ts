import { useEffect, useState } from "react";
import { getErrorMessage } from "@/lib/utils/errorHandling";

// Key-gated rendering clears old tenant data in the render that changes scope,
// before effects run. Cleanup prevents delayed requests from restoring it.
export function useScopedRead<T>(key: string | null, read: () => Promise<T>) {
  const [result, setResult] = useState<{
    key: string;
    value?: T;
    error?: string;
  }>({ key: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    setResult({ key });
    read().then(
      value => {
        if (current) setResult({ key, value });
      },
      error => {
        if (current)
          setResult({
            key,
            error: getErrorMessage(
              error,
              "Unable to load data. Check your connection and retry."
            ),
          });
      }
    );
    return () => {
      current = false;
    };
  }, [key, read, attempt]);
  const visible = key !== null && result.key === key ? result : undefined;
  return {
    data: visible?.value,
    error: visible?.error,
    loading: key !== null && !visible?.value && !visible?.error,
    retry: () => setAttempt(value => value + 1),
  };
}
