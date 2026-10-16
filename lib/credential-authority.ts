import { useAuthStore } from "@/stores/AuthStore";
import { workflowSessionIdentity } from "@/lib/workflow-identity";
import type { Workspace } from "@/lib/types/platform";

export function credentialGrant(workspace: Workspace) {
  return JSON.stringify([
    workspace.id,
    workspace.role,
    workspace.accessScope || null,
  ]);
}

export function credentialRequestIdentity(workspace: string) {
  const auth = useAuthStore.getState();
  const location = typeof window === "undefined" ? null : window.location;
  if (
    !auth.isAuthenticated ||
    !auth.token ||
    !auth.user?.id ||
    !location ||
    new URLSearchParams(location.search).get("workspaceId") !== workspace
  )
    throw new Error(
      "Refresh current workspace access before managing credentials."
    );
  return JSON.stringify([
    workflowSessionIdentity(),
    workspace,
    location.pathname,
    location.search,
  ]);
}

export interface CredentialAction {
  revision: number;
  key: string;
  signal?: AbortSignal;
}

// Error objects retain only bounded protocol information, never Axios request
// bodies, Authorization headers, provider diagnostics or credential values.
export class CredentialRequestError extends Error {
  response: { status?: number; data: { code: string } };
  constructor(status?: number, code = "credential_request_unavailable") {
    super("Credential operation could not be verified.");
    this.response = { status, data: { code } };
  }
}

function forgetRequest(value: unknown) {
  if (!value || typeof value !== "object") return;
  const config = (value as { config?: { data?: unknown; headers?: unknown } })
    .config;
  if (config) {
    config.data = undefined;
    config.headers = undefined;
  }
}

export async function credentialRequest<T>(
  workspace: string,
  operation: () => Promise<{ data: T }>,
  signal?: AbortSignal
): Promise<T> {
  const identity = credentialRequestIdentity(workspace);
  try {
    const response = await operation();
    forgetRequest(response);
    if (signal?.aborted || identity !== credentialRequestIdentity(workspace))
      throw new CredentialRequestError();
    return response.data;
  } catch (failure) {
    const response = (
      failure as { response?: { status?: unknown; data?: { code?: unknown } } }
    ).response;
    const status =
      typeof response?.status === "number" ? response.status : undefined;
    const rawCode = response?.data?.code;
    const code =
      typeof rawCode === "string" && /^credential_[a-z_]{1,80}$/.test(rawCode)
        ? rawCode
        : "credential_request_unavailable";
    forgetRequest(failure);
    throw new CredentialRequestError(status, code);
  }
}

export const credentialHeaders = (action: CredentialAction) => ({
  signal: action.signal,
  headers: {
    "If-Match": String(action.revision),
    "Idempotency-Key": action.key,
  },
});
