import api from "@/lib/api";
import type { CostIntegration } from "@/lib/types/application-delivery";

export interface IntegrationConnection extends CostIntegration {
  transport: "direct" | "agent";
  agentRegistrationId?: string;
  revision: number;
  revokedAt?: string;
  lastCheckedAt?: string;
  permissions?: string[];
  retryAfterSeconds?: number;
}
export interface CreateIntegrationConnection {
  name: string;
  provider: "opencost";
  transport: "direct" | "agent";
  agentRegistrationId?: string;
  environmentId?: string;
  credentials: Record<string, string>;
}
export interface UpdateIntegrationConnection {
  name?: string;
  credentials?: Record<string, string>;
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/integrations`;
const item = (workspace: string, id: string) =>
  `${root(workspace)}/${encodeURIComponent(id)}`;
const headers = (key: string, revision?: number) => ({
  "Idempotency-Key": key,
  ...(revision !== undefined ? { "If-Match": String(revision) } : {}),
});
export const integrationConnectionsApi = {
  list: async (workspace: string) =>
    (await api.get<{ items: IntegrationConnection[] }>(root(workspace))).data
      .items,
  create: async (
    workspace: string,
    input: CreateIntegrationConnection,
    key: string
  ) =>
    (
      await api.post<IntegrationConnection>(root(workspace), input, {
        headers: headers(key),
      })
    ).data,
  update: async (
    workspace: string,
    connection: IntegrationConnection,
    input: UpdateIntegrationConnection,
    key: string
  ) =>
    (
      await api.patch<IntegrationConnection>(
        item(workspace, connection.id),
        input,
        { headers: headers(key, connection.revision ?? 0) }
      )
    ).data,
  test: async (
    workspace: string,
    connection: IntegrationConnection,
    key: string
  ) =>
    (
      await api.post<IntegrationConnection>(
        `${item(workspace, connection.id)}/test`,
        undefined,
        { headers: headers(key, connection.revision ?? 0) }
      )
    ).data,
  remove: async (
    workspace: string,
    connection: IntegrationConnection,
    key: string
  ) =>
    (
      await api.delete<IntegrationConnection>(item(workspace, connection.id), {
        headers: headers(key, connection.revision ?? 0),
      })
    ).data,
};
