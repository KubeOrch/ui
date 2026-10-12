import api from "@/lib/api";

export interface AgentResource {
  group: string;
  version: "v1";
  resource: string;
}
export interface AgentRegistration {
  id: string;
  namespace: string;
  resources: AgentResource[];
  environmentId: string;
}
export interface AgentEnrollment {
  registration: AgentRegistration;
  enrollmentSecret: string;
}
export interface InstallationInput {
  endpoint: string;
  releaseName: string;
  installationNamespace: string;
  imageRepository: string;
  imageDigest: string;
  tlsSecretName: string;
  enrollmentSecretName: string;
  controlPlaneCIDRs: string[];
  kubeAPICIDRs: string[];
  controlPlanePort: number;
  kubeAPIPort: number;
}
export interface InstallationPreview {
  helmValues: Record<string, unknown>;
  rbacYaml: string;
  command: string;
  certificateIdentity: string;
  secretInstructions: string;
}
export const OBSERVE_RESOURCES: AgentResource[] = [
  ...[
    "pods",
    "services",
    "configmaps",
    "persistentvolumeclaims",
    "endpoints",
    "events",
  ].map(resource => ({ group: "", version: "v1" as const, resource })),
  ...["deployments", "replicasets", "statefulsets", "daemonsets"].map(
    resource => ({ group: "apps", version: "v1" as const, resource })
  ),
  ...["jobs", "cronjobs"].map(resource => ({
    group: "batch",
    version: "v1" as const,
    resource,
  })),
  { group: "networking.k8s.io", version: "v1", resource: "ingresses" },
];
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/agent-registrations`;
export const agentInstallationApi = {
  create: async (
    workspace: string,
    input: {
      name: string;
      environmentId: string;
      namespace: string;
      resources: AgentResource[];
    }
  ) =>
    (
      await api.post<AgentEnrollment>(root(workspace), {
        ...input,
        capabilities: ["observe"],
      })
    ).data,
  preview: async (
    workspace: string,
    registration: string,
    input: InstallationInput
  ) =>
    (
      await api.post<InstallationPreview>(
        `${root(workspace)}/${encodeURIComponent(registration)}/installation-preview`,
        input
      )
    ).data,
  revoke: async (workspace: string, registration: string) => {
    await api.post(
      `${root(workspace)}/${encodeURIComponent(registration)}/revoke`
    );
  },
};
