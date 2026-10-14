import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceProvider, useWorkspace } from "../WorkspaceProvider";
import { ApplicationsView } from "../ApplicationsView";
import { ApplicationDetailView } from "../ApplicationDetailView";
import { WorkspaceSelector } from "../WorkspaceSelector";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import * as platform from "@/lib/services/platform";
vi.mock("reactflow/dist/style.css", () => ({}));
const routing = vi.hoisted(() => ({
  query: "workspaceId=a",
  path: "/dashboard/applications",
  push: vi.fn(),
  id: "app1",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routing.push }),
  useSearchParams: () => new URLSearchParams(routing.query),
  usePathname: () => routing.path,
  useParams: () => ({ id: routing.id }),
}));
vi.mock("@/lib/services/platform", () => ({
  listWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  listEnvironments: vi.fn(),
  getEnvironment: vi.fn(),
  listApplications: vi.fn(),
  getApplication: vi.fn(),
}));
vi.mock("@/lib/services/application-delivery", () => ({
  listCostIntegrations: vi.fn(async () => []),
  getApplicationCosts: vi.fn(),
  exportApplicationManifests: vi.fn(),
  downloadApplicationManifests: vi.fn(),
}));
// Native controls preserve value-change semantics without portal/browser pointer APIs.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange, disabled }: any) => (
    <select
      aria-label="selection"
      value={value}
      onChange={event => onValueChange(event.target.value)}
      disabled={disabled}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ children, value }: any) => (
    <option value={value}>{children}</option>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
const pageInfo = { hasMore: false, nextCursor: null };
const workspace = (id: string) => ({
  id,
  name: `Workspace ${id}`,
  role: "member" as const,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
});
const application = (workspaceId: string, name = "Checkout") => ({
  id: "app1",
  workspaceId,
  environmentId: "env1",
  name,
  desiredState: { image: "checkout:v1", replicas: 2 },
  status: "draft" as const,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-02",
});
function Switcher() {
  const context = useWorkspace()!;
  return (
    <>
      <button onClick={() => context.select("b")}>Switch workspace</button>
      <span data-testid="selected">{context.workspace?.id || "none"}</span>
    </>
  );
}
function mountList() {
  return render(
    <WorkspaceProvider>
      <Switcher />
      <ApplicationsView />
    </WorkspaceProvider>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  routing.query = "workspaceId=a";
  routing.path = "/dashboard/applications";
  useAuthStore.setState({
    user: { id: "user-a", name: "A", email: "a@example.test" },
    isAuthenticated: true,
    token: "token",
  });
  useWorkspaceStore.setState({ userId: "user-a", activeWorkspaceId: null });
  vi.mocked(platform.listWorkspaces).mockResolvedValue({
    items: [workspace("a"), workspace("b")],
    pageInfo,
  });
  vi.mocked(platform.getWorkspace).mockImplementation(async id =>
    workspace(id)
  );
  vi.mocked(platform.listEnvironments).mockResolvedValue({
    items: [
      {
        id: "env1",
        workspaceId: "a",
        name: "Production",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ],
    pageInfo,
  });
  vi.mocked(platform.getEnvironment).mockImplementation(
    async (workspaceId, id) => ({
      id,
      workspaceId,
      name: "Production",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    })
  );
  vi.mocked(platform.listApplications).mockResolvedValue({
    items: [application("a")],
    pageInfo,
  });
  vi.mocked(platform.getApplication).mockResolvedValue(application("a"));
});
describe("workspace application journey", () => {
  it("clears the alert environment, namespace and cursor when switching workspaces", async () => {
    routing.path = "/dashboard/monitoring/alerts";
    routing.query =
      "workspaceId=a&environmentId=env1&namespace=old-tenant&cursor=old-page";
    render(
      <WorkspaceProvider>
        <Switcher />
      </WorkspaceProvider>
    );
    await waitFor(() =>
      expect(screen.getByTestId("selected")).toHaveTextContent("a")
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    expect(routing.push).toHaveBeenCalledWith(
      "/dashboard/monitoring/alerts?workspaceId=b"
    );
  });
  it("loads actual application metadata and desired state in read-only details", async () => {
    render(
      <WorkspaceProvider>
        <ApplicationDetailView />
      </WorkspaceProvider>
    );
    expect(await screen.findByText("Checkout")).toBeInTheDocument();
    expect(screen.getByText(/checkout:v1/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View observed application resources" })
    ).toHaveAttribute(
      "href",
      "/dashboard/inventory?workspaceId=a&environmentId=env1&applicationId=app1"
    );
    expect(platform.getApplication).toHaveBeenCalledWith("a", "app1");
  });
  it("shows no-workspace state instead of application data", async () => {
    routing.query = "";
    vi.mocked(platform.listWorkspaces).mockResolvedValue({
      items: [],
      pageInfo,
    });
    mountList();
    expect(
      await screen.findByText(/No workspaces available/)
    ).toBeInTheDocument();
    expect(platform.listApplications).not.toHaveBeenCalled();
  });
  it("validates a workspace not on the loaded page with the backend", async () => {
    routing.query = "workspaceId=later-page";
    mountList();
    await screen.findByText("Checkout");
    expect(platform.getWorkspace).toHaveBeenCalledWith("later-page");
    expect(platform.listApplications).toHaveBeenCalledWith("later-page", {
      limit: 25,
    });
  });
  it("keeps invalid workspace selection unavailable and retries", async () => {
    vi.mocked(platform.getWorkspace).mockRejectedValueOnce(
      new Error("Workspace not found")
    );
    mountList();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Workspace not found"
    );
    expect(platform.listApplications).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("Checkout");
  });
  it("clears previous tenant apps as soon as selection changes, ignoring delayed old responses", async () => {
    let resolveOld!: (value: any) => void;
    vi.mocked(platform.listApplications).mockImplementation(id =>
      id === "a"
        ? new Promise(resolve => {
            resolveOld = resolve;
          })
        : Promise.resolve({
            items: [application("b", "Tenant B app")],
            pageInfo,
          })
    );
    mountList();
    await waitFor(() =>
      expect(platform.listApplications).toHaveBeenCalledWith("a", { limit: 25 })
    );
    fireEvent.click(screen.getByText("Switch workspace"));
    expect(screen.queryByText("Checkout")).toBeNull();
    await screen.findByText("Tenant B app");
    await act(() =>
      resolveOld({ items: [application("a", "Tenant A app")], pageInfo })
    );
    expect(screen.queryByText("Tenant A app")).toBeNull();
    expect(screen.getByText("Tenant B app")).toBeInTheDocument();
    expect(routing.push).toHaveBeenCalledWith(
      "/dashboard/applications?workspaceId=b"
    );
  });
  it("shows empty applications honestly", async () => {
    vi.mocked(platform.listApplications).mockResolvedValue({
      items: [],
      pageInfo,
    });
    mountList();
    expect(
      await screen.findByText(/No applications in this selection/)
    ).toBeInTheDocument();
  });
  it("shows and retries application errors", async () => {
    vi.mocked(platform.listApplications).mockRejectedValueOnce(
      new Error("Offline")
    );
    mountList();
    expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("Checkout");
  });
  it("honors environment/cursor URL selection and resets pagination when filtering", async () => {
    routing.query = "workspaceId=a&environmentId=env1&cursor=page2";
    mountList();
    await screen.findByText("Checkout");
    expect(platform.listApplications).toHaveBeenCalledWith("a", {
      limit: 25,
      environmentId: "env1",
      cursor: "page2",
    });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "all" },
    });
    expect(routing.push).toHaveBeenCalledWith(
      "/dashboard/applications?workspaceId=a"
    );
  });
  it("uses server pagination cursors for next/first application pages", async () => {
    vi.mocked(platform.listApplications).mockResolvedValue({
      items: [application("a")],
      pageInfo: { hasMore: true, nextCursor: "opaque next/+=" },
    });
    mountList();
    fireEvent.click(await screen.findByText("Next page"));
    expect(routing.push).toHaveBeenCalledWith(
      "/dashboard/applications?workspaceId=a&cursor=opaque+next%2F%2B%3D"
    );
  });
  it("does not list apps with an invalid environment selection", async () => {
    routing.query += "&environmentId=invalid";
    vi.mocked(platform.getEnvironment).mockRejectedValue(
      new Error("Environment not found")
    );
    mountList();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Environment unavailable"
    );
    expect(platform.listApplications).not.toHaveBeenCalled();
  });
  it("provides server membership context and paginated workspace options", async () => {
    vi.mocked(platform.listWorkspaces)
      .mockResolvedValueOnce({
        items: [workspace("a")],
        pageInfo: { hasMore: true, nextCursor: "workspace-next" },
      })
      .mockResolvedValueOnce({ items: [workspace("b")], pageInfo });
    render(
      <WorkspaceProvider>
        <WorkspaceSelector />
      </WorkspaceProvider>
    );
    await screen.findByText("Membership: member");
    fireEvent.click(screen.getByText("Load more workspaces"));
    await screen.findByRole("option", { name: "Workspace b" });
    expect(platform.listWorkspaces).toHaveBeenCalledWith({
      limit: 25,
      cursor: "workspace-next",
    });
    expect(
      screen.getByRole("option", { name: "Workspace a" })
    ).toBeInTheDocument();
  });
});
