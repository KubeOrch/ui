import { create } from "zustand";
import { useAuthStore } from "@/stores/AuthStore";

// A same-user JWT refresh preserves the editor. Logout, authentication loss or
// account changes advance a non-persisted epoch, including logout/login cycles
// returning to the same user before an old request finishes.
export const useWorkflowIdentityStore = create(() => ({ revision: 0 }));
useAuthStore.subscribe((state, previous) => {
  if (
    state.user?.id !== previous.user?.id ||
    state.isAuthenticated !== previous.isAuthenticated ||
    Boolean(state.token) !== Boolean(previous.token)
  ) {
    useWorkflowIdentityStore.setState(state => ({
      revision: state.revision + 1,
    }));
  }
});

export function workflowSessionIdentity(): string {
  return `${useAuthStore.getState().user?.id || ""}:${useWorkflowIdentityStore.getState().revision}`;
}
