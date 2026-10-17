import { z } from "zod";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { workflowSessionIdentity } from "@/lib/workflow-identity";
import { decodeAgentEvidenceJSON } from "./agent-evidence";

export const USAGE_FAMILIES = [
  "members",
  "environments",
  "applications",
  "api_tokens",
  "agent_registrations",
  "integrations",
  "artifacts",
  "releases",
  "plans",
  "build_jobs",
  "import_jobs",
  "build_publications",
  "desired_revisions",
  "inbox_recipients",
] as const;
export const USAGE_LABELS: Record<(typeof USAGE_FAMILIES)[number], string> = {
  members: "Members",
  environments: "Environments",
  applications: "Applications",
  api_tokens: "API tokens",
  agent_registrations: "Agent registrations",
  integrations: "Integrations",
  artifacts: "Artifacts",
  releases: "Releases",
  plans: "Plans",
  build_jobs: "Build history",
  import_jobs: "Import history",
  build_publications: "Build publications",
  desired_revisions: "Desired revisions",
  inbox_recipients: "Inbox recipients",
};
const invalid = () =>
  new Error("Current workspace usage could not be verified.");
const count = z.number().int().min(0).max(1e6);
const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/)
  .refine(
    value =>
      Number.isFinite(Date.parse(value)) &&
      new Date(Date.parse(value)).toISOString().slice(0, 19) ===
        value.slice(0, 19)
  );
const schema = z
  .object({
    schemaVersion: z.literal("kubeorch.workspace-usage.v1"),
    workspaceId: z.string().regex(/^(?!0{24}$)[0-9a-f]{24}$/),
    profile: z.literal("kubeorch.metadata-admission.v1"),
    profileHash: z.string().regex(/^[0-9a-f]{64}$/),
    revision: z.number().int().min(1).max(9e15),
    capturedAt: timestamp,
    activatedAt: timestamp,
    families: z
      .array(
        z
          .object({
            family: z.enum(USAGE_FAMILIES),
            limit: count,
            committed: count,
            pending: count,
            remaining: count,
            overLimit: z.boolean(),
          })
          .strict()
      )
      .length(USAGE_FAMILIES.length),
    boundaries: z.tuple([
      z.literal("metadata_admission_only"),
      z.literal("activation_baseline_excludes_previously_deleted_history"),
      z.literal("no_eviction_or_pending_expiry"),
      z.literal("execution_rate_audit_storage_budgets_remaining"),
    ]),
  })
  .strict();
export type WorkspaceUsage = z.infer<typeof schema>;
export function parseWorkspaceUsage(
  raw: unknown,
  workspaceId: string,
  now = Date.now()
): WorkspaceUsage {
  const result = schema.safeParse(raw);
  if (!result.success) throw invalid();
  const value = result.data;
  if (
    value.workspaceId !== workspaceId ||
    new Set(value.families.map(row => row.family)).size !==
      USAGE_FAMILIES.length ||
    Date.parse(value.capturedAt) < now - 120000 ||
    Date.parse(value.capturedAt) > now + 5000 ||
    Date.parse(value.activatedAt) > Date.parse(value.capturedAt)
  )
    throw invalid();
  for (const row of value.families) {
    const used = row.committed + row.pending;
    if (
      used > 1e6 ||
      row.remaining !== Math.max(row.limit - used, 0) ||
      row.overLimit !== used > row.limit
    )
      throw invalid();
  }
  return value;
}
function identity(workspace: string): string {
  const auth = useAuthStore.getState(),
    selection = useWorkspaceStore.getState();
  if (
    !auth.isAuthenticated ||
    !auth.token ||
    !auth.user?.id ||
    typeof window === "undefined"
  )
    throw invalid();
  const requested = new URLSearchParams(window.location.search).get(
    "workspaceId"
  );
  if (
    (requested && requested !== workspace) ||
    (!requested &&
      (selection.userId !== auth.user.id ||
        selection.activeWorkspaceId !== workspace))
  )
    throw invalid();
  return `${workflowSessionIdentity()}:${workspace}:${selection.activeWorkspaceId}:${window.location.pathname}:${window.location.search}`;
}
export async function getWorkspaceUsage(
  workspaceId: string,
  signal: AbortSignal
): Promise<WorkspaceUsage> {
  const captured = identity(workspaceId);
  const response = await api.get(
    `/workspaces/${encodeURIComponent(workspaceId)}/usage`,
    { signal, transformResponse: [(value: unknown) => value] }
  );
  if (signal.aborted || captured !== identity(workspaceId)) throw invalid();
  return parseWorkspaceUsage(
    decodeAgentEvidenceJSON(response.data),
    workspaceId
  );
}
