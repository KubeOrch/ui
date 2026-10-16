import api from "@/lib/api";
import {
  workflowCollectionPath,
  workflowWorkspaceId,
} from "@/lib/workflow-scope";
import {
  workflowRequestIdentity,
  useWorkflowAuthority,
  workflowScopeAllows,
  workflowAuthorityIdentity,
} from "@/lib/workflow-authority";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { useAuthStore } from "@/stores/AuthStore";
import type { PageInfo } from "@/lib/types/platform";
import {
  workflowMetadata,
  workflowDefinition,
  workflowSnapshot,
  workflowMetadataPage,
  workflowLegacyPage,
  workflowLegacyMetadata,
  workflowSnapshotPage,
} from "@/lib/workflow-response";

async function request<T>(read: () => Promise<{ data: T }>): Promise<T> {
  const base = workflowCollectionPath();
  const authority = useWorkflowAuthority.getState();
  const auth = useAuthStore.getState();
  if (
    !auth.isAuthenticated ||
    !auth.token ||
    !auth.user?.id ||
    !authority.workspace ||
    authority.workspace.id !== workflowWorkspaceId() ||
    authority.identity !== workflowAuthorityIdentity() ||
    useWorkspaceStore.getState().activeWorkspaceId !== workflowWorkspaceId() ||
    authority.denied
  )
    throw new Error(
      "Refresh current workflow workspace access before continuing."
    );
  const identity = workflowRequestIdentity();
  let result: { data: T };
  try {
    result = await read();
  } catch (failure) {
    const status = (failure as { response?: { status?: number } }).response
      ?.status;
    if (
      identity === workflowRequestIdentity() &&
      (status === 403 || status === 404)
    ) {
      useWorkflowAuthority.setState(state => ({
        denied: true,
        generation: state.generation + 1,
      }));
    }
    throw failure;
  }
  if (
    base !== workflowCollectionPath() ||
    identity !== workflowRequestIdentity()
  ) {
    throw new Error("Workflow context changed; reload the selected workspace.");
  }
  return result.data;
}
export interface WorkflowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
}
export interface WorkflowMetadata {
  id: string;
  workspace_id: string;
  environmentId: string;
  namespace: string;
  revision: number;
  name: string;
  description: string;
  status: "draft" | "published" | "archived";
  can_edit: boolean;
  owner_id: string;
  created_at: string;
  updated_at: string;
  current_version: number;
}
export interface Workflow extends WorkflowMetadata {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  cluster_id: "";
}
export interface WorkflowVersion {
  id: string;
  workspace_id: string;
  workflow_id: string;
  environmentId: string;
  namespace: string;
  version: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  name?: string;
  tag?: string;
  description: string;
  created_at: string;
  created_by: string;
  restored_from?: number;
}
export interface VersionsResponse {
  versions: WorkflowVersion[];
  total: number;
  page: number;
  limit: number;
}
export interface WorkflowPage {
  workflows: WorkflowMetadata[];
  pageInfo: PageInfo;
}
export interface LegacyWorkflow {
  id: string;
  created_at: string;
  updated_at: string;
  revision: number;
  status: "unassigned" | "unattributed" | "quarantined" | "archived";
}
export interface LegacyWorkflowPage {
  workflows: LegacyWorkflow[];
  pageInfo: PageInfo;
}
export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  environmentId: string;
  namespace: string;
}
export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
}
export interface WorkflowMutation {
  revision: number;
  key: string;
  signal?: AbortSignal;
}
export interface WorkflowResult {
  id?: string;
  message?: string;
  workflow: Workflow;
  version?: WorkflowVersion;
}
const headers = (action: WorkflowMutation) => ({
  signal: action.signal,
  headers: {
    "If-Match": String(action.revision),
    "Idempotency-Key": action.key,
  },
});
const item = (id: string) =>
  `${workflowCollectionPath()}/${encodeURIComponent(id)}`;
function validateAuthority<
  T extends { workspace_id?: string; environmentId: string; namespace: string },
>(value: T): T {
  const workspace = useWorkflowAuthority.getState().workspace;
  if (
    value.workspace_id !== workflowWorkspaceId() ||
    (workspace && !workflowScopeAllows(workspace, value)) ||
    (workspace &&
      "can_edit" in value &&
      value.can_edit === true &&
      !["owner", "admin", "operator", "member"].includes(workspace.role))
  ) {
    throw new Error(
      "Workflow authority changed; refresh access before continuing."
    );
  }
  return value;
}
type Binding = Pick<WorkflowMetadata, "environmentId" | "namespace"> & {
  id?: string;
};
async function mutationResult(
  read: () => Promise<{ data: WorkflowResult }>,
  binding: Binding,
  action: WorkflowMutation
): Promise<WorkflowResult> {
  const result = await request(read);
  const workflow = validateAuthority(
    workflowDefinition(result.workflow, binding)
  );
  if (
    (workflow.revision <= action.revision && binding.id) ||
    (result.id !== undefined && result.id !== workflow.id)
  )
    throw new Error(
      "Workflow mutation revision is unavailable. Retry the exact action."
    );
  if (result.version) workflowSnapshot(result.version, workflow);
  return result;
}
export async function listWorkflows(
  cursor = "",
  signal?: AbortSignal
): Promise<WorkflowPage> {
  const result = workflowMetadataPage(
    await request(() =>
      api.get<WorkflowPage>(workflowCollectionPath(), {
        params: { limit: 20, ...(cursor ? { cursor } : {}) },
        signal,
      })
    )
  );
  result.workflows.forEach(value => validateAuthority(value));
  return result;
}
export async function getWorkflow(
  id: string,
  signal?: AbortSignal
): Promise<Workflow> {
  const result = validateAuthority(
    workflowDefinition(
      await request(() => api.get<Workflow>(item(id), { signal }))
    )
  );
  if (result.id !== id) throw new Error("Workflow identity is unavailable.");
  return result;
}
export function createWorkflow(
  data: CreateWorkflowRequest,
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(workflowCollectionPath(), data, headers(action)),
    data,
    action
  );
}
export function updateWorkflow(
  parent: WorkflowMetadata,
  data: UpdateWorkflowRequest,
  action: WorkflowMutation
) {
  return mutationResult(
    () => api.put<WorkflowResult>(item(parent.id), data, headers(action)),
    parent,
    action
  );
}
export function saveWorkflow(
  parent: WorkflowMetadata,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(
        `${item(parent.id)}/save`,
        { nodes, edges },
        headers(action)
      ),
    parent,
    action
  );
}
export function cloneWorkflow(
  parent: WorkflowMetadata,
  name: string,
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(
        `${item(parent.id)}/clone`,
        { name },
        headers(action)
      ),
    { environmentId: parent.environmentId, namespace: parent.namespace },
    action
  );
}
export function updateWorkflowStatus(
  parent: WorkflowMetadata,
  status: WorkflowMetadata["status"],
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.put<WorkflowResult>(
        `${item(parent.id)}/status`,
        { status },
        headers(action)
      ),
    parent,
    action
  );
}
export async function getWorkflowVersions(
  parent: WorkflowMetadata,
  page = 1,
  limit = 10,
  signal?: AbortSignal
): Promise<VersionsResponse> {
  workflowMetadata(parent);
  const result = workflowSnapshotPage(
    await request(() =>
      api.get<VersionsResponse>(`${item(parent.id)}/versions`, {
        params: { page, limit },
        signal,
      })
    ),
    parent,
    page,
    limit
  );
  result.versions.forEach(value => validateAuthority(value));
  return result;
}
export async function getWorkflowVersion(
  parent: WorkflowMetadata,
  version: number,
  signal?: AbortSignal
): Promise<WorkflowVersion> {
  workflowMetadata(parent);
  return validateAuthority(
    workflowSnapshot(
      await request(() =>
        api.get<WorkflowVersion>(`${item(parent.id)}/versions/${version}`, {
          signal,
        })
      ),
      parent,
      version
    )
  );
}
export function createWorkflowVersion(
  parent: WorkflowMetadata,
  data: { name?: string; tag?: string; description?: string },
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(
        `${item(parent.id)}/versions`,
        data,
        headers(action)
      ),
    parent,
    action
  );
}
export function updateWorkflowVersion(
  parent: WorkflowMetadata,
  version: number,
  data: { name?: string; tag?: string; description?: string },
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.put<WorkflowResult>(
        `${item(parent.id)}/versions/${version}`,
        data,
        headers(action)
      ),
    parent,
    action
  );
}
export function restoreWorkflowVersion(
  parent: WorkflowMetadata,
  version: number,
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(
        `${item(parent.id)}/versions/${version}/restore`,
        {},
        headers(action)
      ),
    parent,
    action
  );
}
export async function listLegacyWorkflows(
  cursor = "",
  signal?: AbortSignal
): Promise<LegacyWorkflowPage> {
  return workflowLegacyPage(
    await request(() =>
      api.get<LegacyWorkflowPage>(`${workflowCollectionPath()}/legacy`, {
        params: { limit: 20, ...(cursor ? { cursor } : {}) },
        signal,
      })
    )
  );
}
export function migrateWorkflow(
  data: CreateWorkflowRequest & {
    workflow_id: string;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
  },
  action: WorkflowMutation
) {
  return mutationResult(
    () =>
      api.post<WorkflowResult>(
        `${workflowCollectionPath()}/migrate`,
        data,
        headers(action)
      ),
    { ...data, id: data.workflow_id },
    action
  );
}
export async function archiveLegacyWorkflow(
  id: string,
  action: WorkflowMutation
) {
  const result = await request(() =>
    api.post<{ workflow: LegacyWorkflow }>(
      `${workflowCollectionPath()}/legacy/${encodeURIComponent(id)}/archive`,
      {},
      headers(action)
    )
  );
  const workflow = workflowLegacyMetadata(result.workflow);
  if (
    workflow.id !== id ||
    workflow.status !== "archived" ||
    workflow.revision !== 1
  )
    throw new Error(
      "Legacy workflow archive confirmation is unavailable. Retry the exact action."
    );
  return { workflow };
}
