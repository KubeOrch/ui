export type CostDataStatus =
  | "available"
  | "unavailable"
  | "stale"
  | "unauthorized"
  | "unmapped"
  | "unknown";
export interface ApplicationComponent {
  nodeId: string;
  componentLabel: string;
}
export interface ApplicationManifestExport {
  workspaceId: string;
  applicationId: string;
  environmentId: string;
  revision: string;
  components: ApplicationComponent[];
  manifests: Record<string, unknown>[];
  yaml: string;
}
export interface CostWindow {
  start: string;
  end: string;
}
export interface CostEfficiency {
  status: CostDataStatus;
  totalEfficiency?: number;
  cpuEfficiency?: number;
  ramEfficiency?: number;
  requestCost?: number;
  usageCost?: number;
}
export interface ObservedCosts {
  status: CostDataStatus;
  currency: string;
  source: {
    provider: string;
    version?: string;
    queryPath: string;
    queryWindow: CostWindow;
    retrievedAt: string;
    queryParameters: Record<string, string>;
    attributionDimensions: string[];
  };
  items: {
    attribution: {
      status: CostDataStatus;
      workspaceId?: string;
      application?: string;
      environment?: string;
      component?: string;
      release?: string;
    };
    cost: number;
    currency: string;
    efficiency: CostEfficiency;
  }[];
  summary: {
    status: CostDataStatus;
    totalCost: number;
    currency: string;
    allocationCount: number;
    efficiency: CostEfficiency;
  };
  sevenDay?: {
    status: CostDataStatus;
    currentCost?: number;
    previousCost?: number;
    change?: number;
    changePercent?: number;
    currency: string;
    currentWindow: CostWindow;
    previousWindow: CostWindow;
  };
}
export interface ApplicationCostResponse {
  workspaceId: string;
  applicationId: string;
  environmentId: string;
  integrationId: string;
  costs: ObservedCosts;
  components: (ApplicationComponent & {
    status: CostDataStatus;
    cost?: number;
  })[];
  unmappedComponentCount: number;
}
export interface CostIntegration {
  id: string;
  workspaceId: string;
  name: string;
  provider: string;
  status:
    | "healthy"
    | "degraded"
    | "disconnected"
    | "unauthorized"
    | "unsupported";
  credentialConfigured: boolean;
  capabilities?: string[];
  transport?: "direct" | "agent";
  environmentId?: string;
}
