import api from "@/lib/api";
export interface UntrustedText {
  value: string;
  trust: "untrusted";
}
export interface ContextComponent {
  ref: string;
  nodeId: UntrustedText;
  kind: string;
  name?: UntrustedText;
  namespace?: UntrustedText;
  desiredReplicas?: number;
  status: string;
  reason?: string;
}
export interface ReadOnlyContext {
  schemaVersion: "kubeorch.context.v1";
  workspaceId: string;
  environmentId: string;
  applicationId: string;
  applicationName: UntrustedText;
  revision: string;
  generatedAt: string;
  availability: "available" | "stale" | "unavailable";
  reasons: string[];
  components: ContextComponent[];
  sources: {
    ref: string;
    clusterId: string;
    namespace: UntrustedText;
    status: string;
    stale: boolean;
    receivedAt?: string;
  }[];
  observations: {
    ref: string;
    sourceRef: string;
    componentRef?: string;
    resource: string;
    name: UntrustedText;
    namespace: UntrustedText;
    observedAt: string;
    stale: boolean;
    facts: Record<string, string | number>;
  }[];
  evidence: { ref: string; type: string; origin: string }[];
  boundaries: string[];
}
export interface ReadOnlyInsights {
  schemaVersion: "kubeorch.insights.v1";
  engine: "deterministic-evidence";
  rulesVersion: string;
  mode: "explain" | "diagnose";
  context: ReadOnlyContext;
  findings: {
    code: string;
    severity: string;
    summary: string;
    evidenceRefs: string[];
    nextChecks: string[];
  }[];
  checks: string[];
  notChecked: string[];
  provider: { status: "unavailable"; reason: "not_configured" };
}
export async function getApplicationInsights(
  workspace: string,
  application: string,
  mode: "explain" | "diagnose",
  componentId?: string
): Promise<ReadOnlyInsights> {
  return (
    await api.get(
      `/workspaces/${encodeURIComponent(workspace)}/applications/${encodeURIComponent(application)}/${mode}`,
      { params: componentId ? { componentId } : {} }
    )
  ).data;
}
