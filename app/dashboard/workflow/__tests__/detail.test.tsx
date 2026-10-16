import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import WorkflowDetailPage from "../[id]/page";
import {
  getWorkflow,
  getWorkflowVersions,
  createWorkflowVersion,
  restoreWorkflowVersion,
  saveWorkflow,
  updateWorkflow,
  updateWorkflowStatus,
} from "@/lib/services/workflow";
import VersionHistory from "@/components/workflow/version/VersionHistory";
const state = vi.hoisted(() => ({
  canvas: {} as any,
  push: vi.fn(),
  history: false,
  restoreGraph: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "w1" }),
  useRouter: () => ({ push: state.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("next/dynamic", () => ({
  default: () =>
    function FixtureCanvas(props: any) {
      const [unsavedGraph, setUnsavedGraph] = useState("");
      state.canvas = props;
      return (
        <div data-testid="canvas">
          <input
            aria-label="Unsaved graph fixture"
            value={unsavedGraph}
            onChange={event => setUnsavedGraph(event.target.value)}
          />
          {state.history && (
            <VersionHistory
              workflow={props.workflow}
              mutation={props.mutation}
              onParentUpdate={props.onWorkflowUpdate}
              onRestore={state.restoreGraph}
            />
          )}
        </div>
      );
    },
}));
vi.mock("@/components/workflow/WorkflowScopeBoundary", () => ({
  WorkflowScopeBoundary: ({ page: Page }: any) => <Page />,
}));
vi.mock("@/lib/services/workflow", () => ({
  getWorkflow: vi.fn(),
  getWorkflowVersions: vi.fn(),
  createWorkflowVersion: vi.fn(),
  restoreWorkflowVersion: vi.fn(),
  saveWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
const workflow = {
  id: "w1",
  workspace_id: "a",
  environmentId: "env-a",
  namespace: "allowed",
  revision: 7,
  current_version: 1,
  name: "Test",
  status: "draft",
  can_edit: true,
  nodes: [],
  edges: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  state.canvas = {};
  state.history = false;
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=a");
  vi.mocked(getWorkflow).mockResolvedValue(workflow as any);
  vi.mocked(saveWorkflow).mockResolvedValue({
    workflow: { ...workflow, revision: 8 },
  } as any);
  vi.mocked(getWorkflowVersions).mockResolvedValue({
    versions: [],
    total: 0,
    page: 1,
    limit: 10,
  });
});
it("shows a scoped definition with execution and live status explicitly unavailable", async () => {
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
  expect(screen.getByRole("status")).toHaveTextContent("namespace allowed");
  expect(screen.getByRole("status")).toHaveTextContent(
    "logs and exec are unavailable"
  );
  expect(state.canvas.onRun).toBeUndefined();
  expect(state.canvas.nodeStatuses).toBeUndefined();
});
it("saves positive authored intent with current revision and updates the returned revision", async () => {
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
  const nodes = [
    {
      id: "n",
      type: "configmap",
      position: { x: 0, y: 0 },
      data: {
        name: "config",
        namespace: "allowed",
        data: { _status: "authored" },
        _status: { message: "runtime" },
      },
    },
  ];
  await act(() => state.canvas.onSave(nodes, []));
  expect(saveWorkflow).toHaveBeenCalledWith(
    workflow,
    [
      {
        ...nodes[0],
        data: {
          name: "config",
          namespace: "allowed",
          data: { _status: "authored" },
        },
      },
    ],
    [],
    expect.objectContaining({ revision: 7, key: expect.any(String) })
  );
  expect(state.canvas.workflow.revision).toBe(8);
});
it("clears a failed initial read and retries without inventing an empty canvas", async () => {
  vi.mocked(getWorkflow).mockRejectedValueOnce(new Error("offline"));
  render(<WorkflowDetailPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "current authority"
  );
  expect(screen.queryByTestId("canvas")).toBeNull();
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByTestId("canvas");
});
it("retries an uncertain save with exactly the original graph, revision and UUID", async () => {
  vi.mocked(saveWorkflow).mockRejectedValueOnce(new Error("lost response"));
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
  await act(async () => {
    await expect(state.canvas.onSave([], [])).rejects.toThrow("lost response");
  });
  expect(state.canvas.editable).toBe(false);
  expect(screen.getByRole("alert")).toHaveTextContent("uncertain");
  const original = vi.mocked(saveWorkflow).mock.calls[0];
  fireEvent.click(screen.getByText("Retry exact action"));
  await screen.findByText(/revision 8/);
  const retry = vi.mocked(saveWorkflow).mock.calls[1];
  expect(retry.slice(0, 3)).toEqual(original.slice(0, 3));
  expect(retry[3].revision).toBe(original[3].revision);
  expect(retry[3].key).toBe(original[3].key);
  expect(retry[3].signal).not.toBe(original[3].signal);
});

it("keeps a newer saved graph when a delayed history reload returns an older parent", async () => {
  state.history = true;
  vi.mocked(getWorkflowVersions).mockRejectedValueOnce(
    new Error("stale history")
  );
  let finishReload!: (parent: any) => void;
  vi.mocked(getWorkflow)
    .mockImplementationOnce(async () => workflow as any)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishReload = resolve;
        })
    );
  const saved = {
    ...workflow,
    revision: 8,
    name: "Newer saved definition",
    nodes: [
      {
        id: "saved-node",
        type: "configmap",
        position: { x: 0, y: 0 },
        data: { name: "saved", namespace: "allowed", data: { value: "newer" } },
      },
    ],
  };
  vi.mocked(saveWorkflow).mockResolvedValue({ workflow: saved } as any);
  render(<WorkflowDetailPage />);
  fireEvent.click(await screen.findByText("Reload definition and history"));
  expect(getWorkflow).toHaveBeenCalledTimes(2);
  await act(() => state.canvas.onSave(saved.nodes, []));
  expect(state.canvas.workflow.revision).toBe(8);
  await act(async () => {
    finishReload({ ...workflow, name: "Older reload" });
  });
  expect(state.canvas.workflow.revision).toBe(8);
  expect(state.canvas.workflow.name).toBe("Newer saved definition");
  expect(state.canvas.initialNodes).toEqual(saved.nodes);
});

it("compares parent responses against the newest queued response and immutable authority", async () => {
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
  const respond = state.canvas.onWorkflowUpdate;
  await act(async () => {
    respond({
      ...workflow,
      revision: 9,
      name: "Restored parent",
      can_edit: false,
      status: "archived",
    });
    respond({ ...workflow, revision: 8, name: "Older response" });
    respond({
      ...workflow,
      revision: 10,
      namespace: "other",
      name: "Foreign namespace",
    });
    respond({ ...workflow, revision: 10, id: "other", name: "Foreign parent" });
  });
  expect(state.canvas.workflow).toMatchObject({
    revision: 9,
    name: "Restored parent",
    namespace: "allowed",
    can_edit: false,
    status: "archived",
  });
  expect(state.canvas.editable).toBe(false);
  await act(async () => {
    await state.canvas.onSave([], []);
    await state.canvas.onMetadataSave({ ...workflow, name: "Blocked" });
    await state.canvas.onStatusChange("draft");
  });
  expect(saveWorkflow).not.toHaveBeenCalled();
  expect(updateWorkflow).not.toHaveBeenCalled();
  expect(updateWorkflowStatus).not.toHaveBeenCalled();
});

it("discards a captured parent response after the URL authority changes", async () => {
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
  const respond = state.canvas.onWorkflowUpdate;
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=b");
  await act(async () =>
    respond({ ...workflow, revision: 8, name: "Late response" })
  );
  expect(state.canvas.workflow.revision).toBe(7);
});

it("does not replace the canvas graph when a delayed restore parent is rejected", async () => {
  state.history = true;
  vi.mocked(getWorkflow).mockResolvedValueOnce({
    ...workflow,
    current_version: 2,
  } as any);
  vi.mocked(getWorkflowVersions).mockResolvedValue({
    versions: [
      {
        id: "version-1",
        workflow_id: "w1",
        workspace_id: "a",
        environmentId: "env-a",
        namespace: "allowed",
        version: 1,
        nodes: [],
        edges: [],
        description: "",
        created_at: "2026-10-15T00:00:00Z",
        created_by: "owner",
      },
    ],
    total: 1,
    page: 1,
    limit: 10,
  });
  let finishRestore!: (value: any) => void;
  vi.mocked(restoreWorkflowVersion).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishRestore = resolve;
      })
  );
  render(<WorkflowDetailPage />);
  fireEvent.click(await screen.findByTitle("Restore this version"));
  fireEvent.click(screen.getByRole("button", { name: "Restore", exact: true }));
  expect(restoreWorkflowVersion).toHaveBeenCalledTimes(1);
  await act(async () => {
    state.canvas.onWorkflowUpdate({
      ...workflow,
      revision: 9,
      current_version: 4,
      name: "Newer parent",
    });
    finishRestore({
      workflow: {
        ...workflow,
        revision: 8,
        current_version: 3,
        name: "Delayed restore",
      },
    });
  });
  expect(state.canvas.workflow.revision).toBe(9);
  expect(state.canvas.workflow.name).toBe("Newer parent");
  expect(state.restoreGraph).not.toHaveBeenCalled();
});

it.each(["newer main read", "older main read"])(
  "keeps monotonic admission across a %s and previously captured callbacks",
  async scenario => {
    vi.mocked(saveWorkflow).mockRejectedValueOnce({
      response: { status: 409 },
    });
    render(<WorkflowDetailPage />);
    await screen.findByTestId("canvas");
    const captured = state.canvas.onWorkflowUpdate;
    await act(async () => {
      await expect(state.canvas.onSave([], [])).rejects.toBeDefined();
    });
    const newest = { ...workflow, revision: 9, name: "Newest parent" };
    if (scenario === "older main read")
      await act(async () => state.canvas.onWorkflowUpdate(newest));
    vi.mocked(getWorkflow).mockResolvedValueOnce(
      (scenario === "newer main read"
        ? newest
        : { ...workflow, revision: 8, name: "Older main read" }) as any
    );
    fireEvent.click(screen.getByText("Reload definition"));
    await screen.findByTestId("canvas");
    expect(state.canvas.workflow.revision).toBe(9);
    await act(async () =>
      captured({ ...workflow, revision: 8, name: "Late captured response" })
    );
    expect(state.canvas.workflow.revision).toBe(9);
    expect(state.canvas.workflow.name).toBe("Newest parent");
  }
);

it("preserves unsaved canvas state when closing settings changes only the query", async () => {
  window.history.replaceState(
    {},
    "",
    "/dashboard/workflow/w1?workspaceId=a&settings=open"
  );
  const view = render(<WorkflowDetailPage />);
  fireEvent.change(await screen.findByLabelText("Unsaved graph fixture"), {
    target: { value: "unsaved local graph" },
  });
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=a");
  view.rerender(<WorkflowDetailPage />);
  expect(screen.getByLabelText("Unsaved graph fixture")).toHaveValue(
    "unsaved local graph"
  );
  expect(getWorkflow).toHaveBeenCalledTimes(1);
});

it("keeps version saving disabled until the initial history read finishes", async () => {
  state.history = true;
  let finishHistory!: (value: any) => void;
  vi.mocked(getWorkflowVersions).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishHistory = resolve;
      })
  );
  const view = render(<WorkflowDetailPage />);
  await screen.findByText("Loading permitted history...");
  const save = screen.getByRole("button", {
    name: "Save Version",
    exact: true,
  });
  expect(save).toBeDisabled();
  fireEvent.click(save);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(createWorkflowVersion).not.toHaveBeenCalled();
  await act(async () =>
    finishHistory({ versions: [], total: 0, page: 1, limit: 10 })
  );
  expect(save).toBeEnabled();
  view.rerender(<WorkflowDetailPage />);
  expect(getWorkflowVersions).toHaveBeenCalledTimes(1);
});

it.each(["success", "uncertain retry"])(
  "suspends history while a version mutation is pending and resumes once after %s",
  async outcome => {
    state.history = true;
    let finishVersion!: (value: any) => void;
    const deferredVersion = () =>
      new Promise(resolve => {
        finishVersion = resolve;
      });
    if (outcome === "uncertain retry")
      vi.mocked(createWorkflowVersion).mockRejectedValueOnce(
        new Error("lost response")
      );
    vi.mocked(createWorkflowVersion).mockImplementationOnce(
      deferredVersion as any
    );
    render(<WorkflowDetailPage />);
    await screen.findByText("No permitted versions.");
    expect(getWorkflowVersions).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Save Version", exact: true })
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Save Version",
        exact: true,
      })
    );
    await waitFor(() => expect(createWorkflowVersion).toHaveBeenCalledTimes(1));
    if (outcome === "uncertain retry") {
      await screen.findByText(/The result is uncertain/);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(getWorkflowVersions).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByText("Retry exact action"));
      await waitFor(() =>
        expect(createWorkflowVersion).toHaveBeenCalledTimes(2)
      );
    }
    expect(state.canvas.mutation.busy).toBe(true);
    expect(getWorkflowVersions).toHaveBeenCalledTimes(1);
    await act(async () =>
      finishVersion({
        workflow: { ...workflow, revision: 8, current_version: 2 },
      })
    );
    await waitFor(() => expect(getWorkflowVersions).toHaveBeenCalledTimes(2));
    expect(getWorkflowVersions).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "w1", revision: 8, current_version: 2 }),
      1,
      10,
      expect.any(AbortSignal)
    );
    expect(state.canvas.workflow.revision).toBe(8);
    expect(state.canvas.mutation.uncertain).toBe(false);
    expect(getWorkflowVersions).toHaveBeenCalledTimes(2);
  }
);
