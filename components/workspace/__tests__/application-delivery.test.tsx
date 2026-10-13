import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationDeliveryView } from "../ApplicationDeliveryView";
import type { Application } from "@/lib/types/platform";
import type {
  ApplicationCostResponse,
  CostIntegration,
} from "@/lib/types/application-delivery";
import * as delivery from "@/lib/services/application-delivery";
vi.mock("reactflow/dist/style.css", () => ({}));

vi.mock("@/lib/services/application-delivery", () => ({
  exportApplicationManifests: vi.fn(),
  downloadApplicationManifests: vi.fn(),
  listCostIntegrations: vi.fn(),
  getApplicationCosts: vi.fn(),
}));
vi.mock("reactflow", () => ({
  default: ({ nodes, nodeTypes }: any) => (
    <div>
      {nodes.map((node: any) => {
        const Component = nodeTypes[node.type];
        return (
          <div data-testid={`node-${node.id}`} key={node.id}>
            <Component data={node.data} />
          </div>
        );
      })}
    </div>
  ),
  Background: () => null,
  Handle: () => null,
  Position: { Top: "top", Bottom: "bottom" },
  BackgroundVariant: { Dots: "dots" },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: any) => (
    <select value={value} onChange={event => onValueChange(event.target.value)}>
      {children}
    </select>
  ),
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ children, value }: any) => (
    <option value={value}>{children}</option>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
const app = (workspaceId = "workspace", id = "app"): Application => ({
  id,
  workspaceId,
  environmentId: "env",
  name: "Checkout",
  status: "draft",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-02",
  desiredState: {
    nodes: [
      {
        id: "api/long node",
        type: "deployment",
        data: { templateValues: { Name: "api", Image: "nginx:stable" } },
      },
      {
        id: "idle",
        type: "deployment",
        data: { templateValues: { Name: "idle", Image: "nginx:stable" } },
      },
      {
        id: "unknown-node",
        type: "service",
        data: { templateValues: { Name: "svc", TargetApp: "api" } },
      },
    ],
    edges: [],
  },
});
const integration = (
  id = "cost",
  workspaceId = "workspace"
): CostIntegration => ({
  id,
  workspaceId,
  name: `OpenCost ${id}`,
  provider: "opencost",
  status: "healthy",
  credentialConfigured: true,
  capabilities: ["cost.allocation"],
});
function response(application = app()): ApplicationCostResponse {
  const window = { start: "2026-10-11T12:00:00Z", end: "2026-10-12T12:00:00Z" };
  return {
    workspaceId: application.workspaceId,
    applicationId: application.id,
    environmentId: application.environmentId,
    integrationId: "cost",
    unmappedComponentCount: 1,
    costs: {
      status: "available",
      currency: "USD",
      source: {
        provider: "opencost",
        version: "v1.119.0",
        queryPath: "/allocation/compute",
        retrievedAt: window.end,
        queryWindow: window,
        queryParameters: {},
        attributionDimensions: ["application", "environment", "component"],
      },
      items: [],
      summary: {
        status: "available",
        totalCost: 20,
        allocationCount: 2,
        currency: "USD",
        efficiency: { status: "available", totalEfficiency: 0.5 },
      },
      sevenDay: {
        status: "available",
        change: 10,
        changePercent: 100,
        currentCost: 20,
        previousCost: 10,
        currency: "USD",
        currentWindow: window,
        previousWindow: {
          start: "2026-10-04T12:00:00Z",
          end: "2026-10-05T12:00:00Z",
        },
      },
    },
    components: [
      {
        nodeId: "api/long node",
        componentLabel: "api-long-node-server-hash",
        status: "available",
        cost: 20,
      },
      { nodeId: "idle", componentLabel: "idle", status: "available", cost: 0 },
      {
        nodeId: "unknown-node",
        componentLabel: "unknown-node",
        status: "unknown",
      },
    ],
  };
}
function mount(application = app(), scope = "user:workspace") {
  return render(
    <ApplicationDeliveryView
      key={`${scope}:${application.id}`}
      application={application}
      scope={scope}
    />
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(delivery.listCostIntegrations).mockResolvedValue([integration()]);
  vi.mocked(delivery.getApplicationCosts).mockResolvedValue(response());
});
describe("managed application export and observed costs", () => {
  it("keeps diagnostic actions available without requesting denied cost integrations", () => {
    render(
      <ApplicationDeliveryView
        application={app()}
        scope="user:workspace"
        costAccess={false}
      />
    );
    expect(
      screen.getByText(
        "Observed costs are unavailable under the current environment and namespace grants."
      )
    ).toBeInTheDocument();
    expect(delivery.listCostIntegrations).not.toHaveBeenCalled();
    expect(delivery.getApplicationCosts).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Diagnose application" })
    ).toBeEnabled();
  });
  it("immediately hides loaded costs when grants become restricted", async () => {
    const view = render(
      <ApplicationDeliveryView application={app()} scope="user:workspace" />
    );
    await screen.findByText("Observed total: USD 20.00");
    vi.mocked(delivery.listCostIntegrations).mockClear();
    vi.mocked(delivery.getApplicationCosts).mockClear();
    view.rerender(
      <ApplicationDeliveryView
        application={app()}
        scope="user:workspace"
        costAccess={false}
      />
    );
    expect(
      screen.queryByText("Observed total: USD 20.00")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("USD 20.00")).not.toBeInTheDocument();
    expect(delivery.listCostIntegrations).not.toHaveBeenCalled();
    expect(delivery.getApplicationCosts).not.toHaveBeenCalled();
  });
  it("shows summary, source window, efficiency and delta plus zero and unknown node costs", async () => {
    mount();
    await screen.findByText("Observed total: USD 20.00");
    expect(screen.getByText("Efficiency: 50.0%")).toBeInTheDocument();
    expect(
      screen.getByText("Seven-day change: USD 10.00 (100.0%)")
    ).toBeInTheDocument();
    expect(screen.getByText("Provider: opencost v1.119.0")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("node-api/long node")).getByText(
        "Component: api-long-node-server-hash"
      )
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("node-idle")).getByText("Observed: USD 0.00")
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("node-unknown-node")).getByText(
        "Observed: unknown"
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Estimated cost: unavailable/)).toBeInTheDocument();
    expect(delivery.getApplicationCosts).toHaveBeenCalledWith(
      "workspace",
      "app",
      "cost",
      expect.objectContaining({
        start: expect.any(String),
        end: expect.any(String),
      })
    );
  });
  it("downloads real server-generated managed YAML on export", async () => {
    const exported = {
      workspaceId: "workspace",
      applicationId: "app",
      environmentId: "env",
      revision: "r-saved",
      components: [{ nodeId: "api/long node", componentLabel: "server-label" }],
      manifests: [{ kind: "Deployment" }],
      yaml: "kind: Deployment\nmetadata:\n  labels:\n    kubeorch.io/application-id: app\n",
    };
    vi.mocked(delivery.exportApplicationManifests).mockResolvedValue(exported);
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Export managed YAML" })
    );
    await screen.findByText("Exported revision: r-saved");
    expect(delivery.exportApplicationManifests).toHaveBeenCalledWith(
      "workspace",
      "app"
    );
    expect(delivery.downloadApplicationManifests).toHaveBeenCalledWith(
      exported
    );
  });
  it("rejects manifest scope mismatches without download", async () => {
    vi.mocked(delivery.exportApplicationManifests).mockResolvedValue({
      workspaceId: "other",
      applicationId: "app",
      environmentId: "env",
      revision: "r-foreign",
      components: [],
      manifests: [],
      yaml: "foreign",
    });
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Export managed YAML" })
    );
    await screen.findByText(
      "Manifest response does not match the active application."
    );
    expect(delivery.downloadApplicationManifests).not.toHaveBeenCalled();
  });
  it.each(["unavailable", "unmapped", "unauthorized"] as const)(
    "keeps %s cost data distinct from zero",
    async status => {
      const result = response();
      result.costs.status = status;
      result.costs.summary.totalCost = 0;
      result.components = result.components.map(item => ({
        ...item,
        status,
        cost: undefined,
      }));
      vi.mocked(delivery.getApplicationCosts).mockResolvedValue(result);
      mount();
      await screen.findByText("Observed total: Unavailable");
      expect(screen.queryByText("Observed: USD 0.00")).not.toBeInTheDocument();
      expect(screen.getByText(status)).toBeInTheDocument();
    }
  );
  it("marks stale observed amounts explicitly", async () => {
    const result = response();
    result.costs.status = "stale";
    result.components[0].status = "stale";
    result.costs.sevenDay!.status = "stale";
    vi.mocked(delivery.getApplicationCosts).mockResolvedValue(result);
    mount();
    await screen.findByText("Observed: USD 20.00 (stale)");
    expect(screen.getByText(/Provider data is stale/)).toBeInTheDocument();
    expect(
      screen.getByText("Seven-day change: Unavailable (stale)")
    ).toBeInTheDocument();
  });
  it("reports provider authorization errors and supports retry", async () => {
    vi.mocked(delivery.getApplicationCosts).mockRejectedValue(
      new Error("OpenCost authorization failed")
    );
    mount();
    await screen.findByRole("alert");
    expect(
      screen.getByText("OpenCost authorization failed")
    ).toBeInTheDocument();
    vi.mocked(delivery.getApplicationCosts).mockResolvedValue(response());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Observed total: USD 20.00");
  });
  it("selects only workspace/environment-compatible configured providers", async () => {
    vi.mocked(delivery.listCostIntegrations).mockResolvedValue([
      integration("foreign", "other"),
      {
        ...integration("elsewhere"),
        environmentId: "another-env",
        transport: "agent",
      },
      { ...integration("unconfigured"), credentialConfigured: false },
      integration(),
      integration("second"),
    ]);
    mount();
    await screen.findByText("Observed total: USD 20.00");
    expect(
      screen.queryByRole("option", { name: /foreign|elsewhere|unconfigured/ })
    ).not.toBeInTheDocument();
    vi.mocked(delivery.getApplicationCosts).mockImplementation(
      async (_, __, id) => ({ ...response(), integrationId: id })
    );
    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "second" },
    });
    await waitFor(() =>
      expect(delivery.getApplicationCosts).toHaveBeenLastCalledWith(
        "workspace",
        "app",
        "second",
        expect.any(Object)
      )
    );
    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "168" },
    });
    await waitFor(() => {
      const window = vi.mocked(delivery.getApplicationCosts).mock.lastCall![3];
      expect(
        new Date(window.end).getTime() - new Date(window.start).getTime()
      ).toBe(7 * 86400000);
    });
  });
  it("rechecks the same disconnected connection after its Agent recovers", async () => {
    vi.mocked(delivery.listCostIntegrations).mockResolvedValue([
      { ...integration(), status: "disconnected", capabilities: [] },
    ]);
    vi.mocked(delivery.getApplicationCosts)
      .mockRejectedValueOnce(new Error("Agent temporarily unavailable"))
      .mockResolvedValue(response());
    mount();
    await screen.findByText("Agent temporarily unavailable");
    expect(
      screen.getByRole("option", {
        name: "OpenCost cost (last check: disconnected)",
      })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh costs" }));
    await screen.findByText("Observed total: USD 20.00");
    expect(delivery.listCostIntegrations).toHaveBeenCalledTimes(1);
    expect(delivery.getApplicationCosts).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(delivery.getApplicationCosts).mock.calls)
      expect(call[2]).toBe("cost");
  });
  it("clears old tenant costs and ignores delayed cost/export responses", async () => {
    let oldCost!: (value: ApplicationCostResponse) => void;
    let oldExport!: (value: any) => void;
    vi.mocked(delivery.getApplicationCosts).mockReturnValue(
      new Promise(resolve => {
        oldCost = resolve;
      })
    );
    vi.mocked(delivery.exportApplicationManifests).mockReturnValue(
      new Promise(resolve => {
        oldExport = resolve;
      })
    );
    const view = mount();
    await waitFor(() =>
      expect(delivery.getApplicationCosts).toHaveBeenCalled()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Export managed YAML" })
    );
    vi.mocked(delivery.listCostIntegrations).mockResolvedValue([]);
    const next = app("next-tenant", "next-app");
    view.rerender(
      <ApplicationDeliveryView
        key="next-user:next-tenant:next-app"
        application={next}
        scope="next-user:next-tenant"
      />
    );
    await screen.findByText(/No configured OpenCost/);
    await act(async () => {
      oldCost(response());
      oldExport({
        workspaceId: "workspace",
        applicationId: "app",
        environmentId: "env",
        revision: "r-old",
        components: [],
        manifests: [],
        yaml: "old",
      });
    });
    expect(
      screen.queryByText("Observed total: USD 20.00")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Component: api-long-node-server-hash")
    ).not.toBeInTheDocument();
    expect(delivery.downloadApplicationManifests).not.toHaveBeenCalled();
  });
  it("does not restore old application costs after an app switch", async () => {
    let oldCost!: (value: ApplicationCostResponse) => void;
    vi.mocked(delivery.getApplicationCosts).mockReturnValueOnce(
      new Promise(resolve => {
        oldCost = resolve;
      })
    );
    const view = mount();
    await waitFor(() =>
      expect(delivery.getApplicationCosts).toHaveBeenCalled()
    );
    const next = app("workspace", "app2");
    const nextResult = response(next);
    nextResult.costs.summary.totalCost = 7;
    vi.mocked(delivery.getApplicationCosts).mockResolvedValue(nextResult);
    view.rerender(
      <ApplicationDeliveryView
        key="user:workspace:app2"
        application={next}
        scope="user:workspace"
      />
    );
    await screen.findByText("Observed total: USD 7.00");
    await act(async () => oldCost(response()));
    expect(
      screen.queryByText("Observed total: USD 20.00")
    ).not.toBeInTheDocument();
  });
  it("disables export for arbitrary legacy desired state and explains missing canvas", async () => {
    const application = app();
    application.desiredState = { image: "legacy" };
    mount(application);
    expect(
      screen.getByRole("button", { name: "Export managed YAML" })
    ).toBeDisabled();
    expect(
      screen.getByText(/No saved application canvas nodes/)
    ).toBeInTheDocument();
  });
  it("enables a new export immediately when the same mounted view changes application during export", async () => {
    let resolveOld!: (value: any) => void;
    vi.mocked(delivery.exportApplicationManifests).mockReturnValueOnce(
      new Promise(resolve => {
        resolveOld = resolve;
      })
    );
    const view = render(
      <ApplicationDeliveryView application={app()} scope="user:workspace" />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Export managed YAML" })
    );
    expect(
      screen.getByRole("button", { name: "Generating manifests..." })
    ).toBeDisabled();
    const next = app("workspace", "new-app");
    vi.mocked(delivery.getApplicationCosts).mockResolvedValue(response(next));
    vi.mocked(delivery.exportApplicationManifests).mockResolvedValue({
      workspaceId: "workspace",
      applicationId: "new-app",
      environmentId: "env",
      revision: "r-new",
      components: [],
      manifests: [],
      yaml: "new-app",
    });
    view.rerender(
      <ApplicationDeliveryView application={next} scope="user:workspace" />
    );
    expect(
      screen.getByRole("button", { name: "Export managed YAML" })
    ).toBeEnabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Export managed YAML" })
    );
    await screen.findByText("Exported revision: r-new");
    await act(async () =>
      resolveOld({
        workspaceId: "workspace",
        applicationId: "app",
        environmentId: "env",
        revision: "r-old",
        components: [],
        manifests: [],
        yaml: "old-app",
      })
    );
    expect(delivery.downloadApplicationManifests).toHaveBeenCalledOnce();
    expect(delivery.downloadApplicationManifests).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "new-app" })
    );
    expect(
      screen.queryByText("Exported revision: r-old")
    ).not.toBeInTheDocument();
  });
});
