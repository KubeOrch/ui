import { create } from "zustand";
import type { Workspace } from "@/lib/types/platform";
import {
  workflowSessionIdentity,
  useWorkflowIdentityStore,
} from "@/lib/workflow-identity";
import { useAuthStore } from "@/stores/AuthStore";
import { workflowWorkspaceId } from "@/lib/workflow-scope";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";

export function workflowGrantSignature(workspace: Workspace): string {
  return JSON.stringify([
    workspace.id,
    workspace.role,
    workspace.accessScope || null,
  ]);
}
export function workflowAuthorityIdentity(
  workspaceId = workflowWorkspaceId()
): string {
  const auth = useAuthStore.getState();
  const user =
    auth.isAuthenticated && auth.token ? auth.user?.id || null : null;
  return `${user}:${useWorkflowIdentityStore.getState().revision}:${workspaceId}`;
}
export const useWorkflowAuthority = create<{
  identity: string;
  workspace?: Workspace;
  generation: number;
  denied?: boolean;
}>(() => ({ identity: "", generation: 0 }));

export function workflowRequestIdentity(): string {
  const state = useWorkflowAuthority.getState();
  return JSON.stringify([
    workflowSessionIdentity(),
    workflowWorkspaceId(),
    typeof window === "undefined"
      ? ""
      : window.location.pathname + window.location.search,
    useWorkspaceStore.getState().activeWorkspaceId,
    state.identity,
    state.generation,
    state.workspace && workflowGrantSignature(state.workspace),
  ]);
}
export function workflowScopeAllows(
  workspace: Workspace,
  item: { workspace_id?: string; environmentId: string; namespace: string }
) {
  return (
    item.workspace_id === workspace.id &&
    (workspace.accessScope == null ||
      workspace.accessScope.environments.some(
        grant =>
          grant.environmentId === item.environmentId &&
          grant.namespaces.includes(item.namespace)
      ))
  );
}
