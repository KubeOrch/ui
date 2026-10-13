import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceRegistriesPanel } from "./WorkspaceRegistriesPanel";
import { workspaceRegistryService } from "@/lib/services/workspace-registries";
import type { WorkspaceContextValue } from "@/components/workspace/WorkspaceProvider";

const state = vi.hoisted(() => ({
  context: null as WorkspaceContextValue | null,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => state.context,
}));
vi.mock("@/lib/services/workspace-registries", () => ({
  workspaceRegistryService: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    migrate: vi.fn(),
    test: vi.fn(),
    revoke: vi.fn(),
  },
}));
const workspace = (id = "workspace", role = "owner" as const) => ({
  id,
  name: "Workspace",
  role,
  createdAt: "now",
  updatedAt: "now",
});
const registry = {
  id: "registry",
  workspaceId: "workspace",
  name: "Registry fixture",
  registryType: "ghcr" as const,
  registryUrl: "https://ghcr.io",
  revision: 3,
  status: "unknown" as const,
  isDefault: false,
  credentialsConfigured: true,
  requiresCredentialReplacement: false,
  createdAt: "now",
  updatedAt: "now",
};
function fill() {
  fireEvent.change(screen.getByLabelText("Registry name"), {
    target: { value: "Fixture" },
  });
  fireEvent.change(screen.getByLabelText("Registry username"), {
    target: { value: "private-user" },
  });
  fireEvent.change(screen.getByLabelText("Registry password or token"), {
    target: { value: "private-token" },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  state.context = {
    userId: "admin",
    workspace: workspace(),
    workspaces: [workspace()],
    loading: false,
    hasMore: false,
    loadMore: vi.fn(),
    retry: vi.fn(),
    select: vi.fn(),
  };
  vi.mocked(workspaceRegistryService.list).mockResolvedValue([]);
  vi.mocked(workspaceRegistryService.create).mockResolvedValue(registry);
});
describe("workspace registry management", () => {
  it("clears write-only credential fields on close and success, and scopes create", async () => {
    render(<WorkspaceRegistriesPanel />);
    await screen.findByText(
      "No registry credentials saved for this workspace."
    );
    fireEvent.click(screen.getByRole("button", { name: "Add registry" }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Add registry" }));
    expect(screen.getByLabelText("Registry username")).toHaveValue("");
    expect(screen.getByLabelText("Registry password or token")).toHaveValue("");
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Save registry" }));
    await waitFor(() =>
      expect(workspaceRegistryService.create).toHaveBeenCalled()
    );
    expect(vi.mocked(workspaceRegistryService.create).mock.calls[0][0]).toBe(
      "workspace"
    );
    await waitFor(() =>
      expect(
        screen.queryByLabelText("Registry password or token")
      ).not.toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "Add registry" }));
    expect(screen.getByLabelText("Registry password or token")).toHaveValue("");
  });
  it("unmounts secrets immediately on workspace switch and logout", async () => {
    const view = render(<WorkspaceRegistriesPanel />);
    await screen.findByText(
      "No registry credentials saved for this workspace."
    );
    fireEvent.click(screen.getByRole("button", { name: "Add registry" }));
    fill();
    state.context = { ...state.context!, workspace: workspace("other") };
    view.rerender(<WorkspaceRegistriesPanel />);
    expect(
      screen.queryByLabelText("Registry password or token")
    ).not.toBeInTheDocument();
    await screen.findByText(
      "No registry credentials saved for this workspace."
    );
    fireEvent.click(screen.getByRole("button", { name: "Add registry" }));
    fill();
    state.context = { ...state.context!, userId: null };
    view.rerender(<WorkspaceRegistriesPanel />);
    expect(
      screen.queryByLabelText("Registry password or token")
    ).not.toBeInTheDocument();
    expect(screen.getByText("Sign in to view workspaces.")).toBeInTheDocument();
  });
  it("requires current unrestricted owner/admin and performs no forbidden reads", () => {
    state.context = {
      ...state.context!,
      workspace: { ...workspace(), role: "viewer" },
    };
    const view = render(<WorkspaceRegistriesPanel />);
    expect(
      screen.queryByRole("button", { name: "Add registry" })
    ).not.toBeInTheDocument();
    expect(workspaceRegistryService.list).not.toHaveBeenCalled();
    state.context = {
      ...state.context!,
      workspace: { ...workspace(), accessScope: { environments: [] } },
    };
    view.rerender(<WorkspaceRegistriesPanel />);
    expect(workspaceRegistryService.list).not.toHaveBeenCalled();
  });
  it("conflicts discard entered credentials and refresh current revisions", async () => {
    vi.mocked(workspaceRegistryService.list).mockResolvedValue([registry]);
    vi.mocked(workspaceRegistryService.update).mockRejectedValue({
      response: { status: 409 },
    });
    render(<WorkspaceRegistriesPanel />);
    await screen.findByText("Revision 3");
    fireEvent.click(
      screen.getByRole("button", { name: "Replace credentials" })
    );
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Save registry" }));
    await screen.findByText(
      "Registry changed or credentials are in use. Refresh and enter replacement credentials again."
    );
    expect(
      screen.queryByLabelText("Registry password or token")
    ).not.toBeInTheDocument();
    expect(workspaceRegistryService.update).toHaveBeenCalledWith(
      "workspace",
      registry,
      expect.anything(),
      expect.anything()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Replace credentials" })
    );
    expect(screen.getByLabelText("Registry password or token")).toHaveValue("");
  });
  it("migrates an original-owner record with replacement credentials and exact revision", async () => {
    const legacy = {
      ...registry,
      workspaceId: undefined,
      requiresCredentialReplacement: true,
    };
    vi.mocked(workspaceRegistryService.list).mockImplementation(
      async (_workspace, personal) => (personal ? [legacy] : [])
    );
    vi.mocked(workspaceRegistryService.migrate).mockResolvedValue(registry);
    render(<WorkspaceRegistriesPanel />);
    await screen.findByText(
      "No registry credentials saved for this workspace."
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Migrate a personal Community registry",
      })
    );
    await screen.findByText("Registry fixture");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Migrate with replacement credentials",
      })
    );
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Migrate registry" }));
    await waitFor(() =>
      expect(workspaceRegistryService.migrate).toHaveBeenCalledWith(
        "workspace",
        legacy,
        expect.objectContaining({
          credentials: { username: "private-user", password: "private-token" },
        }),
        expect.anything()
      )
    );
  });
});
