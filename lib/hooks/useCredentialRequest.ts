import { useCallback, useEffect, useRef, useState } from "react";
import {
  credentialRequestIdentity,
  type CredentialAction,
} from "@/lib/credential-authority";

export function useCredentialRead<T>(
  workspace: string,
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>
) {
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    reader: typeof read;
    data?: T;
    error?: string;
    denied?: boolean;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let identity: string;
    try {
      identity = credentialRequestIdentity(workspace);
    } catch {
      return;
    }
    const current = () => {
      if (controller.signal.aborted) return false;
      try {
        return identity === credentialRequestIdentity(workspace);
      } catch {
        return false;
      }
    };
    read(controller.signal).then(
      data => {
        if (current()) setResult({ key, attempt, reader: read, data });
      },
      failure => {
        if (!current()) return;
        const status = (failure as { response?: { status?: number } }).response
          ?.status;
        setResult({
          key,
          attempt,
          reader: read,
          error:
            "Unable to verify credential metadata. Refresh workspace access and retry.",
          denied: status === 403 || status === 404,
        });
      }
    );
    return () => controller.abort();
  }, [workspace, key, read, attempt]);
  const visible =
    key &&
    result?.key === key &&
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

export function useCredentialMutation(
  workspace: string,
  onComplete: () => void,
  onRejected: (denied: boolean) => void
) {
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const saved = useRef<((signal: AbortSignal) => Promise<void>) | null>(null);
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
  async function execute(operation: (signal: AbortSignal) => Promise<void>) {
    if (!mounted.current || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setUncertain(false);
    try {
      await operation(abort.signal);
      if (mounted.current && !abort.signal.aborted) {
        saved.current = null;
        onComplete();
      }
    } catch (failure) {
      if (!mounted.current || abort.signal.aborted) return;
      const response = (
        failure as { response?: { status?: number; data?: { code?: string } } }
      ).response;
      const status = response?.status;
      if (
        status &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429 &&
        response?.data?.code !== "credential_policy_busy"
      ) {
        saved.current = null;
        setError(
          status === 409 || status === 412
            ? "Credential changed, is in use, or reached a limit. Refresh before another action."
            : "Credential action was rejected. Refresh current workspace access before continuing."
        );
        onRejected(status === 403 || status === 404);
      } else {
        setUncertain(true);
        setError(
          "The result is uncertain. Retry the exact saved action before editing or starting another action."
        );
      }
    } finally {
      if (mounted.current && !abort.signal.aborted) setBusy(false);
      if (controller.current === abort) controller.current = null;
    }
  }
  async function run(
    revision: number,
    request: (action: CredentialAction) => Promise<unknown>
  ) {
    if (saved.current || controller.current) return;
    const identity = credentialRequestIdentity(workspace);
    const action = { revision, key: crypto.randomUUID() };
    const operation = async (signal: AbortSignal) => {
      if (identity !== credentialRequestIdentity(workspace))
        throw new Error("Credential context changed.");
      await request({ ...action, signal });
      if (identity !== credentialRequestIdentity(workspace))
        throw new Error("Credential context changed.");
    };
    saved.current = operation;
    await execute(operation);
  }
  return {
    busy,
    uncertain,
    error,
    run,
    retry: () => {
      if (saved.current) void execute(saved.current);
    },
  };
}
