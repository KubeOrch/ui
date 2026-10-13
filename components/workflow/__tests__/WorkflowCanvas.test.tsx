import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkflowCanvas from "../WorkflowCanvas";
import { toast } from "sonner";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";
vi.mock("@/lib/runtime-capabilities", () => ({
  useLegacySurfaceAvailability: vi.fn(() => ({
    available: true,
    message: undefined,
  })),
}));
vi.mock("reactflow/dist/style.css", () => ({}));
vi.mock("reactflow", () => ({
  default: ({ children }: any) => <div>{children}</div>,
  ReactFlowProvider: ({ children }: any) => <div>{children}</div>,
  useNodesState: () => {
    const [nodes, setNodes] = React.useState<any[]>([]);
    return [nodes, setNodes, vi.fn()];
  },
  useEdgesState: () => {
    const [edges, setEdges] = React.useState<any[]>([]);
    return [edges, setEdges, vi.fn()];
  },
  Controls: () => null,
  Background: () => null,
  BackgroundVariant: { Dots: "dots" },
  addEdge: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("../DeploymentNode", () => ({ default: () => null }));
vi.mock("../ServiceNode", () => ({ default: () => null }));
vi.mock("../IngressNode", () => ({ default: () => null }));
vi.mock("../ConfigMapNode", () => ({ default: () => null }));
vi.mock("../SecretNode", () => ({ default: () => null }));
vi.mock("../PersistentVolumeClaimNode", () => ({ default: () => null }));
vi.mock("../StatefulSetNode", () => ({ default: () => null }));
vi.mock("../GenericPluginNode", () => ({ default: () => null }));
vi.mock("../JobNode", () => ({ default: () => null }));
vi.mock("../CronJobNode", () => ({ default: () => null }));
vi.mock("../DaemonSetNode", () => ({ default: () => null }));
vi.mock("../HPANode", () => ({ default: () => null }));
vi.mock("../NetworkPolicyNode", () => ({ default: () => null }));
vi.mock("../NodeSettingsPanel", () => ({ default: () => null }));
vi.mock("../WorkflowSettingsPanel", () => ({
  default: ({ onImport }: any) => (
    <button disabled={!onImport}>Import workflow</button>
  ),
}));
vi.mock("../CommandPalette", () => ({ default: () => null }));
vi.mock("../MiniLogsPanel", () => ({ MiniLogsPanel: () => null }));
vi.mock("../ImportDialog", () => ({ ImportDialog: () => null }));
const nodes = [
  {
    id: "n1",
    type: "configmap",
    position: { x: 0, y: 0 },
    data: { name: "config", data: {} },
  },
];
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow");
  vi.mocked(useLegacySurfaceAvailability).mockReturnValue({
    available: true,
    message: undefined,
  });
});
describe("WorkflowCanvas real execution", () => {
  it("disables hosted run before invoking the executor", () => {
    vi.mocked(useLegacySurfaceAvailability).mockReturnValue({
      available: false,
      message: "Unavailable in hosted mode",
    });
    const onRun = vi.fn();
    render(<WorkflowCanvas initialNodes={nodes} onRun={onRun} />);
    const run = screen.getByRole("button", { name: "Run" });
    expect(run).toBeDisabled();
    fireEvent.click(run);
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Unavailable in hosted mode"
    );
  });
  it("disables execution when no executor is supplied", async () => {
    render(<WorkflowCanvas initialNodes={nodes} />);
    const runButton = screen.getByRole("button", { name: "Run" });
    expect(runButton).toBeDisabled();
    fireEvent.click(runButton);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("passes the current graph to executor and reports a rejection once", async () => {
    const onRun = vi.fn().mockRejectedValue(new Error("Cluster unavailable"));
    render(<WorkflowCanvas initialNodes={nodes} onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith("Cluster unavailable")
    );
    expect(onRun).toHaveBeenCalledWith(nodes, []);
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
  });
  it("supports rerunning published workflows", async () => {
    const onRun = vi.fn().mockResolvedValue(undefined);
    render(
      <WorkflowCanvas
        workflow={{ status: "published" } as any}
        editable={false}
        initialNodes={nodes}
        onRun={onRun}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(onRun).toHaveBeenCalledOnce());
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("does not duplicate the API interceptor authentication toast", async () => {
    const onRun = vi.fn().mockRejectedValue({ response: { status: 401 } });
    render(<WorkflowCanvas initialNodes={nodes} onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(onRun).toHaveBeenCalledOnce());
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("disables the run button while execution is pending", async () => {
    let finish!: () => void;
    const onRun = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    render(<WorkflowCanvas initialNodes={nodes} onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("button", { name: "Running..." })).toBeDisabled();
    finish();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Run" })).toBeEnabled()
    );
  });
});

it("preserves Community import even for a legacy JSON zero workspace ID", async () => {
  render(
    <WorkflowCanvas
      workflow={
        {
          id: "legacy",
          status: "draft",
          workspace_id: "000000000000000000000000",
        } as any
      }
      initialNodes={nodes}
      openSettings
    />
  );
  expect(
    await screen.findByRole("button", { name: "Import workflow" })
  ).toBeEnabled();
});

it("disables legacy import for an explicit workspace definition", async () => {
  window.history.replaceState(
    {},
    "",
    "/dashboard/workflow/scoped?workspaceId=workspace-a"
  );
  render(
    <WorkflowCanvas
      workflow={
        { id: "scoped", status: "draft", workspace_id: "workspace-a" } as any
      }
      initialNodes={nodes}
      openSettings
    />
  );
  expect(
    await screen.findByRole("button", { name: "Import workflow" })
  ).toBeDisabled();
});
