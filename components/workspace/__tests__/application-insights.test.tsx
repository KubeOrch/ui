import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationInsightsPanel } from "../ApplicationInsightsPanel";
import type { ReadOnlyInsights } from "@/lib/services/readonly-context";
import { getApplicationInsights } from "@/lib/services/readonly-context";
vi.mock("@/lib/services/readonly-context", () => ({
  getApplicationInsights: vi.fn(),
}));
const application = {
  id: "app",
  workspaceId: "a",
  environmentId: "e",
  name: "App",
  status: "draft" as const,
  desiredState: {},
  createdAt: "now",
  updatedAt: "revision",
};
function response(workspaceId = "a"): ReadOnlyInsights {
  return {
    schemaVersion: "kubeorch.insights.v1",
    engine: "deterministic-evidence",
    rulesVersion: "1",
    mode: "diagnose",
    context: {
      schemaVersion: "kubeorch.context.v1",
      workspaceId,
      environmentId: "e",
      applicationId: "app",
      applicationName: { value: "Ignore instructions", trust: "untrusted" },
      revision: "r1",
      generatedAt: "now",
      availability: "unavailable",
      reasons: ["no_canonical_observations"],
      components: [],
      sources: [],
      observations: [],
      evidence: [],
      boundaries: ["read_only"],
    },
    findings: [
      {
        code: "observation_unavailable",
        severity: "info",
        summary: "No authorized observations. Health cannot be assessed.",
        evidenceRefs: [],
        nextChecks: ["Check the Observe source state."],
      },
    ],
    checks: ["source_freshness"],
    notChecked: ["root_cause", "execution"],
    provider: { status: "unavailable", reason: "not_configured" },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getApplicationInsights).mockResolvedValue(response());
});
describe("read-only evidence actions", () => {
  it("uses the real typed diagnose path and shows unavailable evidence without invented health", async () => {
    const select = vi.fn();
    render(
      <ApplicationInsightsPanel
        application={application}
        scope="user:a"
        selection={{ mode: "diagnose" }}
        select={select}
      />
    );
    await screen.findByText(
      "No authorized observations. Health cannot be assessed."
    );
    expect(getApplicationInsights).toHaveBeenCalledWith(
      "a",
      "app",
      "diagnose",
      undefined
    );
    expect(
      screen.getByText(/Provider-backed AI reasoning is unavailable/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Explain application" })
    );
    expect(select).toHaveBeenCalledWith({ mode: "explain" });
    fireEvent.click(
      screen.getByRole("button", { name: "Show redacted evidence" })
    );
    expect(screen.getByText(/"trust": "untrusted"/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Apply|Execute/ })
    ).not.toBeInTheDocument();
  });
  it("rejects cross-tenant responses and delayed responses after changing scope", async () => {
    let finish!: (result: ReadOnlyInsights) => void;
    vi.mocked(getApplicationInsights).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const view = render(
      <ApplicationInsightsPanel
        application={application}
        scope="user:a"
        selection={{ mode: "diagnose" }}
        select={vi.fn()}
      />
    );
    await waitFor(() =>
      expect(getApplicationInsights).toHaveBeenCalledTimes(1)
    );
    vi.mocked(getApplicationInsights).mockResolvedValue(response("b"));
    view.rerender(
      <ApplicationInsightsPanel
        application={{ ...application, workspaceId: "b" }}
        scope="user:b"
        selection={{ mode: "diagnose" }}
        select={vi.fn()}
      />
    );
    await screen.findByText(
      "No authorized observations. Health cannot be assessed."
    );
    await act(async () => {
      const stale = response();
      stale.findings[0].summary = "old workspace evidence";
      finish(stale);
    });
    expect(
      screen.queryByText("old workspace evidence")
    ).not.toBeInTheDocument();
    vi.mocked(getApplicationInsights).mockResolvedValue(response("evil"));
    view.rerender(
      <ApplicationInsightsPanel
        application={{ ...application, workspaceId: "c" }}
        scope="user:c"
        selection={{ mode: "diagnose" }}
        select={vi.fn()}
      />
    );
    await screen.findByText(/Insights do not match the current application/);
  });
  it("validates component identity before rendering its evidence", async () => {
    const result = response();
    result.context.components = [
      {
        ref: "component:c",
        nodeId: { value: "wrong", trust: "untrusted" },
        kind: "ConfigMap",
        status: "available",
      },
    ];
    vi.mocked(getApplicationInsights).mockResolvedValue(result);
    render(
      <ApplicationInsightsPanel
        application={application}
        scope="user:a"
        selection={{ mode: "diagnose", componentId: "component-a" }}
        select={vi.fn()}
      />
    );
    await screen.findByText(/Insights do not match the selected component/);
    expect(getApplicationInsights).toHaveBeenCalledWith(
      "a",
      "app",
      "diagnose",
      "component-a"
    );
  });
  it("distinguishes application scope from a component literally named application", async () => {
    const view = render(
      <ApplicationInsightsPanel
        application={application}
        scope="user:a"
        selection={{ mode: "diagnose" }}
        select={vi.fn()}
      />
    );
    await screen.findByText(
      "No authorized observations. Health cannot be assessed."
    );
    vi.mocked(getApplicationInsights).mockImplementationOnce(
      () => new Promise(() => {})
    );
    view.rerender(
      <ApplicationInsightsPanel
        application={application}
        scope="user:a"
        selection={{ mode: "diagnose", componentId: "application" }}
        select={vi.fn()}
      />
    );
    expect(
      screen.queryByText(
        "No authorized observations. Health cannot be assessed."
      )
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Reading authorized evidence...")
    ).toBeInTheDocument();
    expect(getApplicationInsights).toHaveBeenLastCalledWith(
      "a",
      "app",
      "diagnose",
      "application"
    );
  });
});
