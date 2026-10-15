import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DirectConnectionsPanel } from "./DirectConnectionsPanel";
import * as service from "@/lib/services/direct-clusters";
import type { Workspace } from "@/lib/types/platform";

const state = vi.hoisted(() => ({
  actor: "u",
  epoch: 0,
  available: true,
  query: "workspaceId=a",
  workspace: {
    id: "a",
    name: "A",
    role: "owner",
    accessScope: null,
  } as Workspace,
  retry: vi.fn(),
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (value: unknown) => unknown) =>
    selector({
      isAuthenticated: !!state.actor,
      token: state.actor ? "session" : null,
      user: { id: state.actor },
    }),
}));
vi.mock("@/lib/workflow-identity", () => ({
  useWorkflowIdentityStore: (selector: (value: unknown) => unknown) =>
    selector({ revision: state.epoch }),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: state.actor,
    workspace: state.workspace,
    loading: false,
    retry: state.retry,
  }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock("@/lib/runtime-capabilities", () => ({
  useDirectClusterAvailability: () => ({
    available: state.available,
    message: "Direct connections are unavailable in hosted mode.",
  }),
}));
vi.mock("@/lib/services/direct-clusters", () => ({
  listDirectClusters: vi.fn(),
  listDirectEnvironments: vi.fn(),
  readDirectInventory: vi.fn(),
  listLegacyDirect: vi.fn(),
  createDirectCluster: vi.fn(),
  rotateDirectCluster: vi.fn(),
  renameDirectCluster: vi.fn(),
  revokeDirectCluster: vi.fn(),
  archiveLegacyDirect: vi.fn(),
}));
const source = (workspace = "a"): service.DirectCluster => ({
  id: `source-${workspace}`,
  workspaceId: workspace,
  environmentId: "env",
  namespace: "apps",
  name: `Connection ${workspace}`,
  origin: "https://127.0.0.1:6443",
  revision: 1,
  status: "active",
  credentialsConfigured: true,
  createdAt: "2026-10-14T00:00:00Z",
  updatedAt: "2026-10-14T00:00:00Z",
});
const legacy = {
  id: "legacy-id",
  createdAt: source().createdAt,
  updatedAt: source().updatedAt,
  revision: 0,
};
beforeEach(() => {
  vi.clearAllMocks();
  state.actor = "u";
  state.epoch = 0;
  state.available = true;
  state.query = "workspaceId=a";
  state.workspace = {
    id: "a",
    name: "A",
    role: "owner",
    accessScope: null,
  } as Workspace;
  vi.mocked(service.listDirectClusters).mockImplementation(async workspace => ({
    items: [source(workspace)],
    pageInfo: { hasMore: false, nextCursor: null },
  }));
  vi.mocked(service.listDirectEnvironments).mockResolvedValue([
    { id: "env", workspaceId: "a", name: "Production" } as never,
  ]);
  vi.mocked(service.readDirectInventory).mockImplementation(
    async workspace => ({
      cluster: source(workspace),
      observedAt: source().createdAt,
      items: [
        {
          id: "pod-id",
          groupVersion: "v1",
          resource: "pods",
          namespace: "apps",
          name: "checkout",
          uid: "pod-uid",
          observedAt: source().createdAt,
          fields: { phase: "Failed" },
        },
      ],
    })
  );
  vi.mocked(service.listLegacyDirect).mockResolvedValue({
    items: [legacy],
    pageInfo: { hasMore: false, nextCursor: null },
  });
  vi.mocked(service.createDirectCluster).mockResolvedValue(source());
  vi.mocked(service.revokeDirectCluster).mockResolvedValue({
    ...source(),
    revision: 2,
    status: "revoked",
  });
});

describe("scoped direct connections", () => {
  it("keeps hosted and unknown availability quiet without management API requests", () => {
    state.available = false;
    render(<DirectConnectionsPanel />);
    expect(screen.getByText(/unavailable in hosted mode/)).toBeInTheDocument();
    expect(service.listDirectClusters).not.toHaveBeenCalled();
    expect(service.listLegacyDirect).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Add direct connection" })
    ).not.toBeInTheDocument();
  });
  it("reads metadata automatically and contacts Kubernetes only after explicit action", async () => {
    render(<DirectConnectionsPanel />);
    await screen.findByText("Connection a");
    expect(service.readDirectInventory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Read resources" }));
    await screen.findByText("checkout");
    expect(service.readDirectInventory).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Refresh resources" }));
    await waitFor(() =>
      expect(service.readDirectInventory).toHaveBeenCalledTimes(2)
    );
  });
  it("limits viewers and restricted owners to granted namespace reads", async () => {
    state.workspace.role = "viewer";
    const page = render(<DirectConnectionsPanel />);
    await screen.findByText("Connection a");
    expect(
      screen.queryByRole("button", { name: "Rotate credentials" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add direct connection" })
    ).not.toBeInTheDocument();
    state.workspace = {
      ...state.workspace,
      role: "owner",
      accessScope: {
        environments: [{ environmentId: "env", namespaces: ["other"] }],
      },
    };
    page.rerender(<DirectConnectionsPanel />);
    await screen.findByText(/No direct connections are available/);
    expect(screen.queryByText("Connection a")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "My legacy resources" })
    ).not.toBeInTheDocument();
    expect(service.listLegacyDirect).not.toHaveBeenCalled();
  });
  it("clears write-only drafts on workspace transition and rejects a transient mismatched URL", async () => {
    const page = render(<DirectConnectionsPanel />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Add direct connection" })
    );
    await screen.findByRole("option", { name: "Production" });
    fireEvent.change(screen.getByLabelText("Bearer token"), {
      target: { value: "private-token" },
    });
    fireEvent.change(screen.getByLabelText("CA certificate (PEM)"), {
      target: { value: "private-CA" },
    });
    state.workspace = { ...state.workspace, id: "b" };
    page.rerender(<DirectConnectionsPanel />);
    expect(screen.getByText("Switching workspace...")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("private-token")).not.toBeInTheDocument();
    expect(service.listDirectClusters).toHaveBeenCalledTimes(1);
    state.query = "workspaceId=b";
    page.rerender(<DirectConnectionsPanel />);
    await screen.findByText("Connection b");
  });
  it("clears delayed old data on account/session epoch change", async () => {
    let finish!: (
      value: Awaited<ReturnType<typeof service.listDirectClusters>>
    ) => void;
    vi.mocked(service.listDirectClusters).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const page = render(<DirectConnectionsPanel />);
    await waitFor(() =>
      expect(service.listDirectClusters).toHaveBeenCalledTimes(1)
    );
    state.epoch++;
    page.rerender(<DirectConnectionsPanel />);
    await screen.findByText("Connection a");
    await act(async () =>
      finish({
        items: [{ ...source(), name: "old-private-name" }],
        pageInfo: { hasMore: false, nextCursor: null },
      })
    );
    expect(screen.queryByText("old-private-name")).not.toBeInTheDocument();
    state.actor = "";
    page.rerender(<DirectConnectionsPanel />);
    expect(screen.queryByText("Connection a")).not.toBeInTheDocument();
  });
  it("retries an uncertain create with its original credentials and key, without retaining secret fields", async () => {
    vi.mocked(service.createDirectCluster).mockRejectedValueOnce(
      new Error("response lost")
    );
    render(<DirectConnectionsPanel />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Add direct connection" })
    );
    await screen.findByRole("option", { name: "Production" });
    fireEvent.change(screen.getByLabelText("Connection name"), {
      target: { value: "Reviewed" },
    });
    fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "env" },
    });
    fireEvent.change(screen.getByLabelText("Namespace"), {
      target: { value: "apps" },
    });
    fireEvent.change(
      screen.getByLabelText("Approved Kubernetes API endpoint"),
      { target: { value: source().origin } }
    );
    fireEvent.change(screen.getByLabelText("Bearer token"), {
      target: { value: "secret-token" },
    });
    fireEvent.change(screen.getByLabelText("CA certificate (PEM)"), {
      target: { value: "secret-CA" },
    });
    fireEvent.submit(
      screen.getByRole("form", { name: "Direct connection definition" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry exact operation" })
    );
    await waitFor(() =>
      expect(service.createDirectCluster).toHaveBeenCalledTimes(2)
    );
    const [first, second] = vi.mocked(service.createDirectCluster).mock.calls;
    expect(second.slice(0, 3)).toEqual(first.slice(0, 3));
    expect(screen.queryByDisplayValue("secret-token")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("secret-CA")).not.toBeInTheDocument();
  });
  it("requires explicit confirmation for revoke and original-owner legacy archive", async () => {
    render(<DirectConnectionsPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    expect(service.revokeDirectCluster).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(service.revokeDirectCluster).toHaveBeenCalledTimes(1)
    );
    fireEvent.click(
      screen.getByRole("button", { name: "My legacy resources" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Archive legacy record" })
    );
    expect(service.archiveLegacyDirect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(service.archiveLegacyDirect).toHaveBeenCalledWith(
        "a",
        "resources",
        legacy,
        expect.any(String),
        expect.any(AbortSignal)
      )
    );
  });
  it("lets an unrestricted viewer archive their legacy metadata without connection management or replacement", async () => {
    state.workspace.role = "viewer";
    render(<DirectConnectionsPanel />);
    fireEvent.click(
      await screen.findByRole("button", { name: "My legacy connections" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Archive legacy record" })
    );
    expect(
      screen.queryByRole("button", { name: "Replace with fresh connection" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add direct connection" })
    ).not.toBeInTheDocument();
    expect(service.archiveLegacyDirect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(service.archiveLegacyDirect).toHaveBeenCalledWith(
        "a",
        "clusters",
        legacy,
        expect.any(String),
        expect.any(AbortSignal)
      )
    );
  });
  it.each([403, 404])(
    "suppresses pending controls and inventory after current access is denied with %s",
    async status => {
      vi.mocked(service.readDirectInventory).mockRejectedValueOnce({
        response: { status },
      });
      render(<DirectConnectionsPanel />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Read resources" })
      );
      await screen.findByText(
        "Connection access changed. Refresh current workspace membership."
      );
      expect(
        screen.queryByRole("button", { name: "Add direct connection" })
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Connection a")).not.toBeInTheDocument();
    }
  );
  it.each(["Archive legacy record", "Replace with fresh connection"])(
    "keeps the reviewed legacy page and record fixed while %s is open",
    async action => {
      const second = { ...legacy, id: "legacy-second" };
      vi.mocked(service.listLegacyDirect).mockImplementation(
        async (_workspace, _family, cursor) => ({
          items: [cursor ? second : { ...legacy, id: "legacy-first" }],
          pageInfo: {
            hasMore: true,
            nextCursor: cursor ? "third-page" : "second-page",
          },
        })
      );
      render(<DirectConnectionsPanel />);
      fireEvent.click(
        await screen.findByRole("button", { name: "My legacy connections" })
      );
      fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
      await screen.findByText("Legacy connection: legacy-second");
      fireEvent.click(screen.getByRole("button", { name: action }));
      const first = screen.getByRole("button", { name: "First page" });
      const next = screen.getByRole("button", { name: "Next page" });
      expect(first).toBeDisabled();
      expect(next).toBeDisabled();
      const requests = vi.mocked(service.listLegacyDirect).mock.calls.length;
      fireEvent.click(first);
      fireEvent.click(next);
      expect(service.listLegacyDirect).toHaveBeenCalledTimes(requests);
      expect(
        screen.getByText("Legacy connection: legacy-second")
      ).toBeInTheDocument();
      if (action === "Archive legacy record") {
        expect(
          screen.getByText(
            "Archive legacy connection record legacy-second permanently. No Kubernetes resource is changed."
          )
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() =>
          expect(service.archiveLegacyDirect).toHaveBeenCalledWith(
            "a",
            "clusters",
            second,
            expect.any(String),
            expect.any(AbortSignal)
          )
        );
      } else
        expect(
          screen.getByText(/Legacy record legacy-second will be assigned/)
        ).toBeInTheDocument();
    }
  );
});
