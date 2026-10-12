import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkflowDetailPage from "../[id]/page";
import {
  getWorkflow,
  saveWorkflow,
  runWorkflow,
  updateWorkflowStatus,
} from "@/lib/services/workflow";
import { toast } from "sonner";
import { useWorkflowStore } from "@/stores/WorkflowStore";

const state = vi.hoisted(() => ({ canvas: {} as any, push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "w1" }),
  useRouter: () => ({ push: state.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("run=open"),
}));
vi.mock("next/dynamic", () => ({
  default: () => (props: any) => {
    state.canvas = props;
    return <div data-testid="canvas" />;
  },
}));
vi.mock("@/lib/services/workflow", () => ({
  getWorkflow: vi.fn(),
  saveWorkflow: vi.fn(),
  runWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
vi.mock("@/lib/hooks/useWorkflowStatusStream", () => ({
  useWorkflowStatusStream: () => ({ nodeStatuses: new Map() }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
const graph = [
  {
    id: "node-1",
    type: "secret",
    position: { x: 0, y: 0 },
    data: { keys: [{ id: "k1", name: "password" }] },
  },
];
const workflow = {
  id: "w1",
  name: "Test",
  status: "draft",
  nodes: [],
  edges: [],
  run_count: 2,
};
beforeEach(() => {
  vi.clearAllMocks();
  state.canvas = {};
  vi.mocked(getWorkflow).mockResolvedValue(workflow);
  vi.mocked(saveWorkflow).mockResolvedValue({});
  vi.mocked(updateWorkflowStatus).mockResolvedValue({});
  useWorkflowStore.getState().clearSecretValues();
  useWorkflowStore.getState().clearEnvValues();
});
async function load() {
  render(<WorkflowDetailPage />);
  await screen.findByTestId("canvas");
}
describe("workflow detail execution", () => {
  it("keeps a failed load on screen and retries without redirecting or showing a canvas", async () => {
    vi.mocked(getWorkflow).mockRejectedValueOnce(
      new Error("Network unavailable")
    );
    render(<WorkflowDetailPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Network unavailable"
    );
    expect(screen.queryByTestId("canvas")).toBeNull();
    expect(state.push).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByTestId("canvas");
    expect(getWorkflow).toHaveBeenCalledTimes(2);
  });
  it("opens the list run action for review without automatically deploying", async () => {
    await load();
    expect(screen.getByRole("status")).toHaveTextContent("select Run");
    expect(runWorkflow).not.toHaveBeenCalled();
  });
  it("saves the current graph before publish and sends runtime secrets from that graph", async () => {
    vi.mocked(runWorkflow).mockResolvedValue({
      status: "completed",
      logs: ["Applied secret"],
      run_id: "r1",
      message: "",
    });
    useWorkflowStore.getState().setSecretValue("node-1", "k1", "runtime-value");
    await load();
    await act(() => state.canvas.onRun(graph, []));
    expect(saveWorkflow).toHaveBeenCalledWith("w1", graph, []);
    expect(vi.mocked(saveWorkflow).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(updateWorkflowStatus).mock.invocationCallOrder[0]
    );
    expect(
      vi.mocked(updateWorkflowStatus).mock.invocationCallOrder[0]
    ).toBeLessThan(vi.mocked(runWorkflow).mock.invocationCallOrder[0]);
    expect(runWorkflow).toHaveBeenCalledWith("w1", {
      secrets: { "node-1": { password: "runtime-value" } },
      envVars: {},
    });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "Workflow execution completed"
    );
    expect(state.canvas.executionLogs).toEqual(["Applied secret"]);
  });
  it("does not publish or run when the save fails", async () => {
    vi.mocked(saveWorkflow).mockRejectedValue(new Error("Save denied"));
    await load();
    await act(async () => {
      await expect(state.canvas.onRun(graph, [])).rejects.toThrow(
        "Save denied"
      );
    });
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
    expect(runWorkflow).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("preserves failure logs and rejects a failed response without a success toast", async () => {
    vi.mocked(runWorkflow).mockResolvedValue({
      status: "failed",
      logs: ["Cluster unreachable"],
      run_id: "r1",
      message: "",
    });
    await load();
    await act(async () => {
      await expect(state.canvas.onRun(graph, [])).rejects.toThrow(
        "execution failed"
      );
    });
    expect(screen.getByRole("status")).toHaveTextContent("failed");
    expect(state.canvas.executionLogs).toEqual(["Cluster unreachable"]);
    expect(state.canvas.showLogs).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
  it("shows unknown status and lets Canvas own the notification after a lost response", async () => {
    vi.mocked(runWorkflow).mockRejectedValue(new Error("Cluster offline"));
    await load();
    await act(async () => {
      await expect(state.canvas.onRun(graph, [])).rejects.toThrow(
        "Cluster offline"
      );
    });
    expect(screen.getByRole("status")).toHaveTextContent("unknown");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
  it.each(["running", "pending", "unknown"])(
    "never calls %s execution completed",
    async status => {
      vi.mocked(runWorkflow).mockResolvedValue({
        status,
        logs: [],
        run_id: "r1",
        message: "",
      });
      await load();
      await act(() => state.canvas.onRun(graph, []));
      expect(toast.success).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent(status);
      if (status === "unknown") expect(toast.warning).toHaveBeenCalledOnce();
      else expect(toast.info).toHaveBeenCalledOnce();
    }
  );
  it("does not run if publishing the saved draft fails", async () => {
    vi.mocked(updateWorkflowStatus).mockRejectedValue(
      new Error("Publish denied")
    );
    await load();
    await act(async () => {
      await expect(state.canvas.onRun(graph, [])).rejects.toThrow(
        "Publish denied"
      );
    });
    expect(saveWorkflow).toHaveBeenCalledOnce();
    expect(runWorkflow).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("propagates expired-session save errors without duplicating the interceptor toast", async () => {
    const error = Object.assign(new Error("Session expired"), {
      response: { status: 401 },
    });
    vi.mocked(saveWorkflow).mockRejectedValue(error);
    await load();
    await act(async () => {
      await expect(state.canvas.onSave(graph, [])).rejects.toThrow(
        "Session expired"
      );
    });
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("does not claim completion when a response omits the run identifier", async () => {
    vi.mocked(runWorkflow).mockResolvedValue({
      status: "completed",
      logs: [],
      run_id: "",
      message: "",
    });
    await load();
    await act(() => state.canvas.onRun(graph, []));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("unknown");
  });
});
