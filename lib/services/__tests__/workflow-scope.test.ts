import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  getWorkflow,
  listWorkflows,
  createWorkflow,
  saveWorkflow,
  getWorkflowVersions,
  restoreWorkflowVersion,
  runWorkflow,
  migrateWorkflow,
} from "../workflow";
import { workflowCollectionPath, workflowHref } from "@/lib/workflow-scope";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { useAuthStore } from "@/stores/AuthStore";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow");
  useWorkspaceStore.setState({ activeWorkspaceId: "automatically-selected" });
  useAuthStore.setState({ token: "session" });
  vi.mocked(api.get).mockResolvedValue({ data: { workflows: [] } });
  vi.mocked(api.post).mockResolvedValue({ data: {} });
});

describe("explicit workflow scope", () => {
  it("keeps Community requests despite an auto-selected application workspace", async () => {
    await listWorkflows();
    expect(api.get).toHaveBeenCalledWith("/workflows");
    expect(workflowHref("/dashboard/workflow/new")).toBe(
      "/dashboard/workflow/new"
    );
  });
  it("binds definitions, versions, migration and runtime to the selected workspace", async () => {
    window.history.replaceState(
      {},
      "",
      "/dashboard/workflow?workspaceId=tenant-a"
    );
    const base = "/workspaces/tenant-a/workflows";
    expect(workflowCollectionPath()).toBe(base);
    await getWorkflow("w1");
    await createWorkflow({ name: "definition" });
    await saveWorkflow("w1", [], []);
    await getWorkflowVersions("w1");
    await restoreWorkflowVersion("w1", 2);
    await runWorkflow("w1");
    await migrateWorkflow("legacy");
    expect(api.get).toHaveBeenCalledWith(`${base}/w1`);
    expect(api.get).toHaveBeenCalledWith(`${base}/w1/versions?page=1&limit=10`);
    expect(api.post).toHaveBeenCalledWith(base, { name: "definition" });
    expect(api.post).toHaveBeenCalledWith(`${base}/w1/versions/2/restore`);
    expect(api.post).toHaveBeenCalledWith(`${base}/migrate`, {
      workflow_id: "legacy",
    });
    expect(workflowHref("/dashboard/workflow/w1?settings=open")).toBe(
      "/dashboard/workflow/w1?settings=open&workspaceId=tenant-a"
    );
  });
  it("rejects late responses after selecting a different workspace", async () => {
    window.history.replaceState(
      {},
      "",
      "/dashboard/workflow?workspaceId=tenant-a"
    );
    let finish!: (value: any) => void;
    vi.mocked(api.get).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const request = getWorkflow("w1");
    window.history.replaceState(
      {},
      "",
      "/dashboard/workflow?workspaceId=tenant-b"
    );
    finish({ data: { name: "private tenant A" } });
    await expect(request).rejects.toThrow("context changed");
  });
  it("rejects late responses after logout", async () => {
    let finish!: (value: any) => void;
    vi.mocked(api.get).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const request = getWorkflow("w1");
    useAuthStore.setState({ token: null });
    finish({ data: { name: "old identity" } });
    await expect(request).rejects.toThrow("context changed");
  });

  it("accepts a successful request across automatic same-user JWT refresh", async () => {
    const user = { id: "owner", name: "Owner", email: "owner@example.test" };
    useAuthStore.getState().setAuthDetails("old-session", user);
    vi.mocked(api.post).mockImplementationOnce(async () => {
      useAuthStore.getState().setAuthDetails("refreshed-session", user);
      return { data: { id: "created" } };
    });
    await expect(createWorkflow({ name: "refreshed create" })).resolves.toEqual(
      { id: "created" }
    );
  });

  it("rejects a response across logout and login into the same account", async () => {
    const user = { id: "owner", name: "Owner", email: "owner@example.test" };
    useAuthStore.getState().setAuthDetails("old-session", user);
    let finish!: (value: any) => void;
    vi.mocked(api.get).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const request = getWorkflow("w1");
    useAuthStore.getState().removeAuthDetails();
    useAuthStore.getState().setAuthDetails("new-login", user);
    finish({ data: { name: "old request" } });
    await expect(request).rejects.toThrow("context changed");
  });
});
