import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentInstallationPanel } from "./AgentInstallationPanel";
import { agentInstallationApi } from "@/lib/agent-installation";
const state = vi.hoisted(() => ({
  role: "owner",
  workspace: "w",
  user: "u",
  epoch: 0,
  scope: null as unknown,
  query: "",
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (value: unknown) => unknown) =>
    selector({
      user: { id: state.user },
      isAuthenticated: true,
      token: "session",
    }),
}));
vi.mock("@/lib/workflow-identity", () => ({
  useWorkflowIdentityStore: (selector: (value: unknown) => unknown) =>
    selector({ revision: state.epoch }),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: state.user,
    workspace: {
      id: state.workspace,
      role: state.role,
      accessScope: state.scope,
    },
  }),
}));
vi.mock("@/lib/services/platform", () => ({
  listEnvironments: vi.fn(async () => ({
    items: [{ id: "e", name: "Production" }],
    pageInfo: { nextCursor: null },
  })),
}));
vi.mock("@/lib/agent-installation", async importOriginal => {
  const original =
    await importOriginal<typeof import("@/lib/agent-installation")>();
  return {
    ...original,
    agentInstallationApi: {
      create: vi.fn(),
      preview: vi.fn(),
      revoke: vi.fn(),
    },
  };
});
describe("agent installation", () => {
  beforeEach(() => {
    state.role = "owner";
    state.workspace = "w";
    state.scope = null;
    state.epoch = 0;
    state.query = "";
    vi.clearAllMocks();
  });
  it("permits only owner/admin registration and excludes Secret resources", async () => {
    state.role = "viewer";
    const view = render(<AgentInstallationPanel />);
    expect(screen.getByText(/Owner or admin role/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create agent registration" })
    ).not.toBeInTheDocument();
    state.role = "admin";
    view.rerender(<AgentInstallationPanel />);
    await screen.findByRole("option", { name: "Production" });
    expect(
      screen.queryByRole("checkbox", { name: "secrets" })
    ).not.toBeInTheDocument();
  });
  it("uses server grant and excludes show-once enrollment from preview; clears it on workspace switch", async () => {
    vi.mocked(agentInstallationApi.create).mockResolvedValue({
      registration: {
        id: "reg",
        namespace: "default",
        environmentId: "e",
        resources: [{ group: "", version: "v1", resource: "pods" }],
      },
      enrollmentSecret: "show-once-secret",
    });
    vi.mocked(agentInstallationApi.preview).mockResolvedValue({
      helmValues: { registrationId: "reg" },
      rbacYaml: "kind: Role",
      command: "helm upgrade",
      certificateIdentity: "spiffe://kubeorch/agent/reg",
      secretInstructions: "Existing Secrets required",
    });
    const view = render(<AgentInstallationPanel />);
    await screen.findByRole("option", { name: "Production" });
    fireEvent.click(
      screen.getByRole("button", { name: "Create agent registration" })
    );
    await screen.findByDisplayValue("show-once-secret");
    fireEvent.click(
      screen.getByRole("button", { name: "Preview RBAC and install command" })
    );
    await waitFor(() =>
      expect(agentInstallationApi.preview).toHaveBeenCalled()
    );
    expect(
      JSON.stringify(vi.mocked(agentInstallationApi.preview).mock.calls)
    ).not.toContain("show-once-secret");
    state.workspace = "another";
    view.rerender(<AgentInstallationPanel />);
    expect(
      screen.queryByDisplayValue("show-once-secret")
    ).not.toBeInTheDocument();
  });
  it("fences a workspace URL transition and does not manage restricted owner grants", () => {
    state.query = "workspaceId=another";
    const page = render(<AgentInstallationPanel />);
    expect(
      screen.queryByRole("button", { name: "Create agent registration" })
    ).not.toBeInTheDocument();
    state.query = "workspaceId=w";
    state.scope = {
      environments: [{ environmentId: "e", namespaces: ["apps"] }],
    };
    page.rerender(<AgentInstallationPanel />);
    expect(screen.getByText(/Owner or admin role/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create agent registration" })
    ).not.toBeInTheDocument();
  });
});
