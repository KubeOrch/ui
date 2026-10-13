import api from "@/lib/api";
import type { PageInfo } from "@/lib/types/platform";

export interface ObservedCluster {
  id: string;
  workspaceId: string;
  environmentId: string;
  namespace: string;
  name: string;
  transport: "agent";
  status: "pending" | "active" | "connected" | "disconnected" | "revoked";
  stale: boolean;
  receivedAt?: string;
  objectCount: number;
}
export interface ObservedResource {
  id: string;
  groupVersion: string;
  resource: string;
  namespace: string;
  name: string;
  uid?: string;
  resourceVersion?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  fields?: Record<string, number | string>;
  observedAt: string;
}
export interface ObservedInventory {
  cluster: ObservedCluster;
  items: ObservedResource[];
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/clusters`;
export async function listObservedClusters(
  workspace: string,
  selection: { environmentId?: string; cursor?: string } = {}
): Promise<{ items: ObservedCluster[]; pageInfo: PageInfo }> {
  return (
    await api.get(root(workspace), { params: { ...selection, limit: 25 } })
  ).data;
}
export async function getObservedInventory(
  workspace: string,
  cluster: string,
  applicationId?: string
): Promise<ObservedInventory> {
  return (
    await api.get(
      `${root(workspace)}/${encodeURIComponent(cluster)}/resources`,
      {
        params: applicationId ? { applicationId } : {},
      }
    )
  ).data;
}
export async function getObservedResource(
  workspace: string,
  cluster: string,
  resource: string
): Promise<ObservedResource> {
  return (
    await api.get(
      `${root(workspace)}/${encodeURIComponent(cluster)}/resources/${encodeURIComponent(resource)}`
    )
  ).data;
}
export async function disconnectObservedCluster(
  workspace: string,
  cluster: string
) {
  await api.post(
    `${root(workspace)}/${encodeURIComponent(cluster)}/disconnect`
  );
}
