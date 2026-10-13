import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ConnectionsPage from "./page";
import { useAuthStore } from "@/stores/AuthStore";
import { integrationConnectionsApi } from "@/lib/integration-connections";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/integrations/connections",
  useSearchParams: () => new URLSearchParams("workspaceId=workspace"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// Keep the actual AppLayout and WorkspaceProvider: mocking workspace context
// would hide a missing provider at the route boundary.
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
vi.mock("@/lib/integration-connections", () => ({
  integrationConnectionsApi: { list: vi.fn(async () => []) },
}));
beforeEach(() => {
  vi.clearAllMocks();
  const auth = useAuthStore.getState();
  auth.setAuthDetails("session", {
    id: "user",
    name: "User",
    email: "user@example.test",
  });
});
afterEach(cleanup);
it("provides real authenticated workspace context through the dashboard layout", async () => {
  render(<ConnectionsPage />);
  expect(
    screen.getByRole("navigation", { name: "Dashboard navigation" })
  ).toBeInTheDocument();
  await screen.findByRole("button", { name: "Create connection" });
  await waitFor(() =>
    expect(integrationConnectionsApi.list).toHaveBeenCalledWith("workspace")
  );
  expect(
    screen.queryByText("Sign in to view workspaces.")
  ).not.toBeInTheDocument();
});
