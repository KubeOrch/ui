import api from "@/lib/api";
import type { Plugin } from "./plugins";
import { workflowSessionIdentity } from "@/lib/workflow-identity";

export interface WorkspaceExtension extends Plugin {
  preferenceId?: string;
  enabled: boolean;
  revision: number;
  enabledAt?: string;
}

export interface LegacyExtension {
  id: string;
  userId: string;
  pluginId: string;
  status: "enabled" | "disabled";
  revision: number;
  updatedAt: string;
}

const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/extensions`;

function assertScope(value: { workspaceId?: string }, workspace: string) {
  if (value.workspaceId !== workspace)
    throw new Error("Extension workspace scope mismatch.");
}

function validRevision(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function extensionResult(
  value: { workspaceId: string; extension: WorkspaceExtension },
  workspace: string,
  pluginId: string
) {
  assertScope(value, workspace);
  if (
    value.extension?.id !== pluginId ||
    !validRevision(value.extension.revision) ||
    typeof value.extension.enabled !== "boolean"
  )
    throw new Error("Invalid extension response. Refresh before retrying.");
  return value.extension;
}

async function currentIdentity<T>(request: () => Promise<T>): Promise<T> {
  const identity = workflowSessionIdentity();
  const value = await request();
  if (workflowSessionIdentity() !== identity)
    throw new Error("Session changed. Reload workspace extensions.");
  return value;
}

export const workspaceExtensionService = {
  list(workspace: string, signal?: AbortSignal) {
    return currentIdentity(async () => {
      const { data } = await api.get<{
        workspaceId: string;
        extensions: WorkspaceExtension[];
      }>(root(workspace), { signal });
      assertScope(data, workspace);
      if (
        !Array.isArray(data.extensions) ||
        new Set(data.extensions.map(item => item.id)).size !==
          data.extensions.length ||
        data.extensions.some(
          item =>
            typeof item.id !== "string" ||
            !item.id ||
            !validRevision(item.revision) ||
            typeof item.enabled !== "boolean"
        )
      )
        throw new Error("Invalid extension catalog. Refresh before retrying.");
      return data.extensions;
    });
  },
  listLegacy(workspace: string, userId: string, signal?: AbortSignal) {
    return currentIdentity(async () => {
      const { data } = await api.get<{
        workspaceId: string;
        extensions: LegacyExtension[];
      }>(`${root(workspace)}/legacy`, { signal });
      assertScope(data, workspace);
      if (
        !Array.isArray(data.extensions) ||
        data.extensions.some(
          item =>
            item.userId !== userId ||
            !validRevision(item.revision) ||
            !["enabled", "disabled"].includes(item.status)
        )
      )
        throw new Error("Personal extension ownership mismatch.");
      return data.extensions;
    });
  },
  setEnabled(
    workspace: string,
    extension: WorkspaceExtension,
    enabled: boolean,
    key: string,
    signal?: AbortSignal
  ) {
    return currentIdentity(async () => {
      const { data } = await api.put(
        `${root(workspace)}/${encodeURIComponent(extension.id)}`,
        { enabled },
        {
          signal,
          headers: {
            "If-Match": String(extension.revision),
            "Idempotency-Key": key,
          },
        }
      );
      return extensionResult(data, workspace, extension.id);
    });
  },
  migrate(
    workspace: string,
    legacy: LegacyExtension,
    key: string,
    signal?: AbortSignal
  ) {
    return currentIdentity(async () => {
      const { data } = await api.post(
        `${root(workspace)}/migrate`,
        { legacyId: legacy.id, pluginId: legacy.pluginId },
        {
          signal,
          headers: {
            "If-Match": String(legacy.revision),
            "Idempotency-Key": key,
          },
        }
      );
      return extensionResult(data, workspace, legacy.pluginId);
    });
  },
};
