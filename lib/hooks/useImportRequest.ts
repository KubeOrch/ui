import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import { ImportInputError } from "@/lib/services/import";

export function useImportRead<T>(
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>
) {
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    reader?: typeof read;
    data?: T;
    error?: string;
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
            error: getErrorMessage(
              error,
              "Unable to verify current import access. Refresh and try again."
            ),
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
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return {
    data: visible?.data,
    error: visible?.error,
    loading: !!key && !visible?.data && !visible?.error,
    retry,
  };
}

export function useImportMutation<T>(
  onSuccess: (value: T) => void,
  onDenied?: () => void,
  onActivity?: (active: boolean) => void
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
    saved.current = operation;
    const pending = new AbortController();
    controller.current = pending;
    onActivity?.(true);
    setBusy(true);
    setError("");
    setUncertain(false);
    try {
      const value = await operation(pending.signal);
      if (mounted.current && !pending.signal.aborted) {
        saved.current = null;
        onActivity?.(false);
        onSuccess(value);
      }
    } catch (failure) {
      if (!mounted.current || pending.signal.aborted) return;
      const status =
        failure instanceof ImportInputError
          ? 400
          : (failure as { response?: { status?: number } }).response?.status;
      if (
        status &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429
      ) {
        saved.current = null;
        onActivity?.(false);
        setConflict(status === 409);
        setError(
          status === 409
            ? "Import changed or an operation already exists. Refresh before reviewing or submitting again."
            : status === 403
              ? "Import access changed. Refresh workspace membership before continuing."
              : getErrorMessage(failure, "Import request was rejected.")
        );
        if (status === 403) onDenied?.();
      } else {
        setUncertain(true);
        setError(
          "The operation result is uncertain. Retry the same operation with its original request, or refresh the imports before starting another."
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
