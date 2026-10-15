import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkflowCanvas from "../WorkflowCanvas";
import { toast } from "sonner";
const routing = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => routing,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("reactflow/dist/style.css", () => ({}));
vi.mock("reactflow", () => ({
  default: ({ children, nodes }: any) => (
    <div>
      <pre data-testid="canvas-nodes">{JSON.stringify(nodes)}</pre>
      {children}
    </div>
  ),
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
    <button disabled={!onImport} onClick={onImport}>
      Review Compose imports
    </button>
  ),
}));
vi.mock("../CommandPalette", () => ({
  default: ({ onSelectTemplate }: any) => (
    <div>
      <button
        onClick={() =>
          onSelectTemplate({ name: "deployment", id: "deployment" })
        }
      >
        Add deployment fixture
      </button>
      <button
        onClick={() =>
          onSelectTemplate({ name: "custom", id: "plugin", isPlugin: true })
        }
      >
        Add plugin fixture
      </button>
    </div>
  ),
}));
vi.mock("../MiniLogsPanel", () => ({ MiniLogsPanel: () => null }));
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
});
describe("WorkflowCanvas definition boundary", () => {
  it("keeps execution unavailable for every current definition", () => {
    render(<WorkflowCanvas initialNodes={nodes} />);
    const run = screen.getByRole("button", { name: "Run unavailable" });
    expect(run).toBeDisabled();
    fireEvent.click(run);
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("stamps new built-in nodes with the fixed definition namespace", () => {
    render(
      <WorkflowCanvas
        workflow={
          {
            id: "w",
            workspace_id: "a",
            namespace: "permitted",
            status: "draft",
          } as any
        }
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Add deployment fixture" })
    );
    expect(
      JSON.parse(screen.getByTestId("canvas-nodes").textContent!)[0].data
        .namespace
    ).toBe("permitted");
  });
  it("visibly rejects unsupported plugin insertion without silently saving another node", () => {
    render(
      <WorkflowCanvas
        workflow={
          {
            id: "w",
            workspace_id: "a",
            namespace: "permitted",
            status: "draft",
          } as any
        }
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Add plugin fixture" }));
    expect(screen.getByTestId("canvas-nodes")).toHaveTextContent("[]");
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("cannot be saved")
    );
  });
});

it("routes legacy zero-workspace definitions to explicit workspace imports", async () => {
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
  const button = await screen.findByRole("button", {
    name: "Review Compose imports",
  });
  fireEvent.click(button);
  expect(routing.push).toHaveBeenCalledWith("/dashboard/imports");
});

it("routes a canonical workspace definition to review imports without appending to the workflow", async () => {
  window.history.replaceState(
    {},
    "",
    "/dashboard/workflow/scoped?workspaceId=workspace-a"
  );
  const onNodesChange = vi.fn();
  render(
    <WorkflowCanvas
      workflow={
        { id: "scoped", status: "draft", workspace_id: "workspace-a" } as any
      }
      initialNodes={nodes}
      onNodesChange={onNodesChange}
      openSettings
    />
  );
  const button = await screen.findByRole("button", {
    name: "Review Compose imports",
  });
  onNodesChange.mockClear();
  fireEvent.click(button);
  expect(routing.push).toHaveBeenCalledWith(
    "/dashboard/imports?workspaceId=workspace-a"
  );
  expect(onNodesChange).not.toHaveBeenCalled();
});
