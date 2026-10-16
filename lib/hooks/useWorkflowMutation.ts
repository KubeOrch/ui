import { useEffect, useRef, useState } from "react";
import { workflowRequestIdentity } from "@/lib/workflow-authority";
import type { WorkflowMutation } from "@/lib/services/workflow";

// One local action owns its exact revision, UUID and captured body until the
// server gives a definitive result. No global cache stores definition data.
export function useWorkflowMutation() {
  const mounted = useRef(false);
  const pending = useRef<((signal: AbortSignal) => Promise<unknown>) | null>(
    null
  );
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      pending.current = null;
    };
  }, []);
  async function execute(operation: (signal: AbortSignal) => Promise<unknown>) {
    if (!mounted.current || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setUncertain(false);
    try {
      const value = await operation(abort.signal);
      if (mounted.current && !abort.signal.aborted) pending.current = null;
      return value;
    } catch (failure) {
      if (!mounted.current || abort.signal.aborted) throw failure;
      const response = (
        failure as { response?: { status?: number; data?: { code?: string } } }
      ).response;
      const status = response?.status;
      const definitive =
        status &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429 &&
        response?.data?.code !== "workflow_policy_busy";
      if (definitive) {
        pending.current = null;
        setError(
          status === 409 || status === 412
            ? "The definition changed or reached a limit. Reload before another action."
            : "The action was rejected. Review current access, authority and definition fields."
        );
      } else {
        setUncertain(true);
        setError(
          "The result is uncertain. Retry the exact saved action before editing or starting another action."
        );
      }
      throw failure;
    } finally {
      if (mounted.current && !abort.signal.aborted) setBusy(false);
      if (controller.current === abort) controller.current = null;
    }
  }
  async function run<T>(
    revision: number,
    request: (action: WorkflowMutation) => Promise<T>,
    complete: (value: T) => void
  ): Promise<T | undefined> {
    if (pending.current || controller.current)
      throw new Error("Resolve the pending workflow action first.");
    const identity = workflowRequestIdentity();
    const action = { revision, key: crypto.randomUUID() };
    const operation = async (signal: AbortSignal) => {
      if (identity !== workflowRequestIdentity())
        throw new Error("Workflow context changed; reload access.");
      const value = await request({ ...action, signal });
      if (mounted.current && identity === workflowRequestIdentity())
        complete(value);
      return value;
    };
    pending.current = operation;
    return (await execute(operation)) as T | undefined;
  }
  return {
    busy,
    uncertain,
    error,
    run,
    retry: () => {
      if (pending.current) void execute(pending.current).catch(() => {});
    },
  };
}
