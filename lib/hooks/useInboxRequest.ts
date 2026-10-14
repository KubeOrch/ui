import { useCallback, useEffect, useRef, useState } from "react";

export function useInboxRead<T>(
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>
) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    reader?: typeof read;
    data?: T;
    error?: string;
    denied?: boolean;
  }>({ key: "", attempt: -1 });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    read(controller.signal).then(
      data => {
        if (!controller.signal.aborted)
          setResult({ key, attempt, reader: read, data });
      },
      error => {
        if (!controller.signal.aborted) {
          const status = (error as { response?: { status?: number } }).response
            ?.status;
          setResult({
            key,
            attempt,
            reader: read,
            error:
              status === 409
                ? "This inbox snapshot changed. Refresh the first page before continuing."
                : "Inbox access or data could not be verified. Refresh current membership and retry.",
            denied: status === 403 || status === 404,
          });
        }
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

export function useInboxMutation<T>(
  onSuccess: (value: T) => void,
  onDenied: () => void
) {
  const mounted = useRef(false);
  const active = useRef<AbortController | null>(null);
  const saved = useRef<((signal: AbortSignal) => Promise<T>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
      saved.current = null;
    };
  }, []);
  async function execute(operation: (signal: AbortSignal) => Promise<T>) {
    if (active.current || saved.current) return;
    saved.current = operation;
    await run(operation);
  }
  async function run(operation: (signal: AbortSignal) => Promise<T>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setUncertain(false);
    setError("");
    try {
      const result = await operation(controller.signal);
      if (mounted.current && !controller.signal.aborted) {
        saved.current = null;
        onSuccess(result);
      }
    } catch (failure) {
      if (!mounted.current || controller.signal.aborted) return;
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
            ? "Your personal state or snapshot changed, or its operation limit was reached. Refresh before reviewing another operation."
            : status === 403 || status === 404
              ? "Inbox access changed. Refresh current membership before continuing."
              : "The inbox request was rejected. Review its source and limits before retrying."
        );
        if (status === 403 || status === 404) onDenied();
      } else {
        setUncertain(true);
        setError(
          "The inbox operation outcome is uncertain. Retry this same operation before starting another."
        );
      }
    } finally {
      if (mounted.current && !controller.signal.aborted) setBusy(false);
      if (active.current === controller) active.current = null;
    }
  }
  return {
    busy,
    uncertain,
    error,
    execute,
    retry: () => {
      if (saved.current) void run(saved.current);
    },
    dismiss: () => {
      if (!active.current && !saved.current) setError("");
    },
  };
}
