import api from "@/lib/api";
import type { Environment, PageInfo } from "@/lib/types/platform";
import { workflowSessionIdentity } from "@/lib/workflow-identity";

export interface DirectCluster {
  id: string;
  workspaceId: string;
  environmentId: string;
  namespace: string;
  name: string;
  origin: string;
  revision: number;
  status: "active" | "revoked";
  credentialsConfigured: boolean;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
}
export interface DirectCredentials {
  caData: string;
  token: string;
}
export interface DirectDefinition {
  environmentId: string;
  namespace: string;
  name: string;
  origin: string;
  credentials: DirectCredentials;
}
export interface LegacyDirectRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  archivedAt?: string;
}
export interface DirectResource {
  id: string;
  groupVersion: string;
  resource: "pods" | "jobs" | "services" | "deployments";
  namespace: string;
  name: string;
  uid: string;
  resourceVersion?: string;
  fields?: Record<string, number | string>;
  observedAt: string;
}
export interface DirectInventory {
  cluster: DirectCluster;
  observedAt: string;
  items: DirectResource[];
}
export interface DirectPage<T> {
  items: T[];
  pageInfo: PageInfo;
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/direct-clusters`;
async function scoped<T>(workspace: string, response: Promise<T>): Promise<T> {
  const identity = workflowSessionIdentity();
  const result = await response;
  const requested =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("workspaceId");
  if (
    identity !== workflowSessionIdentity() ||
    (requested && requested !== workspace)
  )
    throw new Error("The direct connection context changed.");
  return result;
}
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
const date = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
function cluster(
  value: DirectCluster,
  workspace: string,
  expected?: DirectCluster
): DirectCluster {
  if (
    !value ||
    !id(value.id) ||
    value.workspaceId !== workspace ||
    !id(value.environmentId) ||
    !text(value.namespace, 63) ||
    !text(value.name, 120) ||
    new TextEncoder().encode(value.name).length > 120 ||
    !text(value.origin, 256) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    value.revision > 512 ||
    !["active", "revoked"].includes(value.status) ||
    typeof value.credentialsConfigured !== "boolean" ||
    !date(value.createdAt) ||
    !date(value.updatedAt) ||
    Date.parse(value.updatedAt) < Date.parse(value.createdAt) ||
    (value.revokedAt !== undefined && !date(value.revokedAt)) ||
    (value.status === "active" &&
      (!value.credentialsConfigured || value.revokedAt !== undefined)) ||
    (value.status === "revoked" &&
      (value.credentialsConfigured ||
        !value.revokedAt ||
        Date.parse(value.revokedAt) !== Date.parse(value.updatedAt))) ||
    (expected &&
      (value.id !== expected.id ||
        value.environmentId !== expected.environmentId ||
        value.namespace !== expected.namespace ||
        value.origin !== expected.origin))
  )
    throw new Error("The direct connection scope could not be verified.");
  return {
    id: value.id,
    workspaceId: value.workspaceId,
    environmentId: value.environmentId,
    namespace: value.namespace,
    name: value.name,
    origin: value.origin,
    revision: value.revision,
    status: value.status,
    credentialsConfigured: value.credentialsConfigured,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    ...(value.revokedAt ? { revokedAt: value.revokedAt } : {}),
  };
}
function legacy(value: LegacyDirectRecord): LegacyDirectRecord {
  if (
    !value ||
    !id(value.id) ||
    !date(value.createdAt) ||
    !date(value.updatedAt) ||
    ![0, 1].includes(value.revision) ||
    (value.archivedAt !== undefined && !date(value.archivedAt))
  )
    throw new Error("Legacy record metadata could not be verified.");
  return {
    id: value.id,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    revision: value.revision,
    ...(value.archivedAt ? { archivedAt: value.archivedAt } : {}),
  };
}
function page<T>(
  value: DirectPage<T>,
  check: (item: T) => T,
  max: number
): DirectPage<T> {
  if (
    !value ||
    !Array.isArray(value.items) ||
    value.items.length > max ||
    !value.pageInfo ||
    typeof value.pageInfo.hasMore !== "boolean" ||
    (value.pageInfo.hasMore
      ? !text(value.pageInfo.nextCursor, 4096)
      : value.pageInfo.nextCursor != null)
  )
    throw new Error("The connection list could not be verified.");
  return {
    items: value.items.map(check),
    pageInfo: {
      hasMore: value.pageInfo.hasMore,
      nextCursor: value.pageInfo.nextCursor ?? null,
    },
  };
}
function options(key: string, signal: AbortSignal, revision?: number) {
  return {
    signal,
    headers: {
      "Idempotency-Key": key,
      ...(revision === undefined ? {} : { "If-Match": String(revision) }),
    },
  };
}
export async function listDirectClusters(
  workspace: string,
  signal: AbortSignal
) {
  return page<DirectCluster>(
    (await scoped(workspace, api.get(root(workspace), { signal }))).data,
    item => cluster(item, workspace),
    32
  );
}
export async function listDirectEnvironments(
  workspace: string,
  signal: AbortSignal
) {
  const items: Environment[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const value: DirectPage<Environment> = (
      await scoped(
        workspace,
        api.get(`/workspaces/${encodeURIComponent(workspace)}/environments`, {
          signal,
          params: { limit: 100, ...(cursor ? { cursor } : {}) },
        })
      )
    ).data;
    const parsed = page(
      value,
      item => {
        if (
          !item ||
          !id(item.id) ||
          item.workspaceId !== workspace ||
          !text(item.name, 256)
        )
          throw new Error("Environment scope could not be verified.");
        return { ...item };
      },
      100
    );
    items.push(...parsed.items);
    if (items.length > 1000)
      throw new Error("Environment selection exceeds the supported limit.");
    cursor = parsed.pageInfo.nextCursor ?? undefined;
    if (cursor && seen.has(cursor))
      throw new Error("Environment pagination repeated.");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}
export async function createDirectCluster(
  workspace: string,
  definition: DirectDefinition,
  key: string,
  signal: AbortSignal,
  replacement?: LegacyDirectRecord
) {
  const path = replacement
    ? `${root(workspace)}/legacy/clusters/${replacement.id}/migrate`
    : root(workspace);
  const parsed = cluster(
    (
      await scoped(
        workspace,
        api.post(path, definition, options(key, signal, replacement?.revision))
      )
    ).data,
    workspace
  );
  if (
    (replacement && parsed.id !== replacement.id) ||
    parsed.environmentId !== definition.environmentId ||
    parsed.namespace !== definition.namespace ||
    parsed.origin !== definition.origin
  )
    throw new Error("The submitted connection source changed.");
  return parsed;
}
export async function renameDirectCluster(
  workspace: string,
  source: DirectCluster,
  name: string,
  key: string,
  signal: AbortSignal
) {
  return cluster(
    (
      await scoped(
        workspace,
        api.patch(
          `${root(workspace)}/${source.id}`,
          { name },
          options(key, signal, source.revision)
        )
      )
    ).data,
    workspace,
    source
  );
}
export async function rotateDirectCluster(
  workspace: string,
  source: DirectCluster,
  credentials: DirectCredentials,
  key: string,
  signal: AbortSignal
) {
  return cluster(
    (
      await scoped(
        workspace,
        api.post(
          `${root(workspace)}/${source.id}/rotate`,
          { credentials },
          options(key, signal, source.revision)
        )
      )
    ).data,
    workspace,
    source
  );
}
export async function revokeDirectCluster(
  workspace: string,
  source: DirectCluster,
  key: string,
  signal: AbortSignal
) {
  return cluster(
    (
      await scoped(
        workspace,
        api.post(
          `${root(workspace)}/${source.id}/revoke`,
          {},
          options(key, signal, source.revision)
        )
      )
    ).data,
    workspace,
    source
  );
}
export async function listLegacyDirect(
  workspace: string,
  kind: "clusters" | "resources",
  cursor: string,
  signal: AbortSignal
) {
  return page<LegacyDirectRecord>(
    (
      await scoped(
        workspace,
        api.get(`${root(workspace)}/legacy/${kind}`, {
          signal,
          params: { limit: 25, ...(cursor ? { cursor } : {}) },
        })
      )
    ).data,
    legacy,
    25
  );
}
export async function archiveLegacyDirect(
  workspace: string,
  kind: "clusters" | "resources",
  value: LegacyDirectRecord,
  key: string,
  signal: AbortSignal
) {
  const result = legacy(
    (
      await scoped(
        workspace,
        api.post(
          `${root(workspace)}/legacy/${kind}/${value.id}/archive`,
          {},
          options(key, signal, value.revision)
        )
      )
    ).data
  );
  if (result.id !== value.id || result.revision !== 1 || !result.archivedAt)
    throw new Error("The archive receipt could not be verified.");
  return result;
}
const fieldsByKind: Record<DirectResource["resource"], Set<string>> = {
  pods: new Set(["phase", "generation"]),
  services: new Set(["generation"]),
  deployments: new Set([
    "generation",
    "replicas",
    "readyReplicas",
    "availableReplicas",
    "updatedReplicas",
    "unavailableReplicas",
    "observedGeneration",
  ]),
  jobs: new Set([
    "generation",
    "active",
    "succeeded",
    "failed",
    "observedGeneration",
  ]),
};
export async function readDirectInventory(
  workspace: string,
  source: DirectCluster,
  signal: AbortSignal
): Promise<DirectInventory> {
  const value: DirectInventory = (
    await scoped(
      workspace,
      api.get(`${root(workspace)}/${source.id}/resources`, { signal })
    )
  ).data;
  const current = cluster(value?.cluster, workspace, source);
  if (
    current.revision !== source.revision ||
    current.status !== "active" ||
    !date(value.observedAt) ||
    !Array.isArray(value.items) ||
    value.items.length > 512
  )
    throw new Error("The current resource inventory could not be verified.");
  const counts: Record<string, number> = {};
  const seen = new Set<string>();
  const items = value.items.map(item => {
    if (
      !item ||
      !text(item.id, 256) ||
      !text(item.uid, 256) ||
      !text(item.name, 253) ||
      item.namespace !== source.namespace ||
      !["pods", "services", "deployments", "jobs"].includes(item.resource) ||
      item.groupVersion !==
        (item.resource === "deployments"
          ? "apps/v1"
          : item.resource === "jobs"
            ? "batch/v1"
            : "v1") ||
      !date(item.observedAt) ||
      seen.has(item.id)
    )
      throw new Error(
        "Resource evidence does not match the connection namespace."
      );
    seen.add(item.id);
    counts[item.resource] = (counts[item.resource] || 0) + 1;
    if (counts[item.resource] > 128)
      throw new Error("The resource inventory exceeds its type limit.");
    const fields: Record<string, number | string> = {};
    for (const [key, field] of Object.entries(item.fields || {})) {
      const valid =
        key === "phase"
          ? typeof field === "string" &&
            ["Pending", "Running", "Succeeded", "Failed", "Unknown"].includes(
              field
            )
          : typeof field === "number" &&
            Number.isSafeInteger(field) &&
            field >= 0 &&
            field <=
              (key === "generation" || key === "observedGeneration"
                ? Number.MAX_SAFE_INTEGER
                : 2147483647);
      if (!fieldsByKind[item.resource].has(key) || !valid)
        throw new Error("Resource facts could not be verified.");
      fields[key] = field;
    }
    if (item.resource === "pods" && !fields.phase)
      throw new Error("The Pod phase could not be verified.");
    return {
      id: item.id,
      uid: item.uid,
      name: item.name,
      namespace: item.namespace,
      groupVersion: item.groupVersion,
      resource: item.resource,
      observedAt: item.observedAt,
      ...(text(item.resourceVersion, 256)
        ? { resourceVersion: item.resourceVersion }
        : {}),
      fields,
    };
  });
  return { cluster: current, observedAt: value.observedAt, items };
}
