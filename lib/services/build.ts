import api from "@/lib/api";

export type BuildStatus =
  | "queued"
  | "running"
  | "publishing"
  | "completed"
  | "failed"
  | "cancelled";
export interface BuildPublication {
  artifactId?: string;
  releaseId?: string;
  planId?: string;
  desiredRevision?: string;
  status: "ready-for-review" | "unavailable";
  reason?: string;
}
export interface Build {
  id: string;
  workspaceId: string;
  applicationId: string;
  environmentId: string;
  componentId: string;
  applicationRevision: number;
  sourceUrl: string;
  sourceCommit: string;
  contextPath: string;
  dockerfilePath: string;
  registryId: string;
  registryRevision: number;
  imageRepository: string;
  status: BuildStatus;
  stage: string;
  revision: number;
  events: { stage: string; code: string; at: string }[];
  image?: string;
  imageDigest?: string;
  failureCode?: string;
  publication?: BuildPublication;
  createdAt: string;
  updatedAt: string;
}
export interface StartBuildRequest {
  componentId: string;
  sourceUrl: string;
  sourceCommit: string;
  contextPath: string;
  dockerfilePath: string;
  registryCredential: { kind: "registry"; id: string; revision: number };
  imageRepository: string;
  expectedApplicationRevision: number;
}
export interface BuildRegistry {
  id: string;
  workspaceId: string;
  name: string;
  registryType: "dockerhub" | "ghcr" | "custom";
  registryUrl?: string;
  status: string;
  revision: number;
  credentialsConfigured: boolean;
  requiresCredentialReplacement: boolean;
}
export interface BuildPlan {
  id: string;
  workspaceId: string;
  applicationId: string;
  environmentId: string;
  desiredRevision: string;
  source: string;
  diffSummary: string;
  evidenceSummary?: string;
  status: string;
  validation: { status: string; summary?: string };
  cost: { status: string; summary?: string };
  policy: { status: string; summary?: string; selfApprovalForbidden: boolean };
}
const path = (workspaceId: string, applicationId: string) =>
  `/workspaces/${encodeURIComponent(workspaceId)}/applications/${encodeURIComponent(applicationId)}/builds`;
const checkBuild = (
  build: Build,
  workspaceId: string,
  applicationId: string,
  id?: string
) => {
  if (
    !build ||
    build.workspaceId !== workspaceId ||
    build.applicationId !== applicationId ||
    (id && build.id !== id)
  )
    throw new Error("Build does not match the current application.");
  return build;
};
export async function startBuild(
  workspaceId: string,
  applicationId: string,
  request: StartBuildRequest,
  key: string,
  signal?: AbortSignal
): Promise<Build> {
  const { data } = await api.post<Build>(
    path(workspaceId, applicationId),
    request,
    { headers: { "Idempotency-Key": key }, signal }
  );
  return checkBuild(data, workspaceId, applicationId);
}
export async function listBuilds(
  workspaceId: string,
  applicationId: string,
  cursor = "",
  signal?: AbortSignal
): Promise<{ items: Build[]; nextCursor: string | null }> {
  const { data } = await api.get<{ items: Build[]; nextCursor: string | null }>(
    path(workspaceId, applicationId),
    { params: { limit: 25, ...(cursor ? { cursor } : {}) }, signal }
  );
  if (!data || !Array.isArray(data.items))
    throw new Error("Build list could not be verified.");
  data.items.forEach(build => checkBuild(build, workspaceId, applicationId));
  return data;
}
export async function getBuild(
  workspaceId: string,
  applicationId: string,
  buildId: string,
  signal?: AbortSignal
): Promise<Build> {
  const { data } = await api.get<Build>(
    `${path(workspaceId, applicationId)}/${encodeURIComponent(buildId)}`,
    { signal }
  );
  return checkBuild(data, workspaceId, applicationId, buildId);
}
export async function cancelBuild(
  workspaceId: string,
  applicationId: string,
  buildId: string,
  revision: number,
  signal?: AbortSignal
): Promise<Build> {
  const { data } = await api.post<Build>(
    `${path(workspaceId, applicationId)}/${encodeURIComponent(buildId)}/cancel`,
    undefined,
    {
      headers: { "If-Match": String(revision) },
      signal,
    }
  );
  return checkBuild(data, workspaceId, applicationId, buildId);
}
export async function publishBuild(
  workspaceId: string,
  applicationId: string,
  buildId: string,
  revision: number,
  signal?: AbortSignal
): Promise<Build> {
  const { data } = await api.post<Build>(
    `${path(workspaceId, applicationId)}/${encodeURIComponent(buildId)}/publish`,
    undefined,
    {
      headers: { "If-Match": String(revision) },
      signal,
    }
  );
  return checkBuild(data, workspaceId, applicationId, buildId);
}
export async function listWorkspaceBuildRegistries(
  workspaceId: string
): Promise<BuildRegistry[]> {
  const { data } = await api.get<{ registries: BuildRegistry[] }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/registries`
  );
  if (
    !data ||
    !Array.isArray(data.registries) ||
    data.registries.some(registry => registry.workspaceId !== workspaceId)
  )
    throw new Error("Registry connections do not match the current workspace.");
  return data.registries;
}
export async function getBuildPlan(
  workspaceId: string,
  applicationId: string,
  planId: string
): Promise<BuildPlan> {
  const { data } = await api.get<BuildPlan>(
    `/workspaces/${encodeURIComponent(workspaceId)}/plans/${encodeURIComponent(planId)}`
  );
  if (
    !data ||
    data.id !== planId ||
    data.workspaceId !== workspaceId ||
    data.applicationId !== applicationId
  )
    throw new Error("Plan does not match the current application.");
  return data;
}
export function isBuildTerminal(status: BuildStatus): boolean {
  return ["completed", "failed", "cancelled"].includes(status);
}
export function isBuildInProgress(status: BuildStatus): boolean {
  return ["queued", "running", "publishing"].includes(status);
}
