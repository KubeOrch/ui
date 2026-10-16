import api from "@/lib/api";
import {
  credentialHeaders,
  credentialRequest,
  type CredentialAction,
} from "@/lib/credential-authority";
import {
  credentialAttempt,
  credentialPage,
  date,
  invalidCredential,
  keys,
  legacyCredential,
  record,
  revision,
  text,
  type CredentialPage,
  type LegacyCredential,
  type CredentialAttempt,
} from "@/lib/credential-response";

export interface WorkspaceRegistry {
  id: string;
  workspaceId: string;
  schemaVersion: 2;
  name: string;
  registryType: "dockerhub" | "ghcr" | "custom";
  registryUrl: string;
  revision: number;
  status: "unknown" | "connected" | "disconnected" | "error" | "revoked";
  isDefault: false;
  credentialsConfigured: boolean;
  requiresCredentialReplacement: false;
  lastCheck?: string;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
}
export interface WorkspaceRegistryInput {
  name: string;
  registryType: "dockerhub" | "ghcr" | "custom";
  registryUrl?: string;
  credentials: { username: string; password: string };
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/registry-credentials`;
const item = (workspace: string, id: string) =>
  `${root(workspace)}/${encodeURIComponent(id)}`;
function safeOrigin(value: unknown) {
  if (!text(value, 2048)) return false;
  try {
    const parsed = new URL(value);
    return (
      ["https:", "http:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      parsed.pathname === "/" &&
      parsed.origin === value
    );
  } catch {
    return false;
  }
}
export function registryMetadata(
  value: unknown,
  workspace: string,
  id?: string
): WorkspaceRegistry {
  if (
    !record(value) ||
    !text(value.id) ||
    (id && value.id !== id) ||
    value.workspaceId !== workspace ||
    value.schemaVersion !== 2 ||
    !text(value.name, 120) ||
    !["dockerhub", "ghcr", "custom"].includes(value.registryType as string) ||
    !safeOrigin(value.registryUrl) ||
    !revision(value.revision) ||
    value.revision < 1 ||
    !["unknown", "connected", "disconnected", "error", "revoked"].includes(
      value.status as string
    ) ||
    value.isDefault !== false ||
    typeof value.credentialsConfigured !== "boolean" ||
    value.requiresCredentialReplacement !== false ||
    !date(value.createdAt) ||
    !date(value.updatedAt) ||
    (value.lastCheck !== undefined && !date(value.lastCheck)) ||
    (value.revokedAt !== undefined && !date(value.revokedAt)) ||
    (value.revokedAt !== undefined && value.credentialsConfigured)
  )
    throw invalidCredential();
  keys(value, [
    "id",
    "workspaceId",
    "schemaVersion",
    "name",
    "registryType",
    "registryUrl",
    "status",
    "revision",
    "isDefault",
    "credentialsConfigured",
    "requiresCredentialReplacement",
    "lastCheck",
    "createdAt",
    "updatedAt",
    "revokedAt",
  ]);
  return { ...value } as unknown as WorkspaceRegistry;
}
async function current(
  workspace: string,
  url: string,
  method: "post" | "put" | "delete",
  action: CredentialAction,
  input?: WorkspaceRegistryInput,
  id?: string
) {
  const body = input
    ? { ...input, credentials: { ...input.credentials } }
    : undefined;
  try {
    const data = await credentialRequest(
      workspace,
      () =>
        method === "delete"
          ? api.delete(url, credentialHeaders(action))
          : api[method](url, body, credentialHeaders(action)),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["registry"]);
    const result = registryMetadata(data.registry, workspace, id);
    if (result.revision <= action.revision) throw invalidCredential();
    return result;
  } finally {
    if (body) {
      body.credentials.username = "";
      body.credentials.password = "";
    }
  }
}
export const workspaceRegistryService = {
  async list(
    workspace: string,
    cursor = "",
    signal?: AbortSignal
  ): Promise<CredentialPage<WorkspaceRegistry>> {
    return credentialPage(
      await credentialRequest(
        workspace,
        () =>
          api.get(root(workspace), {
            params: { limit: 50, ...(cursor ? { cursor } : {}) },
            signal,
          }),
        signal
      ),
      "registries",
      row => registryMetadata(row, workspace)
    );
  },
  async legacy(
    workspace: string,
    cursor = "",
    signal?: AbortSignal
  ): Promise<CredentialPage<LegacyCredential>> {
    return credentialPage(
      await credentialRequest(
        workspace,
        () =>
          api.get(`${root(workspace)}/legacy`, {
            params: { limit: 50, ...(cursor ? { cursor } : {}) },
            signal,
          }),
        signal
      ),
      "registries",
      row => legacyCredential(row)
    );
  },
  create(
    workspace: string,
    input: WorkspaceRegistryInput,
    action: CredentialAction
  ) {
    return current(workspace, root(workspace), "post", action, input);
  },
  update(
    workspace: string,
    registry: WorkspaceRegistry,
    input: WorkspaceRegistryInput,
    action: CredentialAction
  ) {
    return current(
      workspace,
      item(workspace, registry.id),
      "put",
      action,
      input,
      registry.id
    );
  },
  replaceLegacy(
    workspace: string,
    registry: LegacyCredential,
    input: WorkspaceRegistryInput,
    action: CredentialAction
  ) {
    return current(
      workspace,
      `${root(workspace)}/legacy/${encodeURIComponent(registry.id)}/replace`,
      "post",
      action,
      input,
      registry.id
    );
  },
  revoke(
    workspace: string,
    registry: WorkspaceRegistry,
    action: CredentialAction
  ) {
    return current(
      workspace,
      item(workspace, registry.id),
      "delete",
      action,
      undefined,
      registry.id
    );
  },
  async archiveLegacy(
    workspace: string,
    registry: LegacyCredential,
    action: CredentialAction
  ) {
    const data = await credentialRequest(
      workspace,
      () =>
        api.post(
          `${root(workspace)}/legacy/${encodeURIComponent(registry.id)}/archive`,
          undefined,
          credentialHeaders(action)
        ),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["registry"]);
    const result = legacyCredential(data.registry, registry.id);
    if (result.status !== "archived" || result.revision <= action.revision)
      throw invalidCredential();
    return result;
  },
  async test(
    workspace: string,
    registry: WorkspaceRegistry,
    action: CredentialAction
  ): Promise<{ registry: WorkspaceRegistry; attempt: CredentialAttempt }> {
    const data = await credentialRequest(
      workspace,
      () =>
        api.post(
          `${item(workspace, registry.id)}/test`,
          undefined,
          credentialHeaders(action)
        ),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["registry", "attempt"]);
    const result = registryMetadata(data.registry, workspace, registry.id);
    if (result.revision <= action.revision) throw invalidCredential();
    return { registry: result, attempt: credentialAttempt(data.attempt) };
  },
};

export async function listRegistryCredentialsForUse(
  workspace: string,
  signal?: AbortSignal
): Promise<WorkspaceRegistry[]> {
  const rows: WorkspaceRegistry[] = [];
  let cursor = "";
  const seen = new Set<string>();
  for (let page = 0; page < 3; page++) {
    const result = await workspaceRegistryService.list(
      workspace,
      cursor,
      signal
    );
    rows.push(...result.items);
    if (
      rows.length > 128 ||
      new Set(rows.map(row => row.id)).size !== rows.length
    )
      throw invalidCredential();
    if (!result.pageInfo.hasMore) return rows;
    const next = result.pageInfo.nextCursor!;
    if (seen.has(next)) throw invalidCredential();
    seen.add(next);
    cursor = next;
  }
  throw invalidCredential();
}
