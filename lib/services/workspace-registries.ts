import api from "@/lib/api";

export interface WorkspaceRegistry {
  id: string;
  workspaceId?: string;
  name: string;
  registryType: "dockerhub" | "ghcr" | "custom" | "ecr" | "gcr" | "acr";
  registryUrl: string;
  revision: number;
  status: "unknown" | "connected" | "disconnected" | "error";
  isDefault: boolean;
  credentialsConfigured: boolean;
  requiresCredentialReplacement: boolean;
  lastCheck?: string;
  createdAt: string;
  updatedAt: string;
}
export interface WorkspaceRegistryInput {
  name: string;
  registryType: "dockerhub" | "ghcr" | "custom";
  registryUrl?: string;
  credentials: { username: string; password: string };
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/registries`;
const item = (workspace: string, id: string) =>
  `${root(workspace)}/${encodeURIComponent(id)}`;

function forgetBody(value: unknown) {
  if (value && typeof value === "object" && "config" in value) {
    const config = (value as { config?: { data?: unknown } }).config;
    if (config) config.data = undefined;
  }
}
async function write(
  method: "post" | "put",
  url: string,
  input: WorkspaceRegistryInput & { id?: string },
  headers: Record<string, string>,
  signal?: AbortSignal
) {
  const body = { ...input, credentials: { ...input.credentials } };
  try {
    const response = await api[method](url, body, { headers, signal });
    forgetBody(response);
    return response.data.registry as WorkspaceRegistry;
  } catch (error) {
    forgetBody(error);
    throw error;
  } finally {
    body.credentials.username = "";
    body.credentials.password = "";
  }
}
export const workspaceRegistryService = {
  async list(workspace: string, legacy = false): Promise<WorkspaceRegistry[]> {
    const response = await api.get(
      `${root(workspace)}${legacy ? "/legacy" : ""}`
    );
    const rows: WorkspaceRegistry[] = response.data.registries || [];
    if (
      rows.some(row =>
        legacy ? !!row.workspaceId : row.workspaceId !== workspace
      )
    )
      throw new Error("Registry scope mismatch");
    return rows;
  },
  create(
    workspace: string,
    input: WorkspaceRegistryInput,
    key: string,
    signal?: AbortSignal
  ) {
    return write(
      "post",
      root(workspace),
      input,
      { "Idempotency-Key": key },
      signal
    );
  },
  update(
    workspace: string,
    registry: WorkspaceRegistry,
    input: WorkspaceRegistryInput,
    signal?: AbortSignal
  ) {
    return write(
      "put",
      item(workspace, registry.id),
      input,
      { "If-Match": String(registry.revision) },
      signal
    );
  },
  migrate(
    workspace: string,
    registry: WorkspaceRegistry,
    input: WorkspaceRegistryInput,
    signal?: AbortSignal
  ) {
    return write(
      "post",
      `${root(workspace)}/migrate`,
      { id: registry.id, ...input },
      { "If-Match": String(registry.revision) },
      signal
    );
  },
  async test(
    workspace: string,
    registry: WorkspaceRegistry,
    signal?: AbortSignal
  ) {
    await api.post(`${item(workspace, registry.id)}/test`, undefined, {
      headers: {
        "If-Match": String(registry.revision),
        "Idempotency-Key": crypto.randomUUID(),
      },
      signal,
    });
  },
  async revoke(
    workspace: string,
    registry: WorkspaceRegistry,
    signal?: AbortSignal
  ) {
    await api.delete(item(workspace, registry.id), {
      headers: { "If-Match": String(registry.revision) },
      signal,
    });
  },
};
