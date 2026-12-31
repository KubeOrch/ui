import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceExtensionsPanel } from "./WorkspaceExtensionsPanel";
import {
  workspaceExtensionService,
  type WorkspaceExtension,
  type LegacyExtension,
} from "@/lib/services/workspace-extensions";
import type { WorkspaceContextValue } from "@/components/workspace/WorkspaceProvider";
import { useAuthStore } from "@/stores/AuthStore";

const state = vi.hoisted(() => ({
  context: null as WorkspaceContextValue | null,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => state.context,
}));
vi.mock("@/lib/services/workspace-extensions", () => ({
  workspaceExtensionService: {
    list: vi.fn(),
    listLegacy: vi.fn(),
    setEnabled: vi.fn(),
    migrate: vi.fn(),
  },
}));
const extension: WorkspaceExtension = {
  id: "kubevirt",
  name: "kubevirt",
  displayName: "KubeVirt",
  description: "Virtual machines",
  category: "virtualization",
  icon: "Monitor",
  version: "1",
  crdGroup: "kubevirt.io",
  crdKinds: ["VirtualMachine"],
  nodeTypes: [],
  createdAt: "now",
  updatedAt: "now",
  enabled: false,
  revision: 0,
};
const legacy: LegacyExtension = {
  id: "personal",
  pluginId: "kubevirt",
  userId: "owner",
  status: "enabled",
  revision: 0,
  updatedAt: "now",
};
const workspace = (id = "tenant") => ({
  id,
  name: id,
  role: "owner" as const,
  createdAt: "now",
  updatedAt: "now",
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  useAuthStore.getState().setAuthDetails("session", {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
  });
  state.context = {
    userId: "owner",
    workspace: workspace(),
    workspaces: [workspace()],
    loading: false,
    hasMore: false,
    loadMore: vi.fn(),
    retry: vi.fn(),
    select: vi.fn(),
  };
  vi.mocked(workspaceExtensionService.list).mockResolvedValue([extension]);
  vi.mocked(workspaceExtensionService.listLegacy).mockResolvedValue([legacy]);
  vi.mocked(workspaceExtensionService.setEnabled).mockResolvedValue({
    ...extension,
    enabled: true,
    revision: 1,
  });
  vi.mocked(workspaceExtensionService.migrate).mockResolvedValue({
    ...extension,
    enabled: true,
    revision: 1,
  });
});

describe("workspace Extension preferences", () => {
  it("uses authoritative mutation state and keeps a failed operation's key for replay", async () => {
    vi.mocked(workspaceExtensionService.setEnabled).mockRejectedValueOnce(
      new Error("network")
    );
    render(<WorkspaceExtensionsPanel />);
    const toggle = await screen.findByRole("switch", {
      name: "Enable KubeVirt",
    });
    fireEvent.click(toggle);
    await screen.findByRole("button", { name: "Retry same operation" });
    expect(toggle).not.toBeChecked();
    const first = vi.mocked(workspaceExtensionService.setEnabled).mock.calls[0];
    expect(first.slice(0, 3)).toEqual(["tenant", extension, true]);
    fireEvent.click(
      screen.getByRole("button", { name: "Retry same operation" })
    );
    await screen.findByText(
      "KubeVirt preference change recorded for this workspace."
    );
    expect(
      vi.mocked(workspaceExtensionService.setEnabled).mock.calls[1][3]
    ).toBe(first[3]);
  });
  it("clears stale preferences on conflicts, explains the refresh and permits a new action", async () => {
    vi.mocked(workspaceExtensionService.setEnabled).mockRejectedValue({
      response: { status: 409 },
    });
    render(<WorkspaceExtensionsPanel />);
    fireEvent.click(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    );
    await screen.findByText(/Extension preference changed or migration target/);
    await waitFor(() =>
      expect(workspaceExtensionService.list).toHaveBeenCalledTimes(2)
    );
    expect(
      screen.queryByRole("button", { name: "Retry same operation" })
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    ).toBeEnabled();
  });
  it("allows unrestricted viewers to read but does not offer mutation or legacy reads", async () => {
    state.context = {
      ...state.context!,
      workspace: { ...workspace(), role: "viewer" },
    };
    render(<WorkspaceExtensionsPanel />);
    expect(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", {
        name: "Migrate a personal Community preference",
      })
    ).not.toBeInTheDocument();
    expect(workspaceExtensionService.listLegacy).not.toHaveBeenCalled();
    expect(workspaceExtensionService.setEnabled).not.toHaveBeenCalled();
  });
  it("does no reads for restricted, missing or unauthenticated workspace context", () => {
    state.context = {
      ...state.context!,
      workspace: { ...workspace(), accessScope: { environments: [] } },
    };
    const view = render(<WorkspaceExtensionsPanel />);
    expect(
      screen.getByText(
        "Extension preferences require unrestricted workspace membership."
      )
    ).toBeInTheDocument();
    expect(workspaceExtensionService.list).not.toHaveBeenCalled();
    state.context = { ...state.context!, workspace: undefined };
    view.rerender(<WorkspaceExtensionsPanel />);
    expect(workspaceExtensionService.list).not.toHaveBeenCalled();
    act(() => useAuthStore.getState().removeAuthDetails());
    expect(screen.getByText("Sign in to view workspaces.")).toBeInTheDocument();
    expect(workspaceExtensionService.list).not.toHaveBeenCalled();
  });
  it("aborts and discards late reads across a workspace switch", async () => {
    const old = deferred<WorkspaceExtension[]>();
    vi.mocked(workspaceExtensionService.list)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce([]);
    const view = render(<WorkspaceExtensionsPanel />);
    const signal = vi.mocked(workspaceExtensionService.list).mock.calls[0][1]!;
    state.context = { ...state.context!, workspace: workspace("other") };
    view.rerender(<WorkspaceExtensionsPanel />);
    expect(signal.aborted).toBe(true);
    await screen.findByText("No extensions are available in the catalog.");
    await act(async () => old.resolve([extension]));
    expect(screen.queryByText("KubeVirt")).not.toBeInTheDocument();
  });
  it("aborts and discards delayed mutations across logout/login into the same account", async () => {
    const old = deferred<WorkspaceExtension>();
    vi.mocked(workspaceExtensionService.setEnabled).mockReturnValueOnce(
      old.promise
    );
    render(<WorkspaceExtensionsPanel />);
    fireEvent.click(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    );
    const signal = vi.mocked(workspaceExtensionService.setEnabled).mock
      .calls[0][4]!;
    act(() => {
      useAuthStore.getState().removeAuthDetails();
      useAuthStore.getState().setAuthDetails("new-login", {
        id: "owner",
        name: "Owner",
        email: "owner@example.test",
      });
    });
    expect(signal.aborted).toBe(true);
    await act(async () => old.resolve({ ...extension, enabled: true }));
    expect(
      screen.queryByText(
        "KubeVirt preference change recorded for this workspace."
      )
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    ).not.toBeChecked();
  });
  it("requires deliberate original-owner migration and submits its exact original revision", async () => {
    render(<WorkspaceExtensionsPanel />);
    await screen.findByText("KubeVirt");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Migrate a personal Community preference",
      })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Migrate preference" })
    );
    expect(workspaceExtensionService.migrate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(workspaceExtensionService.migrate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Migrate preference" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm migration" }));
    await waitFor(() =>
      expect(workspaceExtensionService.migrate).toHaveBeenCalledWith(
        "tenant",
        legacy,
        expect.any(String),
        expect.any(AbortSignal)
      )
    );
    await screen.findByText(
      "KubeVirt personal preference migrated to this workspace."
    );
  });
  it("shows failures without presenting an empty successful catalog, and hides rows on access rejection", async () => {
    vi.mocked(workspaceExtensionService.list).mockRejectedValueOnce(
      new Error("denied")
    );
    render(<WorkspaceExtensionsPanel />);
    await screen.findByRole("alert");
    expect(
      screen.queryByText("No extensions are available in the catalog.")
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    vi.mocked(workspaceExtensionService.setEnabled).mockRejectedValueOnce({
      response: { status: 403 },
    });
    fireEvent.click(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    );
    await screen.findByText(/Extension access or request was rejected/);
    expect(screen.queryByText("KubeVirt")).not.toBeInTheDocument();
  });
  it("explains exhausted operation history without suggesting a stale-revision retry", async () => {
    vi.mocked(workspaceExtensionService.setEnabled).mockRejectedValueOnce({
      response: { status: 409, data: { code: "extension_history_full" } },
    });
    render(<WorkspaceExtensionsPanel />);
    fireEvent.click(
      await screen.findByRole("switch", { name: "Enable KubeVirt" })
    );
    await screen.findByText(/New preference changes are unavailable because/);
    expect(
      screen.queryByRole("button", { name: "Retry same operation" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Current preferences have been refreshed/)
    ).not.toBeInTheDocument();
  });
  it("does not request the prior account's workspace while identity context is catching up", () => {
    state.context = { ...state.context!, userId: "previous-user" };
    render(<WorkspaceExtensionsPanel />);
    expect(workspaceExtensionService.list).not.toHaveBeenCalled();
    expect(screen.getByText("Sign in to view workspaces.")).toBeInTheDocument();
  });

  it("renders every support state with accessible text and separates authoring availability from compatibility", async () => {
    vi.mocked(workspaceExtensionService.list).mockResolvedValueOnce([
      {
        ...extension,
        id: "ext-compatible",
        displayName: "Compatible Ext",
        support: {
          status: "compatible",
          testedVersion: "1.2.0",
          reason: "Verified in end-to-end cluster conformance suite.",
          evidence: "https://docs.kubeorch.dev/extensions/compatible",
        },
        enabled: false,
      },
      {
        ...extension,
        id: "ext-experimental",
        displayName: "Experimental Ext",
        support: {
          status: "experimental",
          reason: "Preview schema; CRD defaults may change.",
          evidence: "KubeOrch/core#154",
        },
      },
      {
        ...extension,
        id: "ext-deprecated",
        displayName: "Deprecated Ext",
        support: {
          status: "deprecated",
          reason: "Replaced by v2 API group.",
        },
      },
      {
        ...extension,
        id: "ext-unsupported",
        displayName: "Unsupported Ext",
        support: {
          status: "unsupported",
          reason:
            "Authoring templates are available, but operational deployment is unsupported.",
        },
        enabled: true,
        revision: 1,
      },
      {
        ...extension,
        id: "ext-unknown",
        displayName: "Unknown Ext",
        support: {
          status: "unknown",
          evidence: "javascript:alert(1)",
        },
      },
      {
        ...extension,
        id: "ext-missing",
        displayName: "Missing Status Ext",
        support: undefined,
      },
      {
        ...extension,
        id: "ext-unexpected",
        displayName: "Unexpected Status Ext",
        support: {
          status: "certified-green",
          evidence: "data:text/html,<script>alert(1)</script>",
        },
      },
    ]);

    render(<WorkspaceExtensionsPanel />);

    expect(await screen.findByText("Support: Compatible")).toBeInTheDocument();
    expect(screen.getByText("Support: Experimental")).toBeInTheDocument();
    expect(screen.getByText("Support: Deprecated")).toBeInTheDocument();
    expect(screen.getByText("Support: Unsupported")).toBeInTheDocument();
    expect(screen.getAllByText("Support: Not verified")).toHaveLength(3);

    expect(screen.getByText("1.2.0")).toBeInTheDocument();
    expect(
      screen.getByText("Verified in end-to-end cluster conformance suite.")
    ).toBeInTheDocument();
    expect(screen.getByText("KubeOrch/core#154")).toBeInTheDocument();

    const unsupportedSwitch = screen.getByRole("switch", {
      name: "Enable Unsupported Ext",
    });
    expect(unsupportedSwitch).toBeChecked();
    expect(unsupportedSwitch).toHaveAccessibleDescription(
      /Authoring availability: Enabled in workflow editor/
    );
    const authoringStatus = screen.getByText(
      /Revision 1 · Authoring availability: Enabled in workflow editor/
    );
    expect(authoringStatus.textContent).not.toMatch(
      /\b(connected|installed|healthy)\b/i
    );

    const evidenceLinks = screen.getAllByRole("link", {
      name: "View support evidence",
    });
    expect(evidenceLinks).toHaveLength(1);
    expect(evidenceLinks[0]).toHaveAttribute(
      "href",
      "https://docs.kubeorch.dev/extensions/compatible"
    );
    expect(evidenceLinks[0]).toHaveAttribute("rel", "noopener noreferrer");
    expect(evidenceLinks[0]).toHaveAttribute("target", "_blank");
  });
});
