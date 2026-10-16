import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DashboardLayout from "@/app/dashboard/layout";
import NotificationsPage from "./page";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
const route = vi.hoisted(() => ({
  query: "workspaceId=workspace",
  mode: "hosted",
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/integrations/notifications",
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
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
  route.mode = "hosted";
  window.history.replaceState(
    {},
    "",
    `/dashboard/integrations/notifications?${route.query}`
  );
  useAuthStore.getState().setAuthDetails("session", {
    id: "user",
    name: "User",
    email: "user@example.test",
  });
  useWorkspaceStore.setState({ userId: "user", activeWorkspaceId: null });
  vi.mocked(api.get).mockImplementation(async url => {
    if (url === "/runtime-capabilities")
      return {
        data: {
          deploymentMode: route.mode,
          unavailableLegacySurfaces: [
            "notifications",
            "registries",
            "admin/registries",
            "user-notifications",
            "clusters",
            "workflows",
          ],
        },
      };
    if (
      url === "/workspaces/workspace/notification-destinations" ||
      url === "/workspaces/workspace/notification-destinations/legacy"
    )
      return {
        data: { channels: [], pageInfo: { hasMore: false, nextCursor: null } },
      };
    throw new Error("Unexpected HTTP endpoint");
  });
});
afterEach(cleanup);
it.each(["community", "hosted"])(
  "mounts current workspace destinations in %s without personal or old workspace requests",
  async mode => {
    route.mode = mode;
    render(
      <DashboardLayout>
        <NotificationsPage />
      </DashboardLayout>
    );
    await screen.findByRole("button", { name: "Add Channel" });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        "/workspaces/workspace/notification-destinations",
        expect.objectContaining({
          params: { limit: 50 },
          signal: expect.any(AbortSignal),
        })
      )
    );
    const paths = vi.mocked(api.get).mock.calls.map(call => call[0]);
    expect(paths).not.toContain("/notifications/channels");
    expect(paths).not.toContain("/workspaces/workspace/notification-channels");
    expect(paths).not.toContain(
      "/workspaces/workspace/notification-destinations/legacy"
    );
  }
);
it.each(["community", "hosted"])(
  "keeps missing-workspace URLs quiet in %s and offers explicit workspace manager links",
  async mode => {
    route.mode = mode;
    route.query = "";
    window.history.replaceState(
      {},
      "",
      "/dashboard/integrations/notifications"
    );
    render(
      <DashboardLayout>
        <NotificationsPage />
      </DashboardLayout>
    );
    await screen.findByText(/Personal credential management has been retired/);
    await screen.findByRole("link", { name: "Open Workspace" });
    expect(
      screen.queryByRole("button", { name: "Add Channel" })
    ).not.toBeInTheDocument();
    expect(
      vi
        .mocked(api.get)
        .mock.calls.map(call => call[0])
        .some(
          path =>
            String(path).includes("notification-destinations") ||
            String(path).includes("notifications/channels")
        )
    ).toBe(false);
  }
);
