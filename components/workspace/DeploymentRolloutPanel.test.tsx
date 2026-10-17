import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeploymentRolloutPanel } from "./DeploymentRolloutPanel";
import {
  getDeploymentRollout,
  type RolloutEvidence,
} from "@/lib/services/rollout";
import type { EvidenceSelection } from "@/lib/services/agent-evidence";
vi.mock("@/lib/services/rollout", () => ({ getDeploymentRollout: vi.fn() }));
const selection: EvidenceSelection = {
  workspaceId: "1".repeat(24),
  registrationId: "2".repeat(24),
  environmentId: "3".repeat(24),
  namespace: "apps",
  resourceId: "a".repeat(64),
  resource: {
    group: "apps",
    version: "v1",
    resource: "deployments",
    name: "checkout",
    uid: "current-uid",
  },
};
const result = {
  receivedAt: new Date().toISOString(),
  assessment: {
    state: "unknown",
    reasons: ["coverage_unavailable"],
    scaledToZero: false,
  },
  availability: "unavailable",
  deployment: {},
  replicaSets: [],
} as RolloutEvidence;
beforeEach(() => vi.clearAllMocks());
it("waits for manual selection, aborts close and cannot restore delayed evidence", async () => {
  let finish!: (value: RolloutEvidence) => void;
  vi.mocked(getDeploymentRollout).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  render(
    <DeploymentRolloutPanel selection={selection} refreshAccess={vi.fn()} />
  );
  expect(getDeploymentRollout).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Show rollout evidence" })
  );
  await waitFor(() => expect(getDeploymentRollout).toHaveBeenCalledTimes(1));
  const signal = vi.mocked(getDeploymentRollout).mock.calls[0][1];
  fireEvent.click(
    screen.getByRole("button", { name: "Close rollout evidence" })
  );
  expect(signal.aborted).toBe(true);
  finish(result);
  expect(screen.queryByText(/Controller rollout:/)).not.toBeInTheDocument();
});
it("shows unknown explicitly and clears prior facts on grant rejection or UID change", async () => {
  vi.mocked(getDeploymentRollout)
    .mockResolvedValueOnce(result)
    .mockRejectedValueOnce({ response: { status: 404 } });
  const view = render(
    <DeploymentRolloutPanel selection={selection} refreshAccess={vi.fn()} />
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Show rollout evidence" })
  );
  await screen.findByText(
    /Required current controller evidence is unavailable/
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Refresh rollout evidence" })
  );
  await screen.findByRole("alert");
  expect(screen.queryByText(/Snapshot received/)).not.toBeInTheDocument();
  view.rerender(
    <DeploymentRolloutPanel
      key="new-uid"
      selection={{
        ...selection,
        resource: { ...selection.resource, uid: "new-uid" },
      }}
      refreshAccess={vi.fn()}
    />
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(getDeploymentRollout).toHaveBeenCalledTimes(2);
});
