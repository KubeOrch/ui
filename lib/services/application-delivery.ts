import api from "@/lib/api";
import type {
  ApplicationManifestExport,
  ApplicationCostResponse,
  CostIntegration,
  CostWindow,
} from "@/lib/types/application-delivery";

function deliveryError(error: unknown): Error {
  const response = (
    error as {
      response?: {
        status?: number;
        data?: { title?: string; detail?: string };
      };
    }
  )?.response;
  if (response?.data && typeof response.data.title === "string")
    return new Error(
      `${response.data.title}${typeof response.data.detail === "string" && response.data.detail ? `: ${response.data.detail}` : ""}`
    );
  if (response?.status === 403)
    return new Error("Permission denied for this application.");
  return error instanceof Error
    ? error
    : new Error("Application data is unavailable.");
}

function applicationPath(workspaceId: string, applicationId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId)}/applications/${encodeURIComponent(applicationId)}`;
}
export async function exportApplicationManifests(
  workspaceId: string,
  applicationId: string
): Promise<ApplicationManifestExport> {
  try {
    return (
      await api.get<ApplicationManifestExport>(
        `${applicationPath(workspaceId, applicationId)}/manifests`
      )
    ).data;
  } catch (error) {
    throw deliveryError(error);
  }
}
export async function listCostIntegrations(
  workspaceId: string
): Promise<CostIntegration[]> {
  try {
    return (
      await api.get<{ items: CostIntegration[] }>(
        `/workspaces/${encodeURIComponent(workspaceId)}/integrations`
      )
    ).data.items;
  } catch (error) {
    throw deliveryError(error);
  }
}
export async function getApplicationCosts(
  workspaceId: string,
  applicationId: string,
  integrationId: string,
  window: CostWindow
): Promise<ApplicationCostResponse> {
  try {
    return (
      await api.get<ApplicationCostResponse>(
        `${applicationPath(workspaceId, applicationId)}/costs`,
        { params: { integrationId, ...window, limit: 500, sevenDay: true } }
      )
    ).data;
  } catch (error) {
    throw deliveryError(error);
  }
}

export function downloadApplicationManifests(
  result: ApplicationManifestExport
) {
  const url = URL.createObjectURL(
    new Blob([result.yaml], { type: "application/yaml;charset=utf-8" })
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `application-${result.applicationId}-${result.revision}.yaml`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
