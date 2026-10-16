import type {
  Workflow,
  WorkflowMetadata,
  WorkflowVersion,
  WorkflowPage,
  LegacyWorkflow,
  LegacyWorkflowPage,
  VersionsResponse,
} from "@/lib/services/workflow";
import { workflowNodeTypes } from "@/lib/workflow-graph";
type Binding = { id?: string; environmentId: string; namespace: string };
const invalid = () =>
  new Error(
    "Workflow response identity or authority is unavailable. Reload current access."
  );
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max: number, required = false): value is string =>
  typeof value === "string" &&
  value.length <= max &&
  !value.includes("\0") &&
  (!required || value.trim().length > 0);
const number = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;
const date = (value: unknown) =>
  text(value, 64, true) && Number.isFinite(Date.parse(value));
function pageInfo(value: unknown) {
  if (
    !record(value) ||
    typeof value.hasMore !== "boolean" ||
    (value.nextCursor !== null && !text(value.nextCursor, 2048, true)) ||
    (value.hasMore ? !value.nextCursor : value.nextCursor !== null)
  )
    throw invalid();
}
export function workflowMetadata(
  value: unknown,
  binding?: Binding
): WorkflowMetadata {
  if (
    !record(value) ||
    !text(value.id, 128, true) ||
    !text(value.workspace_id, 128, true) ||
    !text(value.environmentId, 128, true) ||
    !text(value.namespace, 63, true) ||
    !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(value.namespace) ||
    !number(value.revision, 1, 512) ||
    !number(value.current_version, 1, 100) ||
    !text(value.name, 200, true) ||
    !text(value.description, 8192) ||
    !["draft", "published", "archived"].includes(value.status as string) ||
    typeof value.can_edit !== "boolean" ||
    (value.status === "archived" && value.can_edit) ||
    !text(value.owner_id, 128, true) ||
    !date(value.created_at) ||
    !date(value.updated_at) ||
    Date.parse(value.updated_at as string) <
      Date.parse(value.created_at as string)
  )
    throw invalid();
  if (
    binding &&
    ((binding.id && binding.id !== value.id) ||
      binding.environmentId !== value.environmentId ||
      binding.namespace !== value.namespace)
  )
    throw invalid();
  return value as unknown as WorkflowMetadata;
}
function graph(value: Record<string, unknown>, namespace: string) {
  if (
    !Array.isArray(value.nodes) ||
    value.nodes.length > 128 ||
    !Array.isArray(value.edges) ||
    value.edges.length > 256
  )
    throw invalid();
  const nodes = new Set<string>();
  const edges = new Set<string>();
  for (const node of value.nodes) {
    if (
      !record(node) ||
      !text(node.id, 128, true) ||
      nodes.has(node.id) ||
      !workflowNodeTypes.has(node.type as string) ||
      !record(node.position) ||
      !Number.isFinite(node.position.x) ||
      !Number.isFinite(node.position.y) ||
      !record(node.data) ||
      node.data.namespace !== namespace
    )
      throw invalid();
    nodes.add(node.id);
  }
  for (const edge of value.edges) {
    if (
      !record(edge) ||
      !text(edge.id, 128, true) ||
      edges.has(edge.id) ||
      !text(edge.source, 128, true) ||
      !text(edge.target, 128, true) ||
      !nodes.has(edge.source) ||
      !nodes.has(edge.target)
    )
      throw invalid();
    edges.add(edge.id);
  }
}
export function workflowDefinition(
  value: unknown,
  binding?: Binding
): Workflow {
  const metadata = workflowMetadata(value, binding);
  if (!record(value) || value.cluster_id !== "") throw invalid();
  graph(value, metadata.namespace);
  return value as unknown as Workflow;
}
export function workflowSnapshot(
  value: unknown,
  parent: WorkflowMetadata,
  version?: number
): WorkflowVersion {
  if (
    !record(value) ||
    !text(value.id, 128, true) ||
    value.workspace_id !== parent.workspace_id ||
    value.workflow_id !== parent.id ||
    value.environmentId !== parent.environmentId ||
    value.namespace !== parent.namespace ||
    !number(value.version, 1, parent.current_version) ||
    (version !== undefined && value.version !== version) ||
    !date(value.created_at) ||
    !text(value.created_by, 128, true) ||
    !text(value.description, 8192) ||
    (value.name !== undefined && !text(value.name, 200)) ||
    (value.tag !== undefined && !text(value.tag, 100)) ||
    (value.restored_from !== undefined &&
      !number(value.restored_from, 1, value.version - 1))
  )
    throw invalid();
  graph(value, parent.namespace);
  return value as unknown as WorkflowVersion;
}
export function workflowMetadataPage(value: unknown): WorkflowPage {
  if (
    !record(value) ||
    !Array.isArray(value.workflows) ||
    value.workflows.length > 20
  )
    throw invalid();
  pageInfo(value.pageInfo);
  value.workflows.forEach(item => workflowMetadata(item));
  if (
    new Set(value.workflows.map(item => item.id)).size !==
    value.workflows.length
  )
    throw invalid();
  return value as unknown as WorkflowPage;
}
export function workflowLegacyMetadata(value: unknown): LegacyWorkflow {
  if (
    !record(value) ||
    !text(value.id, 128, true) ||
    !date(value.created_at) ||
    !date(value.updated_at) ||
    !number(value.revision, 0, 1) ||
    !["unassigned", "unattributed", "quarantined", "archived"].includes(
      value.status as string
    ) ||
    (value.status === "archived" && value.revision !== 1)
  )
    throw invalid();
  return value as unknown as LegacyWorkflow;
}
export function workflowLegacyPage(value: unknown): LegacyWorkflowPage {
  if (
    !record(value) ||
    !Array.isArray(value.workflows) ||
    value.workflows.length > 20
  )
    throw invalid();
  pageInfo(value.pageInfo);
  value.workflows.forEach(workflowLegacyMetadata);
  if (
    new Set(value.workflows.map(item => item.id)).size !==
    value.workflows.length
  )
    throw invalid();
  return value as unknown as LegacyWorkflowPage;
}
export function workflowSnapshotPage(
  value: unknown,
  parent: WorkflowMetadata,
  page: number,
  limit: number
): VersionsResponse {
  if (
    !record(value) ||
    !Array.isArray(value.versions) ||
    value.versions.length > limit ||
    value.page !== page ||
    value.limit !== limit ||
    !number(value.total, 0, 100) ||
    value.total !== parent.current_version ||
    value.versions.length !==
      Math.max(0, Math.min(limit, value.total - (page - 1) * limit))
  )
    throw invalid();
  value.versions.forEach(item => workflowSnapshot(item, parent));
  if (
    new Set(value.versions.map(item => item.version)).size !==
    value.versions.length
  )
    throw invalid();
  return value as unknown as VersionsResponse;
}
