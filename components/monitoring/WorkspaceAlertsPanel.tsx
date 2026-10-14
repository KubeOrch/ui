"use client";

import { useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAlertRead } from "@/lib/hooks/useAlertRequest";
import {
  listAlertRules,
  listAlertEvents,
  listLegacyAlertRules,
  type LegacyAlertRule,
  type WorkspaceAlertRule,
  type WorkspaceAlertEvent,
} from "@/lib/services/workspace-alerts";
import type { Workspace } from "@/lib/types/platform";
import { AlertDefinitionForm } from "./WorkspaceAlertForm";
import { AlertOperation } from "./WorkspaceAlertOperation";

export function WorkspaceAlertsPanel() {
  const context = useWorkspace();
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  if (!account || (context?.userId && context.userId !== account))
    return <ReadState message="Verifying the current account..." />;
  if (
    !context?.userId ||
    !context.workspace ||
    context.loading ||
    context.error
  )
    return <WorkspaceReadState context={context} />;
  if (
    params.get("workspaceId") &&
    params.get("workspaceId") !== context.workspace.id
  )
    return <ReadState message="Switching workspace..." />;
  const workspace = context.workspace;
  // URL filters belong only to the explicit tenant in that same URL.
  const routeMatches = params.get("workspaceId") === workspace.id;
  const environment = routeMatches ? params.get("environmentId") || "" : "";
  const namespace = routeMatches ? params.get("namespace") || "" : "";
  const initialView =
    routeMatches && params.get("view") === "events" ? "events" : "rules";
  return (
    <AlertManager
      key={`${account}:${epoch}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope || null)}:${environment}:${namespace}:${initialView}`}
      workspace={workspace}
      actor={account}
      environment={environment}
      namespace={namespace}
      initialView={initialView}
      refreshMembership={context.retry}
    />
  );
}

type View = "rules" | "events" | "legacy";
type Editor = { rule?: WorkspaceAlertRule; legacy?: LegacyAlertRule };
export type AlertAction =
  | { type: "toggle"; rule: WorkspaceAlertRule }
  | { type: "archive"; rule: WorkspaceAlertRule }
  | { type: "acknowledge"; event: WorkspaceAlertEvent }
  | { type: "resolve"; event: WorkspaceAlertEvent };

function AlertManager({
  workspace,
  actor,
  environment,
  namespace,
  initialView,
  refreshMembership,
}: {
  workspace: Workspace;
  actor: string;
  environment: string;
  namespace: string;
  initialView: "rules" | "events";
  refreshMembership: () => void;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [cursor, setCursor] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [operation, setOperation] = useState<AlertAction>();
  const [denied, setDenied] = useState(false);
  const [message, setMessage] = useState("");
  const [filterEnvironment, setFilterEnvironment] = useState(environment);
  const [filterNamespace, setFilterNamespace] = useState(namespace);
  const canWrite =
    (workspace.role === "owner" || workspace.role === "admin") &&
    workspace.accessScope == null;
  const selection = {
    ...(environment ? { environmentId: environment } : {}),
    ...(namespace ? { namespace } : {}),
    ...(cursor ? { cursor } : {}),
  };
  const readRules = useCallback(
    (signal: AbortSignal) =>
      listAlertRules(
        workspace.id,
        {
          ...(environment ? { environmentId: environment } : {}),
          ...(namespace ? { namespace } : {}),
          ...(cursor ? { cursor } : {}),
        },
        signal
      ),
    [workspace.id, environment, namespace, cursor]
  );
  const readEvents = useCallback(
    (signal: AbortSignal) =>
      listAlertEvents(
        workspace.id,
        {
          ...(environment ? { environmentId: environment } : {}),
          ...(namespace ? { namespace } : {}),
          ...(cursor ? { cursor } : {}),
        },
        signal
      ),
    [workspace.id, environment, namespace, cursor]
  );
  const readLegacy = useCallback(
    (signal: AbortSignal) =>
      listLegacyAlertRules(workspace.id, actor, cursor, signal),
    [workspace.id, actor, cursor]
  );
  const rules = useAlertRead(
    !denied && !editor && !operation && view === "rules"
      ? `${workspace.id}:rules:${JSON.stringify(selection)}`
      : null,
    readRules
  );
  const events = useAlertRead(
    !denied && !editor && !operation && view === "events"
      ? `${workspace.id}:events:${JSON.stringify(selection)}`
      : null,
    readEvents
  );
  const legacy = useAlertRead(
    !denied && !editor && !operation && view === "legacy" && canWrite
      ? `${workspace.id}:legacy:${cursor}`
      : null,
    readLegacy
  );
  const current =
    view === "rules" ? rules : view === "events" ? events : legacy;
  function refresh() {
    setCursor("");
    rules.retry();
    events.retry();
    legacy.retry();
  }
  function choose(next: View) {
    setView(next);
    setCursor("");
    setMessage("");
  }
  function done(text: string) {
    setEditor(undefined);
    setOperation(undefined);
    setMessage(text);
    refresh();
  }
  const deny = () => {
    setDenied(true);
    setEditor(undefined);
    setOperation(undefined);
    setMessage("");
  };
  function filter() {
    const query = new URLSearchParams({ workspaceId: workspace.id });
    if (filterEnvironment.trim())
      query.set("environmentId", filterEnvironment.trim());
    if (filterNamespace.trim()) query.set("namespace", filterNamespace.trim());
    router.push(`/dashboard/monitoring/alerts?${query.toString()}`);
  }
  if (denied || current.denied)
    return (
      <PageContainer title="Workspace alerts">
        <ReadState
          error
          message="Alert access changed. Refresh current workspace membership before continuing."
          retry={refreshMembership}
        />
      </PageContainer>
    );
  return (
    <PageContainer
      title="Workspace alerts"
      description="Monitor supported failed Pod and Job observations in the selected workspace."
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Rules check fresh authorized Observe inventories in the background.
          Missing, stale or revoked sources are unavailable evidence. A
          successful check means the supported failure condition was absent; it
          does not assess overall cluster health.
        </p>
        <p className="text-sm text-muted-foreground">
          Background checks require the rule creator to remain an unrestricted
          workspace owner or admin. Removing or restricting that membership
          makes evaluation unavailable; ownership is not transferred
          automatically.
        </p>
        <p className="text-sm text-muted-foreground">
          One occurrence is recorded per rule and Kubernetes UID. Manual
          resolution closes that occurrence without changing Kubernetes
          resources or rearming it. Create a new rule to start a new monitoring
          history. Limits: 32 rules per workspace, 128 events per rule and 128
          management operations per rule. The final management operation is
          reserved for disabling or archiving the rule.
        </p>
        {!canWrite && (
          <p className="text-sm">
            Your current membership can read alerts within its environment and
            namespace grants. Unrestricted workspace owner or admin membership
            is required to manage rules or close occurrences.
          </p>
        )}
        {!editor && !operation && (
          <>
            <div className="flex flex-wrap gap-3">
              <Button
                variant={view === "rules" ? "default" : "outline"}
                onClick={() => choose("rules")}
              >
                Alert rules
              </Button>
              <Button
                variant={view === "events" ? "default" : "outline"}
                onClick={() => choose("events")}
              >
                Event history
              </Button>
              <Button variant="outline" onClick={refresh}>
                Refresh alerts
              </Button>
              {canWrite && (
                <>
                  <Button
                    onClick={() => {
                      setEditor({});
                      setMessage("");
                    }}
                  >
                    New alert rule
                  </Button>
                  <Button variant="outline" onClick={() => choose("legacy")}>
                    Migrate a personal rule
                  </Button>
                </>
              )}
            </div>
            {view !== "legacy" && (
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <Label htmlFor="alert-filter-environment">
                    Environment ID filter
                  </Label>
                  <Input
                    id="alert-filter-environment"
                    value={filterEnvironment}
                    onChange={event => setFilterEnvironment(event.target.value)}
                    placeholder="All authorized environments"
                  />
                </div>
                <div>
                  <Label htmlFor="alert-filter-namespace">
                    Namespace filter
                  </Label>
                  <Input
                    id="alert-filter-namespace"
                    value={filterNamespace}
                    onChange={event => setFilterNamespace(event.target.value)}
                    placeholder="All authorized namespaces"
                  />
                </div>
                <Button variant="outline" onClick={filter}>
                  Apply alert filters
                </Button>
              </div>
            )}
          </>
        )}
        {message && <p role="status">{message}</p>}
        {editor ? (
          <AlertDefinitionForm
            workspace={workspace.id}
            environment={environment}
            namespace={namespace}
            rule={editor.rule}
            legacy={editor.legacy}
            onSaved={() =>
              done(
                editor.legacy
                  ? "Personal rule assigned with a new supported definition. Historical personal events were not migrated."
                  : "Alert rule saved. Refresh its status after a current Observe evaluation."
              )
            }
            onClose={() => {
              setEditor(undefined);
              refresh();
            }}
            onDenied={deny}
          />
        ) : operation ? (
          <AlertOperation
            workspace={workspace.id}
            action={operation}
            onSaved={() =>
              done(
                "Alert operation recorded. Current records have been refreshed."
              )
            }
            onClose={() => {
              setOperation(undefined);
              refresh();
            }}
            onDenied={deny}
          />
        ) : (
          <>
            {current.loading && (
              <ReadState message="Loading current workspace alerts..." />
            )}
            {current.error && (
              <ReadState error message={current.error} retry={refresh} />
            )}
            {view === "legacy" && (
              <p className="text-sm">
                Only rules you originally created are listed. Supply a complete
                new supported definition. Assignment erases old configuration
                and does not migrate untrusted historical events.
              </p>
            )}
            {current.data?.items.length === 0 && (
              <ReadState
                message={
                  view === "legacy"
                    ? "No personal alert rules are available to assign."
                    : "No alerts are available in this current workspace scope."
                }
              />
            )}
            {rules.data?.items.map(rule => (
              <Card key={rule.id}>
                <CardHeader>
                  <CardTitle>{rule.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{rule.severity}</Badge>
                    <Badge variant="outline">
                      {rule.archivedAt
                        ? "archived"
                        : rule.enabled
                          ? "enabled"
                          : "disabled"}
                    </Badge>
                    <Badge variant="outline">
                      {rule.evaluationStatus === "not_firing"
                        ? "No matching failure observed"
                        : rule.evaluationStatus}
                    </Badge>
                  </div>
                  {rule.description && (
                    <p className="text-sm">{rule.description}</p>
                  )}
                  <p className="text-sm break-all">
                    {rule.condition === "pod_failed"
                      ? "Pod phase Failed"
                      : "Job failed count above zero"}
                    ; environment {rule.environmentId}; Observe source{" "}
                    {rule.registrationId}; namespace {rule.namespace}; revision{" "}
                    {rule.revision}.
                  </p>
                  <p className="text-sm">
                    {rule.lastEvaluatedAt
                      ? `Last evaluation: ${rule.lastEvaluatedAt}`
                      : "No completed evaluation yet."}
                    {rule.evaluationReason
                      ? ` Reason: ${rule.evaluationReason}.`
                      : ""}
                  </p>
                  <p className="text-sm">
                    {rule.channels.length
                      ? `${rule.channels.length} notification channel revision references. Delivery outcomes appear on each event.`
                      : "No external notification channels selected."}
                  </p>
                  {canWrite && !rule.archivedAt && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={() => setEditor({ rule })}
                      >
                        Edit {rule.name}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setOperation({ type: "toggle", rule })}
                      >
                        {rule.enabled ? "Disable" : "Enable"} {rule.name}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setOperation({ type: "archive", rule })}
                      >
                        Archive {rule.name}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
            {events.data?.items.map(event => (
              <Card key={event.id}>
                <CardHeader>
                  <CardTitle>{event.ruleName}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{event.severity}</Badge>
                    <Badge variant="outline">{event.status}</Badge>
                  </div>
                  <p className="text-sm break-all">
                    {event.resource}/{event.objectName}; namespace{" "}
                    {event.namespace}; UID {event.objectUid}.
                  </p>
                  <p className="text-sm">
                    Evidence:{" "}
                    {event.condition === "pod_failed"
                      ? `Pod phase ${event.phase}`
                      : `Job failed count ${event.failedCount}`}
                    . Observed {event.observedAt}; received {event.receivedAt};
                    occurrence {event.firedAt}.
                  </p>
                  <p className="text-sm break-all">
                    Environment {event.environmentId}; Observe source{" "}
                    {event.registrationId}; rule {event.ruleId} revision{" "}
                    {event.ruleRevision}; event revision {event.revision}.
                  </p>
                  {event.acknowledgedAt && (
                    <p className="text-sm">
                      Acknowledged {event.acknowledgedAt}.
                    </p>
                  )}
                  {event.resolvedAt && (
                    <p className="text-sm">
                      Manually closed {event.resolvedAt}. This does not mean the
                      resource recovered.
                    </p>
                  )}
                  {event.deliveries.length === 0 ? (
                    <p className="text-sm">
                      No notification delivery was requested.
                    </p>
                  ) : (
                    event.deliveries.map(delivery => (
                      <p key={delivery.channelId} className="text-sm break-all">
                        Channel {delivery.channelId} revision{" "}
                        {delivery.channelRevision}: {delivery.status}
                        {delivery.reason ? ` (${delivery.reason})` : ""}.
                        Unknown delivery means its outcome is uncertain. This
                        attempt is never retried automatically.
                      </p>
                    ))
                  )}
                  {canWrite && event.status !== "resolved" && (
                    <div className="flex flex-wrap gap-2">
                      {event.status === "firing" && (
                        <Button
                          variant="outline"
                          onClick={() =>
                            setOperation({ type: "acknowledge", event })
                          }
                        >
                          Acknowledge {event.objectName}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        onClick={() => setOperation({ type: "resolve", event })}
                      >
                        Close occurrence {event.objectName}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
            {legacy.data?.items.map(rule => (
              <Card key={rule.id}>
                <CardContent className="pt-6 space-y-3">
                  <p className="text-sm break-all">
                    Personal rule {rule.id}; revision {rule.revision}; created{" "}
                    {rule.createdAt}.
                  </p>
                  <Button onClick={() => setEditor({ legacy: rule })}>
                    Assign personal rule {rule.id}
                  </Button>
                </CardContent>
              </Card>
            ))}
            {current.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                onClick={() => setCursor(current.data!.pageInfo.nextCursor!)}
              >
                More {view === "events" ? "events" : "rules"}
              </Button>
            )}
            {cursor && (
              <Button variant="outline" onClick={() => setCursor("")}>
                First alert page
              </Button>
            )}
          </>
        )}
      </div>
    </PageContainer>
  );
}
