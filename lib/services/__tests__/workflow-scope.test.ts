import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  getWorkflow,
  listWorkflows,
  createWorkflow,
  saveWorkflow,
  getWorkflowVersions,
  getWorkflowVersion,
  restoreWorkflowVersion,
  migrateWorkflow,
  listLegacyWorkflows,
  archiveLegacyWorkflow,
} from "../workflow";
import { workflowCollectionPath } from "@/lib/workflow-scope";
import {
  useWorkflowAuthority,
  workflowAuthorityIdentity,
} from "@/lib/workflow-authority";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { useAuthStore } from "@/stores/AuthStore";
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
const account = { id: "owner", name: "Owner", email: "owner@example.test" };
const workflow = {
  id: "w1",
  workspace_id: "a",
  environmentId: "env-a",
  namespace: "allowed",
  revision: 4,
  name: "Private A",
  description: "",
  status: "draft",
  can_edit: true,
  owner_id: "owner",
  created_at: "2026-10-15T00:00:00Z",
  updated_at: "2026-10-15T00:00:00Z",
  current_version: 2,
  cluster_id: "",
  nodes: [],
  edges: [],
};
const action = { revision: 4, key: "00112233-4455-4677-8899-aabbccddeeff" };
const legacyArchive = {
  id: "old",
  created_at: "2026-10-15T00:00:00Z",
  updated_at: "2026-10-16T00:00:00Z",
  revision: 1,
  status: "archived",
};
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=a");
  useAuthStore.getState().setAuthDetails("session", account);
  useWorkspaceStore.setState({ activeWorkspaceId: "a" });
  useWorkflowAuthority.setState({
    identity: workflowAuthorityIdentity(),
    generation: 1,
    denied: false,
    workspace: {
      id: "a",
      name: "A",
      role: "operator",
      accessScope: null,
    } as any,
  });
  vi.mocked(api.get).mockResolvedValue({ data: workflow });
  vi.mocked(api.post).mockImplementation(async (url, data) => ({
    data: String(url).endsWith("/archive")
      ? { workflow: legacyArchive }
      : {
          workflow: {
            ...workflow,
            id: String(url).endsWith("/migrate")
              ? (data as any).workflow_id
              : workflow.id,
            revision: 5,
          },
        },
  }));
});
describe("workflow definition authority", () => {
  it("never falls back to a personal collection or an automatic workspace", async () => {
    window.history.replaceState({}, "", "/dashboard/workflow");
    expect(workflowCollectionPath).toThrow("Select a workspace");
    await expect(listWorkflows()).rejects.toThrow("Select a workspace");
    expect(api.get).not.toHaveBeenCalled();
  });
  it("requires verified current membership before loading a graph", async () => {
    useWorkflowAuthority.setState({ workspace: undefined });
    await expect(getWorkflow("w1")).rejects.toThrow("Refresh current");
    expect(api.get).not.toHaveBeenCalled();
  });
  it.each(["selection", "epoch", "account", "logout"])(
    "rejects stale %s authority before issuing any API request",
    async change => {
      if (change === "selection")
        useWorkspaceStore.setState({ activeWorkspaceId: "other" });
      if (change === "epoch") {
        useAuthStore.getState().removeAuthDetails();
        useAuthStore.getState().setAuthDetails("new-session", account);
      }
      if (change === "account")
        useAuthStore
          .getState()
          .setAuthDetails("new-account", { ...account, id: "another" });
      if (change === "logout") useAuthStore.getState().removeAuthDetails();
      await expect(getWorkflow("w1")).rejects.toThrow("Refresh current");
      expect(api.get).not.toHaveBeenCalled();
    }
  );
  it("sends explicit binding and stable revision/UUID headers to all mutations", async () => {
    const body = {
      name: "Definition",
      environmentId: "env-a",
      namespace: "allowed",
    };
    await createWorkflow(body, { ...action, revision: 0 });
    await saveWorkflow(workflow as any, [], [], action);
    await restoreWorkflowVersion(workflow as any, 2, action);
    await migrateWorkflow(
      { ...body, workflow_id: "old", nodes: [], edges: [] },
      { ...action, revision: 0 }
    );
    await archiveLegacyWorkflow("old", { ...action, revision: 0 });
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions",
      body,
      {
        signal: undefined,
        headers: { "If-Match": "0", "Idempotency-Key": action.key },
      }
    );
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/w1/save",
      { nodes: [], edges: [] },
      {
        signal: undefined,
        headers: { "If-Match": "4", "Idempotency-Key": action.key },
      }
    );
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/w1/versions/2/restore",
      {},
      expect.anything()
    );
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/migrate",
      { ...body, workflow_id: "old", nodes: [], edges: [] },
      expect.anything()
    );
  });
  it("uses finite metadata and version pagination", async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        data: { workflows: [], pageInfo: { hasMore: false, nextCursor: null } },
      })
      .mockResolvedValueOnce({
        data: { workflows: [], pageInfo: { hasMore: false, nextCursor: null } },
      })
      .mockResolvedValueOnce({
        data: { versions: [], total: 2, page: 2, limit: 10 },
      });
    await listWorkflows("opaque");
    await listLegacyWorkflows();
    await getWorkflowVersions(workflow as any, 2);
    expect(api.get).toHaveBeenCalledWith("/workspaces/a/workflow-definitions", {
      params: { limit: 20, cursor: "opaque" },
      signal: undefined,
    });
    expect(api.get).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/legacy",
      {
        params: { limit: 20 },
        signal: undefined,
      }
    );
    expect(api.get).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/w1/versions",
      { params: { page: 2, limit: 10 }, signal: undefined }
    );
  });
  it.each(["url", "selection", "grant", "epoch", "workflow"])(
    "rejects a late response after %s changes",
    async change => {
      let finish!: (value: any) => void;
      vi.mocked(api.get).mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        })
      );
      const pending = getWorkflow("w1");
      if (change === "url")
        window.history.replaceState(
          {},
          "",
          "/dashboard/workflow/w1?workspaceId=b"
        );
      if (change === "workflow")
        window.history.replaceState(
          {},
          "",
          "/dashboard/workflow/w2?workspaceId=a"
        );
      if (change === "selection")
        useWorkspaceStore.setState({ activeWorkspaceId: "b" });
      if (change === "grant")
        useWorkflowAuthority.setState({
          workspace: {
            id: "a",
            role: "viewer",
            accessScope: { environments: [] },
          } as any,
        });
      if (change === "epoch") {
        useAuthStore.getState().removeAuthDetails();
        useAuthStore.getState().setAuthDetails("new-session", account);
      }
      finish({ data: workflow });
      await expect(pending).rejects.toThrow("context changed");
    }
  );
  it("preserves current editor responses during same-account token refresh", async () => {
    vi.mocked(api.get).mockImplementationOnce(async () => {
      useAuthStore.getState().setAuthDetails("refreshed", account);
      return { data: workflow };
    });
    await expect(getWorkflow("w1")).resolves.toEqual(workflow);
  });
  it("rejects a graph outside the captured namespace grant", async () => {
    useWorkflowAuthority.setState({
      workspace: {
        id: "a",
        role: "viewer",
        accessScope: {
          environments: [{ environmentId: "env-a", namespaces: ["other"] }],
        },
      } as any,
    });
    await expect(getWorkflow("w1")).rejects.toThrow("authority changed");
  });
  it("hides editor authority after a current denial", async () => {
    vi.mocked(api.get).mockRejectedValueOnce({ response: { status: 403 } });
    await expect(getWorkflow("w1")).rejects.toBeDefined();
    expect(useWorkflowAuthority.getState().denied).toBe(true);
  });
  it("rejects a successful mutation response for a different parent", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { workflow: { ...workflow, id: "other", revision: 5 } },
    });
    await expect(saveWorkflow(workflow as any, [], [], action)).rejects.toThrow(
      "identity or authority"
    );
  });
  it("rejects mixed-parent history even when every namespace is currently permitted", async () => {
    const version = {
      id: "v",
      workspace_id: "a",
      workflow_id: "other",
      environmentId: "env-a",
      namespace: "allowed",
      version: 1,
      nodes: [],
      edges: [],
      description: "",
      created_at: "2026-10-15T00:00:00Z",
      created_by: "owner",
    };
    vi.mocked(api.get).mockResolvedValueOnce({ data: version });
    await expect(getWorkflowVersion(workflow as any, 1)).rejects.toThrow(
      "identity or authority"
    );
  });
  it("accepts the exact finite legacy archive response without inventing canonical graph authority", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { workflow: legacyArchive },
    });
    await expect(
      archiveLegacyWorkflow("old", { ...action, revision: 0 })
    ).resolves.toEqual({ workflow: legacyArchive });
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/a/workflow-definitions/legacy/old/archive",
      {},
      {
        signal: undefined,
        headers: { "If-Match": "0", "Idempotency-Key": action.key },
      }
    );
  });
  it.each([{ id: "foreign" }, { revision: 0 }, { status: "unassigned" }])(
    "rejects an archive confirmation that does not prove the requested terminal outcome",
    async change => {
      vi.mocked(api.post).mockResolvedValueOnce({
        data: { workflow: { ...legacyArchive, ...change } },
      });
      await expect(
        archiveLegacyWorkflow("old", { ...action, revision: 0 })
      ).rejects.toThrow();
    }
  );
});
