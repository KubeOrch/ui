import api from "@/lib/api";
import {
  workflowCollectionPath,
  workflowWorkspaceId,
} from "@/lib/workflow-scope";
import { workflowSessionIdentity } from "@/lib/workflow-identity";

async function workflowRequest<T>(request: () => Promise<T>): Promise<T> {
  const scope = workflowWorkspaceId();
  const identity = workflowSessionIdentity();
  const result = await request();
  if (
    scope !== workflowWorkspaceId() ||
    identity !== workflowSessionIdentity()
  ) {
    throw new Error("Workflow context changed; reload the selected workspace.");
  }
  return result;
}

export interface WorkflowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: any;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string; // source handle ID (for multi-handle nodes like Ingress paths)
  targetHandle?: string; // target handle ID
  type?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  status: "draft" | "published" | "archived";
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  workspace_id?: string;
  can_edit?: boolean;
  owner_id: string;
  cluster_id: string;
  created_at: string;
  updated_at: string;
  run_count: number;
  success_count: number;
  failure_count: number;
  last_run_at?: string;
  current_version?: number;
}

export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  cluster_id?: string;
}

export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  nodes?: WorkflowNode[];
  edges?: WorkflowEdge[];
}

// Recent workflow summary (lightweight, no nodes/edges)
export interface RecentWorkflow {
  id: string;
  name: string;
  status: "draft" | "published" | "archived";
  current_version: number;
  cluster_id: string;
  updated_at: string;
  last_run_at?: string;
  run_count: number;
  success_count: number;
  failure_count: number;
  tags: string[];
}

// Get recent workflows for dashboard
export async function getRecentWorkflows(): Promise<RecentWorkflow[]> {
  const response = await api.get("/dashboard/recent-workflows");
  return response.data.workflows || [];
}

// Dashboard stats types
export interface StatChange {
  value: string;
  change: number;
  trend: "up" | "down" | "neutral";
}

export interface DashboardStatsResponse {
  total_workflows: StatChange;
  published_workflows: StatChange;
  total_runs: StatChange;
  success_rate: StatChange;
}

// Get dashboard stats with month-over-month changes
export async function getDashboardStats(): Promise<DashboardStatsResponse> {
  const response = await api.get("/dashboard/stats");
  return response.data;
}

// Create a new workflow
export async function createWorkflow(data: CreateWorkflowRequest) {
  const response = await workflowRequest(() =>
    api.post(workflowCollectionPath(), data)
  );
  return response.data;
}

// List all workflows
export async function listWorkflows() {
  const response = await workflowRequest(() =>
    api.get(workflowCollectionPath())
  );
  return response.data.workflows || [];
}

// Get a specific workflow
export async function getWorkflow(id: string) {
  const response = await workflowRequest(() =>
    api.get(`${workflowCollectionPath()}/${id}`)
  );
  return response.data;
}

// Update a workflow
export async function updateWorkflow(id: string, data: UpdateWorkflowRequest) {
  const response = await workflowRequest(() =>
    api.put(`${workflowCollectionPath()}/${id}`, data)
  );
  return response.data;
}

// Save workflow (update nodes and edges without creating version)
export async function saveWorkflow(
  id: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  description?: string
) {
  const response = await workflowRequest(() =>
    api.post(`${workflowCollectionPath()}/${id}/save`, {
      nodes,
      edges,
      description,
    })
  );
  return response.data;
}

export interface RunWorkflowResponse {
  message: string;
  run_id: string;
  status: string;
  logs: string[];
}

// Run workflow (creates version and executes)
export async function runWorkflow(
  id: string,
  triggerData?: Record<string, any>
): Promise<RunWorkflowResponse> {
  const response = await workflowRequest(() =>
    api.post(`${workflowCollectionPath()}/${id}/run`, {
      trigger_data: triggerData || {},
    })
  );
  return response.data;
}

// Delete a workflow
export async function deleteWorkflow(id: string) {
  const response = await workflowRequest(() =>
    api.delete(`${workflowCollectionPath()}/${id}`)
  );
  return response.data;
}

// Clone a workflow
export async function cloneWorkflow(id: string, newName: string) {
  const response = await workflowRequest(() =>
    api.post(`${workflowCollectionPath()}/${id}/clone`, { name: newName })
  );
  return response.data;
}

// Update workflow status
export async function updateWorkflowStatus(
  id: string,
  status: "draft" | "published" | "archived"
) {
  const response = await workflowRequest(() =>
    api.put(`${workflowCollectionPath()}/${id}/status`, { status })
  );
  return response.data;
}

// Get workflow runs
export async function getWorkflowRuns(id: string, limit: number = 10) {
  const response = await workflowRequest(() =>
    api.get(`${workflowCollectionPath()}/${id}/runs?limit=${limit}`)
  );
  return response.data.runs || [];
}

// Version types
export interface WorkflowVersion {
  id: string;
  workflow_id: string;
  version: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  name?: string;
  tag?: string;
  description: string;
  created_at: string;
  created_by: string;
  restored_from?: number;
  is_automatic: boolean;
  run_id?: string;
  run_status?: "running" | "completed" | "failed";
}

export interface VersionsResponse {
  versions: WorkflowVersion[];
  total: number;
  page: number;
  limit: number;
}

export interface NodeDiff {
  node_id: string;
  type: string;
  old_data?: Record<string, any>;
  new_data?: Record<string, any>;
}

export interface EdgeDiff {
  edge_id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface VersionDiff {
  from_version: number;
  to_version: number;
  added_nodes: NodeDiff[];
  removed_nodes: NodeDiff[];
  modified_nodes: NodeDiff[];
  added_edges: EdgeDiff[];
  removed_edges: EdgeDiff[];
}

// Get workflow versions with pagination
export async function getWorkflowVersions(
  workflowId: string,
  page: number = 1,
  limit: number = 10
): Promise<VersionsResponse> {
  const response = await workflowRequest(() =>
    api.get(
      `${workflowCollectionPath()}/${workflowId}/versions?page=${page}&limit=${limit}`
    )
  );
  return response.data;
}

// Get a specific version
export async function getWorkflowVersion(
  workflowId: string,
  version: number
): Promise<WorkflowVersion> {
  const response = await workflowRequest(() =>
    api.get(`${workflowCollectionPath()}/${workflowId}/versions/${version}`)
  );
  return response.data;
}

// Create a manual version
export async function createWorkflowVersion(
  workflowId: string,
  data: { name?: string; tag?: string; description?: string }
): Promise<{ message: string; version: WorkflowVersion }> {
  const response = await workflowRequest(() =>
    api.post(`${workflowCollectionPath()}/${workflowId}/versions`, data)
  );
  return response.data;
}

// Update version metadata
export async function updateWorkflowVersion(
  workflowId: string,
  version: number,
  data: { name?: string; tag?: string; description?: string }
): Promise<{ message: string; version: WorkflowVersion }> {
  const response = await workflowRequest(() =>
    api.put(
      `${workflowCollectionPath()}/${workflowId}/versions/${version}`,
      data
    )
  );
  return response.data;
}

// Restore a previous version
export async function restoreWorkflowVersion(
  workflowId: string,
  version: number
): Promise<{ message: string; version: WorkflowVersion; workflow: Workflow }> {
  const response = await workflowRequest(() =>
    api.post(
      `${workflowCollectionPath()}/${workflowId}/versions/${version}/restore`
    )
  );
  return response.data;
}

// Compare two versions
export async function compareWorkflowVersions(
  workflowId: string,
  v1: number,
  v2: number
): Promise<VersionDiff> {
  const response = await workflowRequest(() =>
    api.get(
      `${workflowCollectionPath()}/${workflowId}/versions/compare?v1=${v1}&v2=${v2}`
    )
  );
  return response.data;
}

export async function listLegacyWorkflows(): Promise<Workflow[]> {
  if (!workflowWorkspaceId()) return [];
  const response = await workflowRequest(() =>
    api.get(`${workflowCollectionPath()}/legacy`)
  );
  return response.data.workflows || [];
}

export async function migrateWorkflow(
  workflowId: string
): Promise<{ workflow: Workflow }> {
  if (!workflowWorkspaceId())
    throw new Error("Select a target workspace first.");
  const response = await workflowRequest(() =>
    api.post(`${workflowCollectionPath()}/migrate`, { workflow_id: workflowId })
  );
  return response.data;
}
