import { beforeEach, describe, expect, it } from "vitest";
import { useWorkspaceStore } from "../WorkspaceStore";
import { useAuthStore } from "../AuthStore";
const user = { id: "a", name: "A", email: "a@example.test" };
beforeEach(() => {
  useAuthStore.setState({ user, token: "token", isAuthenticated: true });
  useWorkspaceStore.setState({ userId: "a", activeWorkspaceId: null });
});
describe("workspace selection lifecycle", () => {
  it("clears selection synchronously on logout", () => {
    useWorkspaceStore.getState().select("workspace-a");
    useAuthStore.getState().removeAuthDetails();
    expect(useWorkspaceStore.getState().activeWorkspaceId).toBeNull();
    expect(useWorkspaceStore.getState().userId).toBeNull();
  });
  it("clears selection on user switch but preserves it on same-user token refresh", () => {
    useWorkspaceStore.getState().select("workspace-a");
    useAuthStore.getState().setAuthDetails("new-token", user);
    expect(useWorkspaceStore.getState().activeWorkspaceId).toBe("workspace-a");
    useAuthStore.getState().setAuthDetails("other-token", { ...user, id: "b" });
    expect(useWorkspaceStore.getState().activeWorkspaceId).toBeNull();
    expect(useWorkspaceStore.getState().userId).toBe("b");
  });
});
