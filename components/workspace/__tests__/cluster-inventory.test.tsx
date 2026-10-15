import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClusterInventoryView } from "../ClusterInventoryView";
import * as inventory from "@/lib/services/cluster-inventory";

const state = vi.hoisted(() => ({
  context: null as any,
  query: "workspaceId=a&clusterId=source-a",
  push: vi.fn(),
  account: "user" as string | null,
  epoch: 0,
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (value: unknown) => unknown) =>
    selector({
      user: { id: state.account },
      isAuthenticated: !!state.account,
      token: state.account ? "session" : null,
    }),
}));
vi.mock("@/lib/workflow-identity", () => ({
  useWorkflowIdentityStore: (selector: (value: unknown) => unknown) =>
    selector({ revision: state.epoch }),
}));
vi.mock("../WorkspaceProvider", () => ({ useWorkspace: () => state.context }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  useRouter: () => ({ push: state.push }),
}));
vi.mock("@/lib/services/cluster-inventory", () => ({
  listObservedClusters: vi.fn(),
  getObservedInventory: vi.fn(),
  getObservedResource: vi.fn(),
  disconnectObservedCluster: vi.fn(),
}));
const source = (workspaceId = "a") => ({
  id: `source-${workspaceId}`,
  workspaceId,
  environmentId: "environment-a",
  namespace: "apps",
  name: `Private source ${workspaceId}`,
  transport: "agent" as const,
  status: "connected" as const,
  stale: false,
  objectCount: 1,
  receivedAt: "2026-10-13T00:00:00Z",
});
const resource = {
  id: "r".repeat(64),
  groupVersion: "v1",
  resource: "pods",
  namespace: "apps",
  name: "checkout",
  fields: { phase: "Running" },
  observedAt: "2026-10-13T00:00:00Z",
};
function context(id = "a", role = "owner") {
  return {
    userId: "user",
    workspace: { id, name: `Workspace ${id}`, role },
    loading: false,
    error: undefined,
    workspaces: [],
    hasMore: false,
    loadMore: vi.fn(),
    retry: vi.fn(),
    select: vi.fn(),
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.context = context();
  state.account = "user";
  state.epoch = 0;
  state.query = "workspaceId=a&clusterId=source-a";
  vi.mocked(inventory.listObservedClusters).mockImplementation(
    async workspace => ({
      items: [source(workspace)],
      pageInfo: { hasMore: false, nextCursor: null },
    })
  );
  vi.mocked(inventory.getObservedInventory).mockImplementation(
    async workspace => ({ cluster: source(workspace), items: [resource] })
  );
  vi.mocked(inventory.getObservedResource).mockResolvedValue(resource);
  vi.mocked(inventory.disconnectObservedCluster).mockResolvedValue(undefined);
});

describe("workspace Observe inventory", () => {
  it("loads actual scoped summaries, application selection and explicit latest-snapshot refresh", async () => {
    state.query += "&applicationId=application-a&environmentId=environment-a";
    render(<ClusterInventoryView />);
    await screen.findByText("checkout");
    expect(inventory.getObservedInventory).toHaveBeenCalledWith(
      "a",
      "source-a",
      "application-a"
    );
    expect(inventory.listObservedClusters).toHaveBeenCalledWith("a", {
      environmentId: "environment-a",
    });
    expect(
      screen.getByText(/Refresh reads the latest received snapshot/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh inventory" }));
    await waitFor(() =>
      expect(inventory.getObservedInventory).toHaveBeenCalledTimes(2)
    );
    fireEvent.click(await screen.findByRole("button", { name: "checkout" }));
    expect(state.push).toHaveBeenCalledWith(
      expect.stringContaining(`resourceId=${resource.id}`)
    );
  });

  it("fences a delayed old workspace response and clears observations on logout", async () => {
    let finish!: (value: inventory.ObservedInventory) => void;
    vi.mocked(inventory.getObservedInventory).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const page = render(<ClusterInventoryView />);
    await waitFor(() =>
      expect(inventory.getObservedInventory).toHaveBeenCalledWith(
        "a",
        "source-a",
        undefined
      )
    );
    state.context = context("b");
    state.query = "workspaceId=b&clusterId=source-b";
    page.rerender(<ClusterInventoryView />);
    await screen.findByText("Private source b: observed resources");
    await act(async () => {
      finish({
        cluster: source("a"),
        items: [{ ...resource, name: "old-secret-name" }],
      });
    });
    expect(screen.queryByText("old-secret-name")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Private source a: observed resources")
    ).not.toBeInTheDocument();
    state.context = { ...context("b"), userId: null, workspace: undefined };
    page.rerender(<ClusterInventoryView />);
    expect(screen.queryByText("checkout")).not.toBeInTheDocument();
  });

  it("shows stale state honestly and gives viewers read-only summary detail", async () => {
    state.context = context("a", "viewer");
    state.query += `&resourceId=${resource.id}`;
    vi.mocked(inventory.getObservedInventory).mockResolvedValue({
      cluster: { ...source(), status: "disconnected", stale: true },
      items: [resource],
    });
    render(<ClusterInventoryView />);
    await screen.findByText("Read-only resource summary");
    expect(screen.getByText(/Stale data/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Disconnect source" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Install Observe Agent" })
    ).not.toBeInTheDocument();
    expect(inventory.getObservedResource).toHaveBeenCalledWith(
      "a",
      "source-a",
      resource.id
    );
  });

  it("requires confirmation before durable disconnect and refreshes the revoked source", async () => {
    render(<ClusterInventoryView />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Disconnect source" })
    );
    expect(inventory.disconnectObservedCluster).not.toHaveBeenCalled();
    vi.mocked(inventory.getObservedInventory).mockResolvedValue({
      cluster: { ...source(), status: "revoked", stale: true, objectCount: 0 },
      items: [],
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Disconnect", exact: true })
    );
    await waitFor(() =>
      expect(inventory.disconnectObservedCluster).toHaveBeenCalledWith(
        "a",
        "source-a"
      )
    );
    await screen.findByText(/revoked · apps/);
    expect(screen.queryByText("checkout")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Disconnect source" })
    ).not.toBeInTheDocument();
  });

  it("does not send old URL source IDs to a workspace selected before navigation completes", async () => {
    state.context = context("b");
    render(<ClusterInventoryView />);
    expect(screen.getByText("Switching workspace...")).toBeInTheDocument();
    expect(inventory.listObservedClusters).not.toHaveBeenCalled();
    expect(inventory.getObservedInventory).not.toHaveBeenCalled();
  });

  it("clears inventory on same-account session epoch change and hides restricted management", async () => {
    const page = render(<ClusterInventoryView />);
    await screen.findByText("checkout");
    state.epoch++;
    state.context.workspace.accessScope = {
      environments: [{ environmentId: "environment-a", namespaces: ["other"] }],
    };
    page.rerender(<ClusterInventoryView />);
    expect(screen.queryByText("checkout")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Disconnect source" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Install Observe Agent" })
    ).not.toBeInTheDocument();
  });
});
