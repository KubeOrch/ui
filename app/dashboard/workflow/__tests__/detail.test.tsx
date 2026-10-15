import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import WorkflowDetailPage from "../[id]/page";
import { getWorkflow, saveWorkflow } from "@/lib/services/workflow";
const state = vi.hoisted(() => ({ canvas: {} as any, push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "w1" }),
  useRouter: () => ({ push: state.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("workspaceId=a&run=open"),
}));
vi.mock("next/dynamic", () => ({
  default: () => (props: any) => {
    state.canvas = props;
    return <div data-testid="canvas" />;
  },
}));
vi.mock("@/components/workflow/WorkflowScopeBoundary", () => ({
  WorkflowScopeBoundary: ({ page: Page }: any) => <Page />,
}));
vi.mock("@/lib/services/workflow", () => ({
  getWorkflow: vi.fn(),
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
  name: "Test",
  status: "draft",
  can_edit: true,
  nodes: [],
  edges: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  state.canvas = {};
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=a");
  vi.mocked(getWorkflow).mockResolvedValue(workflow as any);
  vi.mocked(saveWorkflow).mockResolvedValue({
    workflow: { ...workflow, revision: 8 },
  } as any);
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
