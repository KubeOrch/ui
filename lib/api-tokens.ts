import api from "@/lib/api";
import type { ResourceAccessScope } from "@/lib/types/platform";
export interface WorkspaceOption {
  accessScope?: ResourceAccessScope | null;
  id: string;
  name: string;
  role: "owner" | "admin" | "operator" | "viewer" | "member";
}
export interface Page<T> {
  items: T[];
  pageInfo: { hasMore: boolean; nextCursor: string | null };
}
export interface ApiToken {
  id: string;
  workspaceId: string;
  userId: string;
  name: string;
  scopes: string[];
  environmentIds: string[];
  namespaces?: string[] | null;
  rotationCount: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
export interface TokenInput {
  name: string;
  scopes: string[];
  expiresAt: string;
  environmentIds?: string[];
  namespaces?: string[];
}
export interface TokenSecret {
  token: ApiToken;
  secret: string;
}
const path = (workspaceId: string) =>
  `/workspaces/${encodeURIComponent(workspaceId)}/api-tokens`;
export const TOKEN_SCOPES = [
  "workspaces:read",
  "workspaces:write",
  "memberships:read",
  "memberships:write",
  "environments:read",
  "environments:write",
  "applications:read",
  "applications:write",
  "artifacts:read",
  "artifacts:write",
  "releases:read",
  "releases:write",
  "plans:read",
  "plans:write",
  "plans:approve",
  "integrations:read",
  "integrations:write",
  "costs:read",
  "agents:read",
  "agents:events:read",
  "agents:logs:read",
  "agents:rollouts:read",
  "agents:write",
  "audit:read",
  "clusters:read",
  "clusters:write",
  "resources:read",
  "context:read",
  "insights:read",
] as const;
export type WorkspaceRole = WorkspaceOption["role"];

// Mirrors core/models.MembershipRole.AllowsScope for delegatable token scopes.
// tokens:manage-self is a route policy and intentionally does not appear here.
export function allowedTokenScopesForRole(
  role: WorkspaceRole
): readonly string[] {
  switch (role) {
    case "owner":
    case "admin":
      return TOKEN_SCOPES;
    case "viewer":
      return TOKEN_SCOPES.filter(
        scope => scope.endsWith(":read") && scope !== "audit:read"
      );
    case "operator":
    case "member": {
      const administration = [
        "workspaces:write",
        "memberships:write",
        "plans:approve",
        "audit:read",
        "agents:write",
        "clusters:write",
      ];
      return TOKEN_SCOPES.filter(
        scope =>
          !administration.includes(scope) &&
          (role !== "operator" || scope !== "environments:write")
      );
    }
    default:
      return [];
  }
}
export const tokenApi = {
  workspaces: async (cursor?: string) =>
    (
      await api.get<Page<WorkspaceOption>>("/workspaces", {
        params: { limit: 100, cursor },
      })
    ).data,
  list: async (workspaceId: string, cursor?: string) =>
    (
      await api.get<Page<ApiToken>>(path(workspaceId), {
        params: { limit: 100, cursor },
      })
    ).data,
  create: async (workspaceId: string, input: TokenInput) =>
    (await api.post<TokenSecret>(path(workspaceId), input)).data,
  rotate: async (workspaceId: string, id: string) =>
    (
      await api.post<TokenSecret>(
        `${path(workspaceId)}/${encodeURIComponent(id)}/rotate`
      )
    ).data,
  revoke: async (workspaceId: string, id: string) => {
    await api.post(`${path(workspaceId)}/${encodeURIComponent(id)}/revoke`);
  },
};
