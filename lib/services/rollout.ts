import { z } from "zod";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { workflowSessionIdentity } from "@/lib/workflow-identity";
import {
  decodeAgentEvidenceJSON,
  type EvidenceSelection,
} from "./agent-evidence";

const invalid = () =>
  new Error("Current Deployment rollout evidence could not be verified.");
const identity = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^\s\u0000-\u001f\u007f*/\\]+$/);
const name = z
  .string()
  .max(253)
  .regex(/^[a-z0-9](?:[-a-z0-9.]*[a-z0-9])?$/)
  .refine(value =>
    value
      .split(".")
      .every(label => /^[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?$/.test(label))
  );
const id = z.string().regex(/^(?!0{24}$)[0-9a-f]{24}$/);
const resourceId = z.string().regex(/^(?!0{64}$)[0-9a-f]{64}$/);
const count = z.number().int().min(0).max(1e6);
const sequence = z.number().int().min(0).max(9e15);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/)
  .refine(
    value =>
      Number.isFinite(Date.parse(value)) &&
      new Date(Date.parse(value)).toISOString().slice(0, 19) ===
        value.slice(0, 19)
  );
const reasons = [
  "rollout_complete",
  "rollout_progressing",
  "progress_deadline_exceeded",
  "replica_failure",
  "paused",
  "terminating",
  "generation_lag",
  "coverage_unavailable",
  "projection_unavailable",
  "revision_unavailable",
  "replicaset_ambiguous",
  "replicaset_unavailable",
  "replica_mismatch",
  "scaled_to_zero",
] as const;
const conditionReasons = [
  "NewReplicaSetCreated",
  "FoundNewReplicaSet",
  "ReplicaSetUpdated",
  "NewReplicaSetAvailable",
  "ProgressDeadlineExceeded",
  "ReplicaSetCreateError",
  "DeploymentPaused",
  "DeploymentResumed",
  "MinimumReplicasAvailable",
  "MinimumReplicasUnavailable",
  "FailedCreate",
  "FailedDelete",
  "Unknown",
] as const;
const condition = z
  .object({
    type: z.enum(["Progressing", "Available", "ReplicaFailure"]),
    status: z.enum(["True", "False", "Unknown"]),
    reasonCode: z.enum(conditionReasons),
  })
  .strict();
const conditions = z
  .array(condition)
  .max(3)
  .refine(rows => new Set(rows.map(row => row.type)).size === rows.length);
const common = {
  schemaVersion: z.literal("kubeorch.rollout-object.v1"),
  generation: sequence.min(1),
  observedGeneration: sequence,
  revision: sequence.min(1).optional(),
  desiredReplicas: count,
  replicas: count,
  readyReplicas: count,
  availableReplicas: count,
  deleting: z.boolean(),
  conditions,
};
const deploymentFacts = z
  .object({
    ...common,
    kind: z.literal("Deployment"),
    updatedReplicas: count,
    unavailableReplicas: count,
    paused: z.boolean(),
  })
  .strict();
const setFacts = z
  .object({
    ...common,
    kind: z.literal("ReplicaSet"),
    controllerOwner: z
      .object({ kind: z.literal("Deployment"), name, uid: identity })
      .strict()
      .optional(),
  })
  .strict()
  .refine(value =>
    value.conditions.every(row => row.type === "ReplicaFailure")
  );
const resource = { resourceId, name, uid: identity, observedAt: date };
const schema = z
  .object({
    schemaVersion: z.literal("kubeorch.rollout.v1"),
    source: z
      .object({
        workspaceId: id,
        registrationId: id,
        sessionId: id,
        environmentId: id,
        namespace: z.string().regex(/^[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?$/),
        resourceId,
        resource: z
          .object({
            group: z.literal("apps"),
            version: z.literal("v1"),
            resource: z.literal("deployments"),
            name,
            uid: identity,
          })
          .strict(),
      })
      .strict(),
    receivedAt: date,
    snapshotRevision: sequence.min(1),
    availability: z.enum(["available", "unavailable"]),
    coverage: z
      .object({
        schemaVersion: z.literal("kubeorch.rollout-coverage.v1"),
        complete: z.literal(true),
        resources: z
          .array(
            z
              .object({
                group: z.literal("apps"),
                version: z.literal("v1"),
                resource: z.enum(["deployments", "replicasets"]),
              })
              .strict()
          )
          .length(2)
          .refine(rows => new Set(rows.map(row => row.resource)).size === 2),
      })
      .strict()
      .optional(),
    assessment: z
      .object({
        state: z.enum([
          "complete",
          "progressing",
          "failed",
          "paused",
          "terminating",
          "unknown",
        ]),
        reasons: z
          .array(z.enum(reasons))
          .min(1)
          .max(8)
          .refine(rows => new Set(rows).size === rows.length),
        scaledToZero: z.boolean(),
      })
      .strict(),
    deployment: z
      .object({ ...resource, facts: deploymentFacts.optional() })
      .strict(),
    replicaSets: z
      .array(z.object({ ...resource, facts: setFacts.optional() }).strict())
      .max(32),
    currentReplicaSetUid: identity.optional(),
    boundaries: z.tuple([
      z.literal("read_only"),
      z.literal("controller_report_only"),
      z.literal("no_application_or_release_equivalence"),
    ]),
  })
  .strict();
export type RolloutEvidence = z.infer<typeof schema>;
function complete(value: RolloutEvidence): boolean {
  const facts = value.deployment.facts;
  if (
    !facts ||
    !value.coverage ||
    !facts.revision ||
    facts.paused ||
    facts.deleting ||
    facts.observedGeneration !== facts.generation ||
    facts.unavailableReplicas !== 0
  )
    return false;
  const condition = (type: string, status: string, reason?: string) =>
    facts.conditions.some(
      row =>
        row.type === type &&
        row.status === status &&
        (!reason || row.reasonCode === reason)
    );
  if (
    !condition("Progressing", "True", "NewReplicaSetAvailable") ||
    !condition("Available", "True") ||
    condition("ReplicaFailure", "True")
  )
    return false;
  if (
    [
      facts.replicas,
      facts.readyReplicas,
      facts.availableReplicas,
      facts.updatedReplicas,
    ].some(number => number !== facts.desiredReplicas)
  )
    return false;
  const current = value.replicaSets.find(
    row => row.uid === value.currentReplicaSetUid
  )?.facts;
  if (
    !current ||
    current.revision !== facts.revision ||
    current.deleting ||
    current.observedGeneration !== current.generation ||
    current.conditions.some(
      row => row.type === "ReplicaFailure" && row.status === "True"
    )
  )
    return false;
  if (
    [
      current.desiredReplicas,
      current.replicas,
      current.readyReplicas,
      current.availableReplicas,
    ].some(number => number !== facts.desiredReplicas)
  )
    return false;
  return value.replicaSets.every(
    row =>
      row.uid === value.currentReplicaSetUid ||
      (row.facts &&
        row.facts.revision !== undefined &&
        row.facts.revision !== facts.revision &&
        row.facts.observedGeneration === row.facts.generation &&
        [
          row.facts.desiredReplicas,
          row.facts.replicas,
          row.facts.readyReplicas,
          row.facts.availableReplicas,
        ].every(number => number === 0))
  );
}
function supportedAssessment(value: RolloutEvidence): {
  state: string;
  reasons: string[];
  current?: string;
} {
  const unknown = (reason: string) => ({ state: "unknown", reasons: [reason] });
  if (!value.coverage) return unknown("coverage_unavailable");
  const d = value.deployment.facts;
  if (!d) return unknown("projection_unavailable");
  if (d.deleting) return { state: "terminating", reasons: ["terminating"] };
  if (d.paused) return { state: "paused", reasons: ["paused"] };
  if (d.observedGeneration !== d.generation) return unknown("generation_lag");
  if (
    d.revision === undefined ||
    value.replicaSets.some(row => row.facts?.revision === undefined)
  )
    return unknown("revision_unavailable");
  const matching = value.replicaSets.filter(
    row => row.facts?.revision === d.revision
  );
  if (!matching.length) return unknown("replicaset_unavailable");
  if (matching.length !== 1) return unknown("replicaset_ambiguous");
  const current = matching[0],
    rs = current.facts!;
  if (rs.deleting) return unknown("replicaset_unavailable");
  if (rs.observedGeneration !== rs.generation) return unknown("generation_lag");
  const condition = (
    facts: typeof d | typeof rs,
    type: string,
    status: string,
    reason?: string
  ) =>
    facts.conditions.some(
      row =>
        row.type === type &&
        row.status === status &&
        (!reason || row.reasonCode === reason)
    );
  if (condition(d, "Progressing", "False", "ProgressDeadlineExceeded"))
    return {
      state: "failed",
      reasons: ["progress_deadline_exceeded"],
      current: current.uid,
    };
  if (
    condition(d, "ReplicaFailure", "True") ||
    condition(rs, "ReplicaFailure", "True") ||
    condition(d, "Progressing", "False", "ReplicaSetCreateError")
  )
    return {
      state: "failed",
      reasons: ["replica_failure"],
      current: current.uid,
    };
  if (
    value.replicaSets.some(
      row =>
        row.uid !== current.uid &&
        row.facts?.observedGeneration !== row.facts?.generation
    )
  )
    return unknown("generation_lag");
  if (complete(value))
    return {
      state: "complete",
      reasons:
        d.desiredReplicas === 0
          ? ["rollout_complete", "scaled_to_zero"]
          : ["rollout_complete"],
      current: current.uid,
    };
  if (condition(d, "Progressing", "True"))
    return {
      state: "progressing",
      reasons: ["rollout_progressing", "replica_mismatch"],
      current: current.uid,
    };
  return {
    state: "unknown",
    reasons: ["projection_unavailable"],
    current: current.uid,
  };
}
async function rolloutHash(
  resource: string,
  namespace: string,
  name: string
): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`apps/v1\0${resource}\0${namespace}\0${name}`)
  );
  return Array.from(new Uint8Array(bytes), value =>
    value.toString(16).padStart(2, "0")
  ).join("");
}
export async function parseRolloutEvidence(
  raw: unknown,
  selection: EvidenceSelection,
  now = Date.now()
): Promise<RolloutEvidence> {
  if (new TextEncoder().encode(JSON.stringify(raw)).length > 65536)
    throw invalid();
  const admitted = schema.safeParse(raw);
  if (!admitted.success) throw invalid();
  const value = admitted.data,
    source = value.source,
    expected = selection.resource;
  if (
    expected.group !== "apps" ||
    expected.version !== "v1" ||
    expected.resource !== "deployments" ||
    source.workspaceId !== selection.workspaceId ||
    source.registrationId !== selection.registrationId ||
    source.environmentId !== selection.environmentId ||
    source.namespace !== selection.namespace ||
    source.resourceId !== selection.resourceId ||
    source.resource.name !== expected.name ||
    source.resource.uid !== expected.uid
  )
    throw invalid();
  if (
    value.deployment.resourceId !== selection.resourceId ||
    value.deployment.name !== expected.name ||
    value.deployment.uid !== expected.uid
  )
    throw invalid();
  const fresh = (at: string) =>
    Date.parse(at) >= now - 120000 && Date.parse(at) <= now + 5000;
  if (
    !fresh(value.receivedAt) ||
    !fresh(value.deployment.observedAt) ||
    value.replicaSets.some(row => !fresh(row.observedAt))
  )
    throw invalid();
  const uids = new Set<string>(),
    ids = new Set<string>();
  for (const row of value.replicaSets) {
    if (
      uids.has(row.uid) ||
      ids.has(row.resourceId) ||
      !row.facts?.controllerOwner ||
      row.facts.controllerOwner.uid !== expected.uid ||
      row.facts.controllerOwner.name !== expected.name
    )
      throw invalid();
    uids.add(row.uid);
    ids.add(row.resourceId);
  }
  if (value.currentReplicaSetUid && !uids.has(value.currentReplicaSetUid))
    throw invalid();
  if (
    value.availability === "unavailable" &&
    value.assessment.state !== "unknown"
  )
    throw invalid();
  if (value.assessment.state === "complete") {
    if (
      value.availability !== "available" ||
      !complete(value) ||
      value.assessment.scaledToZero !==
        (value.deployment.facts?.desiredReplicas === 0)
    )
      throw invalid();
  } else if (value.assessment.scaledToZero) throw invalid();
  const supported = supportedAssessment(value);
  if (
    value.assessment.state !== supported.state ||
    JSON.stringify(value.assessment.reasons) !==
      JSON.stringify(supported.reasons) ||
    value.currentReplicaSetUid !== supported.current ||
    value.availability !==
      (supported.state === "unknown" ? "unavailable" : "available")
  )
    throw invalid();
  if (
    (await rolloutHash(
      "deployments",
      selection.namespace,
      value.deployment.name
    )) !== selection.resourceId
  )
    throw invalid();
  const hashes = await Promise.all(
    value.replicaSets.map(row =>
      rolloutHash("replicasets", selection.namespace, row.name)
    )
  );
  if (
    hashes.some((hash, index) => hash !== value.replicaSets[index].resourceId)
  )
    throw invalid();
  return value;
}
function currentIdentity(workspace: string): string {
  const auth = useAuthStore.getState();
  if (
    !auth.isAuthenticated ||
    !auth.token ||
    !auth.user?.id ||
    typeof window === "undefined" ||
    new URLSearchParams(window.location.search).get("workspaceId") !== workspace
  )
    throw invalid();
  return `${workflowSessionIdentity()}:${window.location.pathname}:${window.location.search}`;
}
export async function getDeploymentRollout(
  selection: EvidenceSelection,
  signal: AbortSignal
): Promise<RolloutEvidence> {
  const captured = currentIdentity(selection.workspaceId);
  const response = await api.get(
    `/workspaces/${encodeURIComponent(selection.workspaceId)}/agent-registrations/${encodeURIComponent(selection.registrationId)}/rollouts/deployments/${encodeURIComponent(selection.resourceId)}`,
    {
      signal,
      transformResponse: [(data: unknown) => data],
      params: {
        environmentId: selection.environmentId,
        namespace: selection.namespace,
        resourceUid: selection.resource.uid,
      },
    }
  );
  if (signal.aborted || captured !== currentIdentity(selection.workspaceId))
    throw invalid();
  const result = await parseRolloutEvidence(
    decodeAgentEvidenceJSON(response.data),
    selection
  );
  if (signal.aborted || captured !== currentIdentity(selection.workspaceId))
    throw invalid();
  return result;
}
