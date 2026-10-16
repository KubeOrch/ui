"use client";
import { Fragment, useEffect, useState, type ComponentType } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  useWorkflowIdentityStore,
  workflowSessionIdentity,
} from "@/lib/workflow-identity";
import {
  useWorkflowAuthority,
  workflowGrantSignature,
  workflowAuthorityIdentity,
} from "@/lib/workflow-authority";
import { getWorkspace } from "@/lib/services/platform";
import { useWorkflowStore } from "@/stores/WorkflowStore";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { Button } from "@/components/ui/button";

export function WorkflowScopeBoundary({ page: Page }: { page: ComponentType }) {
  useWorkflowIdentityStore(state => state.revision);
  const user = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const params = useSearchParams();
  const pathname = usePathname();
  const scope = params.get("workspaceId");
  const selected = useWorkspaceStore(state => state.activeWorkspaceId);
  const authority = useWorkflowAuthority();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const identity = workflowAuthorityIdentity(scope);
  useEffect(() => {
    let current = true;
    let refreshSequence = 0;
    const capturedSession = workflowSessionIdentity();
    useWorkflowAuthority.setState(state => ({
      identity,
      workspace: undefined,
      denied: false,
      generation: state.generation + 1,
    }));
    if (!user || !scope) return;
    async function refresh() {
      const sequence = ++refreshSequence;
      try {
        const workspace = await getWorkspace(scope!);
        if (
          !current ||
          sequence !== refreshSequence ||
          workflowSessionIdentity() !== capturedSession
        )
          return;
        useWorkflowAuthority.setState(previous => ({
          identity,
          workspace,
          generation:
            previous.workspace &&
            workflowGrantSignature(previous.workspace) ===
              workflowGrantSignature(workspace)
              ? previous.generation
              : previous.generation + 1,
        }));
        setError("");
      } catch {
        if (!current || sequence !== refreshSequence) return;
        useWorkflowAuthority.setState(previous => ({
          identity,
          workspace: undefined,
          generation: previous.generation + 1,
        }));
        setError(
          "Unable to verify current workflow membership. Refresh access to continue."
        );
      }
    }
    useWorkspaceStore.getState().select(scope);
    void refresh();
    const visibleRefresh = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(visibleRefresh, 30_000);
    window.addEventListener("focus", visibleRefresh);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", visibleRefresh);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [identity, user, scope, attempt]);
  const grantKey =
    authority.workspace && workflowGrantSignature(authority.workspace);
  const pageKey = `${identity}:${selected}:${authority.denied}:${pathname}:${params.get("environmentId") || ""}:${params.get("namespace") || ""}:${params.get("v1") || ""}:${params.get("v2") || ""}:${grantKey}:${authority.generation}`;
  useEffect(
    () => () => {
      const store = useWorkflowStore.getState();
      store.clearSecretValues();
      store.clearEnvValues();
      store.setNodeUpdateHandler(null);
      store.setSettingsOpenHandler(null);
      store.setEditable(false);
    },
    [pageKey]
  );
  if (!scope)
    return (
      <Fragment key={pageKey}>
        <Page />
      </Fragment>
    );
  if (
    !user ||
    authority.identity !== identity ||
    !authority.workspace ||
    selected !== scope ||
    authority.denied
  )
    return (
      <div className="p-6 space-y-3">
        <p role={error || authority.denied ? "alert" : "status"}>
          {error ||
            (authority.denied
              ? "Workflow access changed or the requested definition is unavailable. Refresh current membership to continue."
              : "Verifying workflow workspace access...")}
        </p>
        {(error || authority.denied) && (
          <Button onClick={() => setAttempt(value => value + 1)}>
            Refresh access
          </Button>
        )}
      </div>
    );
  return (
    <Fragment key={pageKey}>
      <Page />
    </Fragment>
  );
}
