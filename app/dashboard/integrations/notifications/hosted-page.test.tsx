import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DashboardLayout from "@/app/dashboard/layout";
import NotificationsPage from "./page";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";

const route = vi.hoisted(() => ({ query: "workspaceId=workspace" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/integrations/notifications",
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// Retain the actual dashboard guard, runtime provider, AppLayout, workspace
// provider, channel manager and HTTP service; mock only navigation chrome/data.
vi.mock("@/components/layout/NavigationSidebar", () => ({
  NavigationSidebar: () => <nav aria-label="Dashboard navigation" />,
}));
vi.mock("@/components/layout/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/layout/GlobalCommandPalette", () => ({
  GlobalCommandPalette: () => null,
}));
vi.mock("@/lib/services/platform", () => ({
  listWorkspaces: vi.fn(async () => ({
    items: [{ id: "workspace", name: "Workspace", role: "owner" }],
    pageInfo: { hasMore: false, nextCursor: null },
  })),
  getWorkspace: vi.fn(async () => ({
    id: "workspace",
    name: "Workspace",
    role: "owner",
  })),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  route.query = "workspaceId=workspace";
  const auth = useAuthStore.getState();
  auth.setAuthDetails("session", {
    id: "user",
    name: "User",
    email: "user@example.test",
  });
  useWorkspaceStore.setState({ userId: "user", activeWorkspaceId: null });
  vi.mocked(api.get).mockImplementation(async url => {
    if (url === "/runtime-capabilities")
      return {
        data: {
          deploymentMode: "hosted",
          unavailableLegacySurfaces: [
            "notifications",
            "user-notifications",
            "clusters",
            "workflows",
          ],
        },
      };
    if (
      url === "/workspaces/workspace/notification-channels" ||
      url === "/workspaces/workspace/notification-channels/legacy"
    )
      return { data: { channels: [] } };
    throw new Error("Unexpected HTTP endpoint");
  });
});
afterEach(cleanup);
it("mounts the scoped channel manager through the actual hosted page guard and never fetches a personal legacy route", async () => {
  render(
    <DashboardLayout>
      <NotificationsPage />
    </DashboardLayout>
  );
  await screen.findByRole("button", { name: "Add Channel" });
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      "/workspaces/workspace/notification-channels"
    )
  );
  expect(
    screen.queryByRole("button", { name: "Manage personal Community channels" })
  ).not.toBeInTheDocument();
  expect(vi.mocked(api.get).mock.calls.map(call => call[0])).not.toContain(
    "/notifications/channels"
  );
  expect(api.get).toHaveBeenCalledWith(
    "/workspaces/workspace/notification-channels/legacy"
  );
});
it("keeps the personal URL closed in hosted mode without an explicit workspace query", async () => {
  route.query = "";
  render(
    <DashboardLayout>
      <NotificationsPage />
    </DashboardLayout>
  );
  await screen.findByText("Feature availability");
  expect(
    screen.queryByRole("button", { name: "Add Channel" })
  ).not.toBeInTheDocument();
  expect(vi.mocked(api.get).mock.calls.map(call => call[0])).toEqual([
    "/runtime-capabilities",
  ]);
});
