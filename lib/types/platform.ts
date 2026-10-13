export interface ResourceAccessScope {
  environments: { environmentId: string; namespaces: string[] }[];
}
export type MembershipRole =
  | "owner"
  | "admin"
  | "operator"
  | "viewer"
  | "member";

export interface PageInfo {
  nextCursor: string | null;
  hasMore: boolean;
}

export interface Workspace {
  accessScope?: ResourceAccessScope | null;
  id: string;
  name: string;
  description?: string;
  role: MembershipRole;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceListResponse {
  items: Workspace[];
  pageInfo: PageInfo;
}

export interface Environment {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnvironmentListResponse {
  items: Environment[];
  pageInfo: PageInfo;
}

export type ApplicationStatus = "draft" | "archived";

export interface Application {
  authorizationRevision?: number;
  id: string;
  workspaceId: string;
  environmentId: string;
  name: string;
  description?: string;
  desiredState: Record<string, unknown>;
  status: ApplicationStatus;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationListResponse {
  items: Application[];
  pageInfo: PageInfo;
}

export interface PaginationQuery {
  cursor?: string;
  limit?: number;
}

export interface ApplicationListQuery extends PaginationQuery {
  environmentId?: string;
  includeArchived?: boolean;
}
