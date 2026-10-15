import { act, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { WorkflowScopeBoundary } from "../WorkflowScopeBoundary";
import { useWorkflowStore } from "@/stores/WorkflowStore";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { getWorkspace } from "@/lib/services/platform";
const state = vi.hoisted(() => ({
  query: "workspaceId=a",
  path: "/dashboard/workflow/w1",
  pending: {} as Record<string, (value: string) => void>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => state.path,
}));
vi.mock("@/lib/services/platform", () => ({ getWorkspace: vi.fn() }));
function FixturePage() {
  const scope = new URLSearchParams(state.query).get("workspaceId")!;
  const [graph, setGraph] = useState("");
  useEffect(() => {
    new Promise<string>(resolve => {
      state.pending[scope] = resolve;
    }).then(setGraph);
  }, [scope]);
  return <div>{graph || `Loading ${scope}`}</div>;
}
const user = { id: "owner", name: "Owner", email: "owner@example.test" };
beforeEach(() => {
  state.query = "workspaceId=a";
  state.path = "/dashboard/workflow/w1";
  state.pending = {};
  vi.clearAllMocks();
  useAuthStore.getState().setAuthDetails("session", user);
  useWorkflowAuthority.setState({ workspace: undefined, denied: false });
  useWorkflowStore.getState().clearSecretValues();
  useWorkflowStore.getState().clearEnvValues();
  vi.mocked(getWorkspace).mockImplementation(
    async id => ({ id, name: id, role: "operator", accessScope: null }) as any
  );
});
async function resolveGraph(scope: string, value: string) {
  await waitFor(() => expect(state.pending[scope]).toBeDefined());
  await act(async () => state.pending[scope](value));
}
it("removes graph and transient values immediately when the URL workspace changes", async () => {
  const view = render(<WorkflowScopeBoundary page={FixturePage} />);
  await resolveGraph("a", "Private A");
  useWorkflowStore.getState().setSecretValue("node", "password", "private");
  state.query = "workspaceId=b";
  view.rerender(<WorkflowScopeBoundary page={FixturePage} />);
  expect(screen.queryByText("Private A")).toBeNull();
  expect(useWorkflowStore.getState().getSecretValues()).toEqual({});
  await resolveGraph("b", "Private B");
  expect(screen.getByText("Private B")).toBeVisible();
});
it("cannot publish a late old graph into another workspace", async () => {
  const view = render(<WorkflowScopeBoundary page={FixturePage} />);
  await waitFor(() => expect(state.pending.a).toBeDefined());
  const finishA = state.pending.a;
  state.query = "workspaceId=b";
  view.rerender(<WorkflowScopeBoundary page={FixturePage} />);
  await waitFor(() => expect(state.pending.b).toBeDefined());
  await act(async () => finishA("Late private A"));
  expect(screen.queryByText("Late private A")).toBeNull();
  expect(screen.getByText("Loading b")).toBeVisible();
});
it("retains an unsaved editor during same-account JWT refresh", async () => {
  render(<WorkflowScopeBoundary page={FixturePage} />);
  await resolveGraph("a", "Unsaved graph");
  await act(async () =>
    useAuthStore.getState().setAuthDetails("refreshed", user)
  );
  expect(screen.getByText("Unsaved graph")).toBeVisible();
});
it("clears the graph when current grants narrow on focus", async () => {
  render(<WorkflowScopeBoundary page={FixturePage} />);
  await resolveGraph("a", "Previously permitted graph");
  vi.mocked(getWorkspace).mockResolvedValue({
    id: "a",
    role: "viewer",
    accessScope: { environments: [] },
  } as any);
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(screen.queryByText("Previously permitted graph")).toBeNull();
  expect(screen.getByText("Loading a")).toBeVisible();
});
it("hides all current graph data on denial without automatic retry loops", async () => {
  render(<WorkflowScopeBoundary page={FixturePage} />);
  await resolveGraph("a", "Private graph");
  await act(async () => useWorkflowAuthority.setState({ denied: true }));
  expect(screen.queryByText("Private graph")).toBeNull();
  expect(screen.getByRole("button", { name: "Refresh access" })).toBeVisible();
  expect(getWorkspace).toHaveBeenCalledTimes(1);
});

it("rejects a slower old membership response after newer grants narrow", async () => {
  render(<WorkflowScopeBoundary page={FixturePage} />);
  await resolveGraph("a", "Old permitted graph");
  let finishOld!: (value: any) => void;
  vi.mocked(getWorkspace)
    .mockReturnValueOnce(
      new Promise(resolve => {
        finishOld = resolve;
      })
    )
    .mockResolvedValueOnce({
      id: "a",
      name: "A",
      role: "viewer",
      accessScope: { environments: [] },
    } as any);
  await act(async () => window.dispatchEvent(new Event("focus")));
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(useWorkflowAuthority.getState().workspace?.role).toBe("viewer");
  await act(async () =>
    finishOld({ id: "a", name: "A", role: "owner", accessScope: null })
  );
  expect(useWorkflowAuthority.getState().workspace?.role).toBe("viewer");
  expect(screen.queryByText("Old permitted graph")).toBeNull();
});
