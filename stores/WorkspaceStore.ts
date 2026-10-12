import { create } from "zustand";
import { useAuthStore } from "./AuthStore";

interface WorkspaceSelection {
  userId: string | null;
  activeWorkspaceId: string | null;
  select: (workspaceId: string) => void;
}
export const useWorkspaceStore = create<WorkspaceSelection>(set => ({
  userId: useAuthStore.getState().user?.id || null,
  activeWorkspaceId: null,
  select: activeWorkspaceId =>
    set({
      userId: useAuthStore.getState().user?.id || null,
      activeWorkspaceId,
    }),
}));
// Non-persisted navigation preference, never an authorization source.
useAuthStore.subscribe((state, previous) => {
  const userId = state.user?.id || null;
  if (userId !== (previous.user?.id || null) || !state.isAuthenticated) {
    useWorkspaceStore.setState({ userId, activeWorkspaceId: null });
  }
});
