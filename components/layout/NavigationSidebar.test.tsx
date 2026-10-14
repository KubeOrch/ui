import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NavigationSidebar } from "./NavigationSidebar";
import { useSidebarStore } from "@/stores/SidebarStore";
const selection = vi.hoisted(() => ({
  workspace: "workspace" as string | undefined,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    workspace: selection.workspace ? { id: selection.workspace } : undefined,
  }),
}));
vi.mock("@/components/workspace/WorkspaceSelector", () => ({
  WorkspaceSelector: () => null,
}));
beforeEach(() => {
  selection.workspace = "workspace";
  useSidebarStore.setState({ openMenus: { Integrations: true } });
});
afterEach(cleanup);
it("keeps the selected workspace on notification and OpenCost submenu links", () => {
  render(<NavigationSidebar />);
  expect(screen.getByRole("link", { name: "Personal inbox" })).toHaveAttribute(
    "href",
    "/dashboard/notifications?workspaceId=workspace"
  );
  expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
    "href",
    "/dashboard/integrations/notifications?workspaceId=workspace"
  );
  expect(
    screen.getByRole("link", { name: "OpenCost connections" })
  ).toHaveAttribute(
    "href",
    "/dashboard/integrations/connections?workspaceId=workspace"
  );
});
it("retains Community links when no workspace has been selected", () => {
  selection.workspace = undefined;
  render(<NavigationSidebar />);
  expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
    "href",
    "/dashboard/integrations/notifications"
  );
});
