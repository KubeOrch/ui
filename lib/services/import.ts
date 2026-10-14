import api from "@/lib/api";
import type { Application, Environment } from "@/lib/types/platform";

export const MAX_COMPOSE_BYTES = 256 * 1024;
export class ImportInputError extends Error {}
export const importWarnings: Record<string, string> = {
  DRAFT_ONLY_REVIEW_REQUIRED:
    "These resources are drafts requiring review; no deployment has been performed.",
  IMAGE_CONTENT_NOT_VERIFIED:
    "Image contents and provenance were not inspected, including digest references.",
  IMAGE_TAG_MUTABLE: "At least one image uses a mutable tag.",
  DEPENDENCY_ORDER_NOT_ENFORCED:
    "Compose dependency order is not enforced by the draft resources.",
  COMPOSE_PROJECT_NAME_NOT_APPLIED:
    "The Compose project name is not applied to draft resources.",
};
export type ImportStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";
export interface ImportAnalysis {
  digest: string;
  sourceSHA256: string;
  detectedType: string;
  namespace: string;
  services: {
    name: string;
    image: string;
    immutableImage: boolean;
    replicas: number;
    ports: { containerPort: number; protocol: string }[];
    dependsOn: string[];
  }[];
  warnings: string[];
  draftManifests: {
    serviceName: string;
    kind: string;
    manifest: Record<string, unknown>;
  }[];
}
export interface WorkspaceImport {
  id: string;
  workspaceId: string;
  environmentId: string;
  createdBy: string;
  namespace: string;
  fileName: string;
  sourceSHA256: string;
  status: ImportStatus;
  stage: string;
  revision: number;
  cancelRequested: boolean;
  failureCode?: string;
  analysis?: ImportAnalysis;
  draftApplicationId?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}
export interface LegacyImport {
  id: string;
  revision: number;
  createdAt: string;
}
export interface StartImportRequest {
  environmentId: string;
  namespace: string;
  fileName: string;
  fileContent: string;
}
export interface ImportDraftRequest {
  name: string;
  description: string;
  analysisDigest: string;
}
export interface ImportPage {
  items: WorkspaceImport[];
  pageInfo: { nextCursor: string | null; hasMore: boolean };
}
export interface ImportEnvironmentPage {
  items: Environment[];
  pageInfo: { nextCursor: string | null; hasMore: boolean };
}
const path = (workspaceId: string) =>
  `/workspaces/${encodeURIComponent(workspaceId)}/imports`;
const digest = /^[a-f0-9]{64}$/;
const statuses: ImportStatus[] = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
];
function checkedPageInfo(page: ImportPage["pageInfo"] | undefined) {
  return (
    !!page &&
    typeof page.hasMore === "boolean" &&
    (page.hasMore
      ? typeof page.nextCursor === "string" &&
        page.nextCursor.length > 0 &&
        page.nextCursor.length <= 4096
      : page.nextCursor === null)
  );
}

function checkedJob(
  job: WorkspaceImport,
  workspaceId: string,
  id?: string
): WorkspaceImport {
  if (
    !job ||
    job.workspaceId !== workspaceId ||
    (id && job.id !== id) ||
    typeof job.id !== "string" ||
    !job.id ||
    typeof job.environmentId !== "string" ||
    !job.environmentId ||
    typeof job.namespace !== "string" ||
    typeof job.fileName !== "string" ||
    !digest.test(job.sourceSHA256) ||
    !statuses.includes(job.status) ||
    !Number.isSafeInteger(job.revision) ||
    job.revision < 1 ||
    typeof job.cancelRequested !== "boolean"
  )
    throw new Error("Import does not match the current workspace.");
  if (
    job.analysis &&
    (!digest.test(job.analysis.digest) ||
      job.analysis.sourceSHA256 !== job.sourceSHA256 ||
      job.analysis.namespace !== job.namespace ||
      job.analysis.detectedType !== "bounded-compose-v1" ||
      !Array.isArray(job.analysis.services) ||
      job.analysis.services.length === 0 ||
      job.analysis.services.length > 32 ||
      job.analysis.services.some(
        service =>
          !service ||
          typeof service.name !== "string" ||
          typeof service.image !== "string" ||
          typeof service.immutableImage !== "boolean" ||
          !Number.isSafeInteger(service.replicas) ||
          !Array.isArray(service.ports) ||
          !Array.isArray(service.dependsOn) ||
          !service.dependsOn.every(name => typeof name === "string") ||
          service.ports.some(
            port =>
              !port ||
              !Number.isSafeInteger(port.containerPort) ||
              port.containerPort < 1 ||
              port.containerPort > 65535 ||
              !["TCP", "UDP"].includes(port.protocol)
          )
      ) ||
      !Array.isArray(job.analysis.warnings) ||
      job.analysis.warnings.length > 5 ||
      !job.analysis.warnings.every(
        value =>
          typeof value === "string" && Object.hasOwn(importWarnings, value)
      ) ||
      !job.analysis.warnings.includes("DRAFT_ONLY_REVIEW_REQUIRED") ||
      !job.analysis.warnings.includes("IMAGE_CONTENT_NOT_VERIFIED") ||
      !Array.isArray(job.analysis.draftManifests) ||
      job.analysis.draftManifests.length > 64 ||
      job.analysis.draftManifests.some(
        item =>
          !item ||
          typeof item.serviceName !== "string" ||
          !["Deployment", "Service"].includes(item.kind) ||
          !item.manifest ||
          typeof item.manifest !== "object" ||
          Array.isArray(item.manifest)
      ))
  )
    throw new Error("Import analysis could not be verified.");
  return job;
}
function checkedEnvelope(
  data: { workspaceId: string; import: WorkspaceImport },
  workspaceId: string,
  id?: string
) {
  if (!data || data.workspaceId !== workspaceId)
    throw new Error("Import response does not match the current workspace.");
  return checkedJob(data.import, workspaceId, id);
}
function mutationOptions(key: string, signal?: AbortSignal, revision?: number) {
  return {
    signal,
    headers: {
      "Idempotency-Key": key,
      ...(revision === undefined ? {} : { "If-Match": String(revision) }),
    },
  };
}
export async function listImports(
  workspaceId: string,
  cursor: string,
  signal?: AbortSignal
): Promise<ImportPage> {
  const { data } = await api.get<ImportPage & { workspaceId: string }>(
    path(workspaceId),
    { signal, params: { limit: 25, ...(cursor ? { cursor } : {}) } }
  );
  if (
    !data ||
    data.workspaceId !== workspaceId ||
    !Array.isArray(data.items) ||
    data.items.length > 25 ||
    !checkedPageInfo(data.pageInfo)
  )
    throw new Error("Import list could not be verified.");
  data.items.forEach(job => checkedJob(job, workspaceId));
  return data;
}
export async function getImport(
  workspaceId: string,
  id: string,
  signal?: AbortSignal
): Promise<WorkspaceImport> {
  const { data } = await api.get<{
    workspaceId: string;
    import: WorkspaceImport;
  }>(`${path(workspaceId)}/${encodeURIComponent(id)}`, { signal });
  return checkedEnvelope(data, workspaceId, id);
}
export async function startImport(
  workspaceId: string,
  request: StartImportRequest,
  key: string,
  signal?: AbortSignal
): Promise<WorkspaceImport> {
  const { data } = await api.post<{
    workspaceId: string;
    import: WorkspaceImport;
  }>(path(workspaceId), request, mutationOptions(key, signal));
  const job = checkedEnvelope(data, workspaceId);
  if (
    job.environmentId !== request.environmentId ||
    job.namespace !== request.namespace
  )
    throw new Error("Import target does not match the submitted target.");
  return job;
}
export async function listLegacyImports(
  workspaceId: string,
  signal?: AbortSignal
): Promise<LegacyImport[]> {
  const { data } = await api.get<{
    workspaceId: string;
    items: LegacyImport[];
  }>(`${path(workspaceId)}/legacy`, { signal });
  if (
    !data ||
    data.workspaceId !== workspaceId ||
    !Array.isArray(data.items) ||
    data.items.length > 100 ||
    data.items.some(
      item =>
        !item.id || !Number.isSafeInteger(item.revision) || item.revision < 0
    )
  )
    throw new Error("Personal import list could not be verified.");
  return data.items;
}
export async function migrateImport(
  workspaceId: string,
  legacy: LegacyImport,
  request: StartImportRequest,
  key: string,
  signal?: AbortSignal
): Promise<WorkspaceImport> {
  const { data } = await api.post<{
    workspaceId: string;
    import: WorkspaceImport;
  }>(
    `${path(workspaceId)}/migrate`,
    { ...request, legacyId: legacy.id },
    mutationOptions(key, signal, legacy.revision)
  );
  const job = checkedEnvelope(data, workspaceId, legacy.id);
  if (
    job.environmentId !== request.environmentId ||
    job.namespace !== request.namespace
  )
    throw new Error("Import target does not match the submitted target.");
  return job;
}
export async function cancelImport(
  workspaceId: string,
  job: WorkspaceImport,
  key: string,
  signal?: AbortSignal
): Promise<WorkspaceImport> {
  const { data } = await api.post<{
    workspaceId: string;
    import: WorkspaceImport;
  }>(
    `${path(workspaceId)}/${encodeURIComponent(job.id)}/cancel`,
    {},
    mutationOptions(key, signal, job.revision)
  );
  return checkedEnvelope(data, workspaceId, job.id);
}
export async function createImportDraft(
  workspaceId: string,
  job: WorkspaceImport,
  request: ImportDraftRequest,
  key: string,
  signal?: AbortSignal
): Promise<{ import: WorkspaceImport; application: Application }> {
  const { data } = await api.post<{
    workspaceId: string;
    import: WorkspaceImport;
    application: Application;
  }>(
    `${path(workspaceId)}/${encodeURIComponent(job.id)}/draft`,
    request,
    mutationOptions(key, signal, job.revision)
  );
  const result = checkedEnvelope(data, workspaceId, job.id);
  if (
    !data.application ||
    data.application.workspaceId !== workspaceId ||
    data.application.environmentId !== job.environmentId ||
    data.application.id !== result.draftApplicationId ||
    !["draft", "archived"].includes(data.application.status)
  )
    throw new Error("Application draft could not be verified.");
  return { import: result, application: data.application };
}
export async function listImportEnvironments(
  workspaceId: string,
  cursor: string,
  signal?: AbortSignal
): Promise<ImportEnvironmentPage> {
  const { data } = await api.get<ImportEnvironmentPage>(
    `/workspaces/${encodeURIComponent(workspaceId)}/environments`,
    { signal, params: { limit: 25, ...(cursor ? { cursor } : {}) } }
  );
  if (
    !data ||
    !Array.isArray(data.items) ||
    data.items.length > 25 ||
    !checkedPageInfo(data.pageInfo) ||
    data.items.some(item => item.workspaceId !== workspaceId)
  )
    throw new Error("Import environments do not match the current workspace.");
  return data;
}
export function isImportTerminal(status: ImportStatus) {
  return ["completed", "failed", "cancelled"].includes(status);
}
