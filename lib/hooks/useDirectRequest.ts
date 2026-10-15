import { useCallback, useEffect, useRef, useState } from "react";

export function useDirectRead<T>(
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>
) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    reader: typeof read;
    value?: T;
    error?: string;
    denied?: boolean;
  }>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    read(controller.signal).then(
      value => {
        if (!controller.signal.aborted)
          setResult({ key, attempt, reader: read, value });
      },
      failure => {
        if (!controller.signal.aborted)
          setResult({
            key,
            attempt,
            reader: read,
            error:
              "Unable to verify current connection access or data. Refresh membership and retry.",
            denied: [403, 404].includes(
              (failure as { response?: { status?: number } }).response
                ?.status || 0
            ),
          });
      }
    );
    return () => controller.abort();
  }, [key, attempt, read]);
  const visible =
    key &&
    result?.key === key &&
    result.attempt === attempt &&
    result.reader === read
      ? result
      : undefined;
  return {
    data: visible?.value,
    error: visible?.error,
    denied: visible?.denied,
    loading: !!key && !visible?.value && !visible?.error,
    retry: useCallback(() => setAttempt(value => value + 1), []),
  };
}

export function useDirectMutation<T>(
  complete: (value: T) => void,
  denied: () => void
) {
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const saved = useRef<((signal: AbortSignal) => Promise<T>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      saved.current = null;
    };
  }, []);
  async function execute(operation: (signal: AbortSignal) => Promise<T>) {
    if (!mounted.current || controller.current) return;
    const pending = new AbortController();
    controller.current = pending;
    saved.current = operation;
    setBusy(true);
    setError("");
    setUncertain(false);
    try {
      const value = await operation(pending.signal);
      if (!pending.signal.aborted) {
        saved.current = null;
        complete(value);
      }
    } catch (failure) {
      if (pending.signal.aborted) return;
      const status = (failure as { response?: { status?: number } }).response
        ?.status;
      if (
        status &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429
      ) {
        saved.current = null;
        setError(
          status === 409
            ? "This connection changed or its operation history is full. Refresh before reviewing another operation."
            : status === 403 || status === 404
              ? "Connection access changed. Refresh current workspace membership."
              : "The request was rejected. Review the namespace, approved endpoint, credentials and limits."
        );
        if (status === 403 || status === 404) denied();
      } else {
        setUncertain(true);
        setError(
          "The operation result is uncertain. Retry this exact operation before starting another."
        );
      }
    } finally {
      if (!pending.signal.aborted) setBusy(false);
      if (controller.current === pending) controller.current = null;
    }
  }
  return {
    busy,
    uncertain,
    error,
    execute,
    retry: () => {
      if (saved.current) void execute(saved.current);
    },
  };
}
