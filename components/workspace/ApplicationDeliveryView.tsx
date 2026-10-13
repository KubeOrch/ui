"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import {
  downloadApplicationManifests,
  exportApplicationManifests,
  getApplicationCosts,
  listCostIntegrations,
} from "@/lib/services/application-delivery";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import type { Application } from "@/lib/types/platform";
import type {
  ApplicationCostResponse,
  CostIntegration,
} from "@/lib/types/application-delivery";
import { ReadState } from "./WorkspaceReadState";
import {
  ApplicationInsightsPanel,
  type InsightSelection,
} from "./ApplicationInsightsPanel";
import {
  ApplicationCostCanvas,
  desiredGraph,
  observedAmount,
} from "./ApplicationCostCanvas";

export function validCostIntegrations(
  items: CostIntegration[],
  application: Application
) {
  return items
    .filter(
      item =>
        item.workspaceId === application.workspaceId &&
        item.provider === "opencost" &&
        item.credentialConfigured &&
        (!item.environmentId ||
          item.environmentId === application.environmentId)
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}
function matchesApplication(
  response: {
    workspaceId: string;
    applicationId: string;
    environmentId: string;
  },
  application: Application
) {
  return (
    response.workspaceId === application.workspaceId &&
    response.applicationId === application.id &&
    response.environmentId === application.environmentId
  );
}
function CostSummary({ response }: { response: ApplicationCostResponse }) {
  const data = response.costs;
  const amountAvailable =
    (data.status === "available" || data.status === "stale") &&
    Number.isFinite(data.summary.totalCost);
  const comparison = data.sevenDay;
  const efficiency = data.summary.efficiency;
  return (
    <div className="space-y-3 text-sm">
      <Badge variant="outline">{data.status}</Badge>
      <p>
        Observed total:{" "}
        {amountAvailable
          ? observedAmount(data.summary.totalCost, data.currency)
          : "Unavailable"}
      </p>
      {data.status === "unmapped" && (
        <p>
          Canonical application and environment labels are missing. No
          unattributed amounts are included.
        </p>
      )}
      {data.status === "unavailable" && (
        <p>
          No observed allocation data for this application in the selected
          window.
        </p>
      )}
      {data.status === "stale" && (
        <p>
          Provider data is stale. The amount is from incomplete recent
          observations.
        </p>
      )}
      {data.status === "unauthorized" && <p>OpenCost authorization failed.</p>}
      <p>
        Efficiency:{" "}
        {efficiency.status === "available" &&
        typeof efficiency.totalEfficiency === "number" &&
        Number.isFinite(efficiency.totalEfficiency)
          ? `${(efficiency.totalEfficiency * 100).toFixed(1)}%`
          : "Unavailable"}
      </p>
      <p>
        Seven-day change:{" "}
        {comparison?.status === "available" &&
        typeof comparison.change === "number"
          ? `${observedAmount(comparison.change, comparison.currency)}${typeof comparison.changePercent === "number" ? ` (${comparison.changePercent.toFixed(1)}%)` : " (percentage unavailable: prior cost was zero)"}`
          : `Unavailable${comparison ? ` (${comparison.status})` : ""}`}
      </p>
      <p>
        Provider: {data.source.provider}
        {data.source.version ? ` ${data.source.version}` : ""}
      </p>
      <p>
        Window: {data.source.queryWindow.start} – {data.source.queryWindow.end}
      </p>
      <p>Retrieved: {data.source.retrievedAt}</p>
      {comparison && (
        <p>
          Prior window: {comparison.previousWindow.start} –{" "}
          {comparison.previousWindow.end}
        </p>
      )}
      {response.unmappedComponentCount > 0 && (
        <p>
          {response.unmappedComponentCount} observed allocation groups do not
          map to saved canvas nodes.
        </p>
      )}
    </div>
  );
}
export function ApplicationDeliveryView({
  application,
  scope,
  costAccess = true,
}: {
  application: Application;
  scope: string;
  costAccess?: boolean;
}) {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [selected, setSelected] = useState("");
  const [insightSelection, setInsightSelection] =
    useState<InsightSelection | null>(null);
  const [hours, setHours] = useState("24");
  const [refresh, setRefresh] = useState(0);
  const key = `${scope}:${application.workspaceId}:${application.id}:${application.environmentId}:${application.updatedAt}`;
  const generation = useRef({ key, value: 0 });
  if (generation.current.key !== key)
    generation.current = { key, value: generation.current.value + 1 };
  const exportKey = `${key}:view:${generation.current.value}`;
  const currentKey = useRef(exportKey);
  currentKey.current = exportKey;
  const [exportState, setExportState] = useState<{
    key: string;
    pending: boolean;
    error?: string;
    revision?: string;
  }>({ key: exportKey, pending: false });
  // Gate state during rendering: a scope change clears pending/error/revision immediately.
  const visibleExport = exportState.key === exportKey ? exportState : undefined;
  const exporting = visibleExport?.pending || false;
  const exportError = visibleExport?.error;
  const exportRevision = visibleExport?.revision;
  const readIntegrations = useCallback(
    () => listCostIntegrations(application.workspaceId),
    [application.workspaceId]
  );
  const integrations = useScopedRead(
    costAccess ? `${scope}:${application.workspaceId}:cost-integrations` : null,
    readIntegrations
  );
  const available = useMemo(
    () => validCostIntegrations(integrations.data || [], application),
    [integrations.data, application]
  );
  const integrationId = available.some(item => item.id === selected)
    ? selected
    : available[0]?.id;
  const window = useMemo(() => {
    const end = new Date();
    return {
      start: new Date(end.getTime() - Number(hours) * 3600000).toISOString(),
      end: end.toISOString(),
    };
  }, [hours, refresh, key, integrationId]);
  const readCosts = useCallback(async () => {
    const result = await getApplicationCosts(
      application.workspaceId,
      application.id,
      integrationId!,
      window
    );
    if (
      !matchesApplication(result, application) ||
      result.integrationId !== integrationId
    )
      throw new Error("Cost response does not match the active application.");
    return result;
  }, [application, integrationId, window]);
  const costs = useScopedRead(
    integrationId
      ? `${key}:${integrationId}:${window.start}:${window.end}`
      : null,
    readCosts
  );
  const exportManifests = async () => {
    const startedKey = exportKey;
    setExportState({ key: startedKey, pending: true });
    try {
      const result = await exportApplicationManifests(
        application.workspaceId,
        application.id
      );
      if (!active.current || currentKey.current !== startedKey) return;
      if (!matchesApplication(result, application))
        throw new Error(
          "Manifest response does not match the active application."
        );
      downloadApplicationManifests(result);
      setExportState({
        key: startedKey,
        pending: false,
        revision: result.revision,
      });
    } catch (error) {
      if (active.current && currentKey.current === startedKey)
        setExportState({
          key: startedKey,
          pending: false,
          error: getErrorMessage(error, "Unable to export managed manifests."),
        });
    }
  };
  const hasNodes = desiredGraph(application.desiredState).nodes.length > 0;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Managed manifests</CardTitle>
          <CardDescription>
            Export your saved application with labels that connect observed
            costs to its canvas components.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button onClick={exportManifests} disabled={exporting || !hasNodes}>
            {exporting ? "Generating manifests..." : "Export managed YAML"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Export generates configuration. Apply the manifests through your
            deployment process.
          </p>
          {!hasNodes && (
            <p className="text-sm">
              This definition has no managed canvas graph to export.
            </p>
          )}
          {exportError && <ReadState error message={exportError} />}
          {exportRevision && (
            <p className="text-sm">Exported revision: {exportRevision}</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Observed application cost</CardTitle>
          <CardDescription>
            Application and environment allocations from OpenCost.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!costAccess ? (
            <p className="text-sm">
              Observed costs are unavailable under the current environment and
              namespace grants.
            </p>
          ) : integrations.loading ? (
            <ReadState message="Loading OpenCost integrations..." />
          ) : integrations.error ? (
            <ReadState
              error
              message={integrations.error}
              retry={integrations.retry}
            />
          ) : !integrationId ? (
            <div className="space-y-2 text-sm">
              <p>
                No configured OpenCost allocation integration in this workspace
                and environment.
              </p>
              {integrations.data
                ?.filter(
                  item =>
                    item.workspaceId === application.workspaceId &&
                    item.provider === "opencost" &&
                    (!item.environmentId ||
                      item.environmentId === application.environmentId)
                )
                .map(item => (
                  <p key={item.id}>
                    {item.name}: {item.status}. Allocation capability has not
                    been verified.
                  </p>
                ))}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-3">
                <Select value={integrationId} onValueChange={setSelected}>
                  <SelectTrigger aria-label="OpenCost integration">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {available.map(item => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} (last check: {item.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={hours} onValueChange={setHours}>
                  <SelectTrigger aria-label="Cost query window">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">Last 24 hours</SelectItem>
                    <SelectItem value="168">Last 7 days</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  onClick={() => setRefresh(value => value + 1)}
                >
                  Refresh costs
                </Button>
              </div>
              {costs.loading ? (
                <ReadState message="Loading observed costs..." />
              ) : costs.error ? (
                <ReadState error message={costs.error} retry={costs.retry} />
              ) : costs.data ? (
                <CostSummary response={costs.data} />
              ) : null}
            </>
          )}
          <p className="text-sm text-muted-foreground">
            Estimated cost: unavailable. No resource estimate or forecast is
            included in observed amounts.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Application canvas</CardTitle>
          <CardDescription>
            Read-only desired components with observed costs for the selected
            window.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ApplicationCostCanvas
            desiredState={application.desiredState}
            costs={costs.data}
            onInsight={(componentId, mode) =>
              setInsightSelection({ componentId, mode })
            }
            state={
              !costAccess
                ? "unavailable"
                : costs.loading
                  ? "loading"
                  : costs.error
                    ? "unavailable"
                    : "unknown"
            }
          />
        </CardContent>
      </Card>
      <ApplicationInsightsPanel
        key={key}
        application={application}
        scope={scope}
        selection={insightSelection}
        select={setInsightSelection}
      />
    </>
  );
}
