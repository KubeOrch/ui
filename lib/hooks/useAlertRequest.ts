import { useCallback, useEffect, useRef, useState } from "react";

export function useAlertRead<T>(
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>
) {
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    reader?: typeof read;
    data?: T;
    error?: string;
    denied?: boolean;
  }>({ key: "", attempt: -1 });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    read(controller.signal).then(
      data => {
        if (!controller.signal.aborted)
          setResult({ key, attempt, reader: read, data });
      },
      error => {
        if (!controller.signal.aborted)
          setResult({
            key,
            attempt,
            reader: read,
            error:
              "Unable to verify current alert access or data. Refresh membership and retry.",
            denied:
              (error as { response?: { status?: number } }).response?.status ===
              403,
          });
      }
    );
    return () => controller.abort();
  }, [key, read, attempt]);
  const visible =
    key &&
    result.key === key &&
    result.attempt === attempt &&
    result.reader === read
      ? result
      : undefined;
  return {
    data: visible?.data,
    error: visible?.error,
    denied: visible?.denied,
    loading: !!key && !visible?.data && !visible?.error,
    retry: useCallback(() => setAttempt(value => value + 1), []),
  };
}

export function useAlertMutation<T>(
  onSuccess: (value: T) => void,
  onDenied: () => void
) {
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const saved = useRef<((signal: AbortSignal) => Promise<T>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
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
    if (controller.current) return;
    const pending = new AbortController();
    controller.current = pending;
    saved.current = operation;
    setBusy(true);
    setError("");
    setUncertain(false);
    setConflict(false);
    try {
      const result = await operation(pending.signal);
      if (mounted.current && !pending.signal.aborted) {
        saved.current = null;
        onSuccess(result);
      }
    } catch (failure) {
      if (!mounted.current || pending.signal.aborted) return;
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
        setConflict(status === 409);
        setError(
          status === 409
            ? "Alert changed or its operation history is full. Refresh before reviewing another operation."
            : status === 403
              ? "Alert access changed. Refresh current workspace membership."
              : "Alert request was rejected. Review its source, current channels and limits before trying again."
        );
        if (status === 403) onDenied();
      } else {
        setUncertain(true);
        setError(
          "The operation result is uncertain. Retry the same operation with its original request before starting another."
        );
      }
    } finally {
      if (mounted.current) setBusy(false);
      if (controller.current === pending) controller.current = null;
    }
  }
  return {
    busy,
    uncertain,
    conflict,
    error,
    execute,
    retry: () => {
      if (saved.current) void execute(saved.current);
    },
  };
}
