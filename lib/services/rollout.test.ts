import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import api from "@/lib/api";
import { getDeploymentRollout, parseRolloutEvidence } from "./rollout";
import type { EvidenceSelection } from "./agent-evidence";
const auth = vi.hoisted(() => ({ epoch: 0 }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: {
    getState: () => ({
      isAuthenticated: true,
      token: "private-fixture-session",
      user: { id: "account" },
    }),
  },
}));
vi.mock("@/lib/workflow-identity", () => ({
  workflowSessionIdentity: () => `account:${auth.epoch}`,
}));
export const rolloutSelection: EvidenceSelection = {
  workspaceId: "1".repeat(24),
  registrationId: "2".repeat(24),
  environmentId: "3".repeat(24),
  namespace: "apps",
  resourceId:
    "5095e048ba4671080d78cec8d5b06b92fd16618ea243502ae197f7e5d76b5c9f",
  resource: {
    group: "apps",
    version: "v1",
    resource: "deployments",
    name: "checkout",
    uid: "deployment-uid",
  },
};
export function rolloutPage() {
  const now = new Date().toISOString();
  return {
    schemaVersion: "kubeorch.rollout.v1",
    source: { ...rolloutSelection, sessionId: "4".repeat(24) },
    receivedAt: now,
    snapshotRevision: 3,
    availability: "available",
    coverage: {
      schemaVersion: "kubeorch.rollout-coverage.v1",
      complete: true,
      resources: [
        { group: "apps", version: "v1", resource: "deployments" },
        { group: "apps", version: "v1", resource: "replicasets" },
      ],
    },
    assessment: {
      state: "complete",
      reasons: ["rollout_complete"],
      scaledToZero: false,
    },
    deployment: {
      resourceId: rolloutSelection.resourceId,
      name: "checkout",
      uid: "deployment-uid",
      observedAt: now,
      facts: {
        schemaVersion: "kubeorch.rollout-object.v1",
        kind: "Deployment",
        generation: 2,
        observedGeneration: 2,
        revision: 2,
        desiredReplicas: 1,
        replicas: 1,
        readyReplicas: 1,
        availableReplicas: 1,
        updatedReplicas: 1,
        unavailableReplicas: 0,
        paused: false,
        deleting: false,
        conditions: [
          {
            type: "Progressing",
            status: "True",
            reasonCode: "NewReplicaSetAvailable",
          },
          {
            type: "Available",
            status: "True",
            reasonCode: "MinimumReplicasAvailable",
          },
        ],
      },
    },
    replicaSets: [
      {
        resourceId:
          "86a4371836c0159a52fd7a63cf79d2251ec2a7d790c7cf28cb201d8f2e07d714",
        name: "checkout-rev2",
        uid: "set-uid",
        observedAt: now,
        facts: {
          schemaVersion: "kubeorch.rollout-object.v1",
          kind: "ReplicaSet",
          generation: 2,
          observedGeneration: 2,
          revision: 2,
          desiredReplicas: 1,
          replicas: 1,
          readyReplicas: 1,
          availableReplicas: 1,
          deleting: false,
          conditions: [],
          controllerOwner: {
            kind: "Deployment",
            name: "checkout",
            uid: "deployment-uid",
          },
        },
      },
    ],
    currentReplicaSetUid: "set-uid",
    boundaries: [
      "read_only",
      "controller_report_only",
      "no_application_or_release_equivalence",
    ],
  };
}
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.clearAllMocks();
  auth.epoch = 0;
  window.history.replaceState(
    {},
    "",
    `/dashboard/inventory?workspaceId=${rolloutSelection.workspaceId}`
  );
});
afterEach(() => vi.unstubAllGlobals());
it("admits coherent current controller completion and keeps missing legacy facts unknown", async () => {
  expect(
    (await parseRolloutEvidence(rolloutPage(), rolloutSelection)).assessment
      .state
  ).toBe("complete");
  const value = rolloutPage();
  const legacy = value as unknown as Record<string, unknown>;
  delete legacy.coverage;
  delete legacy.currentReplicaSetUid;
  delete (legacy.deployment as Record<string, unknown>).facts;
  legacy.replicaSets = [];
  legacy.availability = "unavailable";
  legacy.assessment = {
    state: "unknown",
    reasons: ["coverage_unavailable"],
    scaledToZero: false,
  };
  expect(
    (await parseRolloutEvidence(legacy, rolloutSelection)).assessment.state
  ).toBe("unknown");
});
it.each([
  [
    "raw message",
    (v: ReturnType<typeof rolloutPage>) =>
      Object.assign(v.deployment.facts, {
        message: "PRIVATE_ROLLOUT_PASSWORD",
      }),
  ],
  [
    "old UID",
    (v: ReturnType<typeof rolloutPage>) => {
      v.source.resource = { ...v.source.resource, uid: "old-uid" };
    },
  ],
  [
    "foreign namespace",
    (v: ReturnType<typeof rolloutPage>) => {
      v.source.namespace = "foreign";
    },
  ],
  [
    "stale receipt",
    (v: ReturnType<typeof rolloutPage>) => {
      v.receivedAt = new Date(Date.now() - 121000).toISOString();
    },
  ],
  [
    "stale child",
    (v: ReturnType<typeof rolloutPage>) => {
      v.replicaSets[0].observedAt = new Date(Date.now() - 121000).toISOString();
    },
  ],
  [
    "impossible date",
    (v: ReturnType<typeof rolloutPage>) => {
      v.receivedAt = "2026-02-31T00:00:00Z";
    },
  ],
  [
    "future snapshot",
    (v: ReturnType<typeof rolloutPage>) => {
      v.receivedAt = new Date(Date.now() + 6000).toISOString();
    },
  ],
  [
    "foreign owner",
    (v: ReturnType<typeof rolloutPage>) => {
      v.replicaSets[0].facts.controllerOwner.uid = "foreign-uid";
    },
  ],
  [
    "generation lag",
    (v: ReturnType<typeof rolloutPage>) => {
      v.deployment.facts.observedGeneration = 1;
    },
  ],
  [
    "counts without conditions",
    (v: ReturnType<typeof rolloutPage>) => {
      v.deployment.facts.conditions = [];
    },
  ],
  [
    "missing current revision",
    (v: ReturnType<typeof rolloutPage>) => {
      v.replicaSets[0].facts.revision = 1;
    },
  ],
  [
    "unready replica",
    (v: ReturnType<typeof rolloutPage>) => {
      v.deployment.facts.readyReplicas = 0;
    },
  ],
  [
    "repeated ReplicaSet",
    (v: ReturnType<typeof rolloutPage>) => {
      v.replicaSets.push(v.replicaSets[0]);
    },
  ],
  [
    "over budget",
    (v: ReturnType<typeof rolloutPage>) => {
      v.replicaSets = Array.from({ length: 33 }, () => v.replicaSets[0]);
    },
  ],
] as const)("refuses %s before rendering evidence", async (_, mutate) => {
  const value = structuredClone(rolloutPage());
  mutate(value);
  await expect(parseRolloutEvidence(value, rolloutSelection)).rejects.toThrow();
});
it("rejects contradictory reasons, missing old revisions, child hash changes and invalid DNS labels", async () => {
  const contradictory = rolloutPage();
  contradictory.assessment.reasons = ["progress_deadline_exceeded"];
  await expect(
    parseRolloutEvidence(contradictory, rolloutSelection)
  ).rejects.toThrow();
  const unknown = rolloutPage();
  unknown.assessment.state = "unknown";
  unknown.availability = "unavailable";
  await expect(
    parseRolloutEvidence(unknown, rolloutSelection)
  ).rejects.toThrow();
  const missing = rolloutPage();
  const old = structuredClone(missing.replicaSets[0]);
  old.uid = "old-set";
  old.resourceId = "c".repeat(64);
  Object.assign(old.facts, {
    revision: undefined,
    desiredReplicas: 0,
    replicas: 0,
    readyReplicas: 0,
    availableReplicas: 0,
  });
  missing.replicaSets.push(old);
  await expect(
    parseRolloutEvidence(missing, rolloutSelection)
  ).rejects.toThrow();
  const changed = rolloutPage();
  changed.replicaSets[0].name = "changed-name";
  await expect(
    parseRolloutEvidence(changed, rolloutSelection)
  ).rejects.toThrow();
  const invalid = rolloutPage();
  invalid.replicaSets[0].name = "checkout..bad";
  await expect(
    parseRolloutEvidence(invalid, rolloutSelection)
  ).rejects.toThrow();
});
it("keeps raw JSON admission and rejects a delayed reply after account epoch change", async () => {
  vi.mocked(api.get).mockResolvedValueOnce({
    data: JSON.stringify(rolloutPage()),
  });
  expect(
    (await getDeploymentRollout(rolloutSelection, new AbortController().signal))
      .assessment.state
  ).toBe("complete");
  vi.mocked(api.get).mockResolvedValueOnce({
    data: JSON.stringify(rolloutPage()).replace(
      '"snapshotRevision":3',
      '"snapshotRevision":2,"snapshotRevision":3'
    ),
  });
  await expect(
    getDeploymentRollout(rolloutSelection, new AbortController().signal)
  ).rejects.toThrow();
  let finish!: (value: unknown) => void;
  vi.mocked(api.get).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }) as ReturnType<typeof api.get>
  );
  const request = getDeploymentRollout(
    rolloutSelection,
    new AbortController().signal
  );
  auth.epoch++;
  finish({ data: JSON.stringify(rolloutPage()) });
  await expect(request).rejects.toThrow();
});
