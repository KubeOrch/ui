"use client";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import { useAlertRead, useAlertMutation } from "@/lib/hooks/useAlertRequest";
import {
  createAlertRule,
  updateAlertRule,
  migrateAlertRule,
  listAlertEnvironments,
  listAlertSources,
  listAlertChannels,
  type WorkspaceAlertRule,
  type LegacyAlertRule,
  type AlertSeverity,
  type AlertCondition,
  type AlertChannelRef,
} from "@/lib/services/workspace-alerts";
import type { Environment } from "@/lib/types/platform";
import type { ObservedCluster } from "@/lib/services/cluster-inventory";

export function AlertDefinitionForm({
  workspace,
  environment,
  namespace,
  rule,
  legacy,
  onSaved,
  onClose,
  onDenied,
}: {
  workspace: string;
  environment: string;
  namespace: string;
  rule?: WorkspaceAlertRule;
  legacy?: LegacyAlertRule;
  onSaved: () => void;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [name, setName] = useState(rule?.name || "");
  const [description, setDescription] = useState(rule?.description || "");
  const [severity, setSeverity] = useState<AlertSeverity>(
    rule?.severity || "warning"
  );
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [condition, setCondition] = useState<AlertCondition>(
    rule?.condition || "pod_failed"
  );
  const [environmentId, setEnvironment] = useState(
    rule?.environmentId || environment
  );
  const [registrationId, setRegistration] = useState(
    rule?.registrationId || ""
  );
  const [selectedChannels, setChannels] = useState<AlertChannelRef[]>(
    rule?.channels.map(channel => ({ ...channel })) || []
  );
  const [environmentCursor, setEnvironmentCursor] = useState("");
  const [sourceCursor, setSourceCursor] = useState("");
  const [knownEnvironments, setKnownEnvironments] = useState<Environment[]>([]);
  const [knownSources, setKnownSources] = useState<ObservedCluster[]>([]);
  const readEnvironments = useCallback(
    (signal: AbortSignal) =>
      listAlertEnvironments(workspace, environmentCursor, signal),
    [workspace, environmentCursor]
  );
  const readSources = useCallback(
    (signal: AbortSignal) =>
      listAlertSources(workspace, environmentId, sourceCursor, signal),
    [workspace, environmentId, sourceCursor]
  );
  const readChannels = useCallback(
    (signal: AbortSignal) => listAlertChannels(workspace, signal),
    [workspace]
  );
  const environments = useAlertRead(
    !rule ? `${workspace}:environments:${environmentCursor}` : null,
    readEnvironments
  );
  const sources = useAlertRead(
    !rule &&
      environmentId &&
      environments.data &&
      !environments.loading &&
      !environments.error
      ? `${workspace}:${environmentId}:sources:${sourceCursor}`
      : null,
    readSources
  );
  // Current credential lists hold the same workspace policy as source reads.
  // Read each dependent collection only after the preceding proof settles.
  const channels = useAlertRead(
    rule ||
      (environmentId &&
        sources.data &&
        !environments.loading &&
        !sources.loading &&
        !sources.error)
      ? `${workspace}:channels:${environmentCursor}:${environmentId}:${sourceCursor}`
      : null,
    readChannels
  );
  const allEnvironments = [
    ...new Map(
      [...knownEnvironments, ...(environments.data?.items || [])].map(item => [
        item.id,
        item,
      ])
    ).values(),
  ];
  const allSources = [
    ...new Map(
      [...knownSources, ...(sources.data?.items || [])].map(item => [
        item.id,
        item,
      ])
    ).values(),
  ];
  const selected = allSources.find(
    item => item.id === registrationId && item.environmentId === environmentId
  );
  const targetNamespace = rule?.namespace || selected?.namespace || "";
  const mutation = useAlertMutation(onSaved, onDenied);
  const locked = mutation.busy || mutation.uncertain || mutation.conflict;
  const referencesUnchanged =
    !!rule &&
    selectedChannels.length === rule.channels.length &&
    selectedChannels.every(ref =>
      rule.channels.some(
        previous => previous.id === ref.id && previous.revision === ref.revision
      )
    );
  const preservingDisabledReferences = !enabled && referencesUnchanged;
  const pinnedInvalid =
    !preservingDisabledReferences &&
    selectedChannels.some(ref => {
      const current = channels.data?.find(item => item.id === ref.id);
      return (
        !current ||
        current.revision !== ref.revision ||
        !current.enabled ||
        !current.credentialsConfigured ||
        current.requiresCredentialReplacement
      );
    });
  const sourceInvalid =
    !rule &&
    (!selected ||
      selected.status === "revoked" ||
      (namespace && selected.namespace !== namespace) ||
      !!sources.error ||
      !!environments.error);
  function submit() {
    if (
      locked ||
      !name.trim() ||
      pinnedInvalid ||
      sourceInvalid ||
      channels.loading ||
      sources.loading ||
      environments.loading ||
      !!channels.error ||
      selectedChannels.length > 2
    )
      return;
    const key = crypto.randomUUID();
    const metadata = {
      name: name.trim(),
      description: description.trim(),
      severity,
      enabled,
      channels: selectedChannels.map(channel => ({ ...channel })),
    };
    if (rule)
      void mutation.execute(signal =>
        updateAlertRule(workspace, rule, metadata, key, signal)
      );
    else {
      const request = {
        ...metadata,
        environmentId,
        registrationId,
        namespace: targetNamespace,
        condition,
      };
      if (legacy)
        void mutation.execute(signal =>
          migrateAlertRule(workspace, legacy, request, key, signal)
        );
      else
        void mutation.execute(signal =>
          createAlertRule(workspace, request, key, signal)
        );
    }
  }
  function changeEnvironment(value: string) {
    setEnvironment(value);
    setRegistration("");
    setKnownSources([]);
    setSourceCursor("");
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {rule
            ? "Edit workspace alert rule"
            : legacy
              ? "Assign personal alert rule"
              : "New workspace alert rule"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {legacy && (
          <p className="text-sm break-all">
            Assign personal rule {legacy.id} revision {legacy.revision} with a
            new supported definition. Old source conditions and event history
            will not be reused.
          </p>
        )}
        <div>
          <Label htmlFor="workspace-alert-name">Rule name</Label>
          <Input
            id="workspace-alert-name"
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={128}
            disabled={locked}
          />
        </div>
        <div>
          <Label htmlFor="workspace-alert-description">Description</Label>
          <Input
            id="workspace-alert-description"
            value={description}
            onChange={event => setDescription(event.target.value)}
            maxLength={1024}
            disabled={locked}
          />
        </div>
        <div>
          <Label htmlFor="workspace-alert-severity">Severity</Label>
          <select
            id="workspace-alert-severity"
            className="border rounded-md bg-background px-3 py-2 w-full"
            value={severity}
            onChange={event => setSeverity(event.target.value as AlertSeverity)}
            disabled={locked}
          >
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
            <option value="info">Info</option>
          </select>
        </div>
        <div className="flex items-center gap-3">
          <Checkbox
            id="workspace-alert-enabled"
            checked={enabled}
            onCheckedChange={value => setEnabled(value === true)}
            disabled={locked}
          />
          <Label htmlFor="workspace-alert-enabled">
            Enable background observation checks
          </Label>
        </div>
        {rule ? (
          <p className="text-sm break-all">
            Immutable source: environment {rule.environmentId}; Observe
            registration {rule.registrationId}; namespace {rule.namespace};
            condition {rule.condition}. Create a new rule to select a different
            source.
          </p>
        ) : (
          <>
            {environments.loading && (
              <ReadState message="Loading authorized environments..." />
            )}
            {environments.error && (
              <ReadState
                error
                message={environments.error}
                retry={environments.retry}
              />
            )}
            <div>
              <Label htmlFor="workspace-alert-environment">Environment</Label>
              <select
                id="workspace-alert-environment"
                className="border rounded-md bg-background px-3 py-2 w-full"
                value={environmentId}
                onChange={event => changeEnvironment(event.target.value)}
                disabled={
                  locked ||
                  environments.loading ||
                  sources.loading ||
                  channels.loading ||
                  !!environments.error
                }
              >
                <option value="">Select an environment</option>
                {allEnvironments.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            {environments.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                disabled={locked || sources.loading || channels.loading}
                onClick={() => {
                  setKnownEnvironments(allEnvironments);
                  setEnvironmentCursor(environments.data!.pageInfo.nextCursor!);
                }}
              >
                More alert environments
              </Button>
            )}
            {sources.loading && (
              <ReadState message="Loading current Observe sources..." />
            )}
            {sources.error && (
              <ReadState error message={sources.error} retry={sources.retry} />
            )}
            <div>
              <Label htmlFor="workspace-alert-source">Observe source</Label>
              <select
                id="workspace-alert-source"
                className="border rounded-md bg-background px-3 py-2 w-full"
                value={registrationId}
                onChange={event => setRegistration(event.target.value)}
                disabled={
                  locked ||
                  channels.loading ||
                  !environmentId ||
                  !!sources.error
                }
              >
                <option value="">Select an Observe source</option>
                {allSources.map(item => (
                  <option
                    key={item.id}
                    value={item.id}
                    disabled={
                      item.status === "revoked" ||
                      (!!namespace && item.namespace !== namespace)
                    }
                  >
                    {item.name} / {item.namespace} ({item.status}
                    {item.stale ? ", stale" : ""})
                  </option>
                ))}
              </select>
            </div>
            {sources.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                disabled={locked || channels.loading}
                onClick={() => {
                  setKnownSources(allSources);
                  setSourceCursor(sources.data!.pageInfo.nextCursor!);
                }}
              >
                More Observe sources
              </Button>
            )}
            <div>
              <Label htmlFor="workspace-alert-namespace">
                Source namespace
              </Label>
              <Input
                id="workspace-alert-namespace"
                readOnly
                value={targetNamespace}
                placeholder="Select an Observe source"
              />
            </div>
            <div>
              <Label htmlFor="workspace-alert-condition">
                Supported condition
              </Label>
              <select
                id="workspace-alert-condition"
                className="border rounded-md bg-background px-3 py-2 w-full"
                value={condition}
                onChange={event =>
                  setCondition(event.target.value as AlertCondition)
                }
                disabled={locked}
              >
                <option value="pod_failed">Pod phase Failed</option>
                <option value="job_failed">Job failed count above zero</option>
              </select>
            </div>
            <p className="text-sm text-muted-foreground">
              The selected Observe registration must grant discovery of this
              Kubernetes resource. Missing grants or fresh inventory produce an
              unavailable status; a saved rule does not certify source health.
            </p>
          </>
        )}
        <div className="space-y-3">
          <Label>Optional workspace notification channels</Label>
          <p className="text-sm text-muted-foreground">
            No channels are selected for a new rule. Select at most two current
            enabled channel revisions. Credential or configuration rotation
            makes the pinned reference unavailable until you explicitly update
            this rule.
          </p>
          {preservingDisabledReferences && (
            <p className="text-sm">
              Disabling can preserve existing channel references even when their
              source or credentials are unavailable. Re-enabling or changing
              these references requires current validation.
            </p>
          )}
          {channels.loading && (
            <ReadState message="Loading workspace notification channels..." />
          )}
          {channels.error && (
            <ReadState error message={channels.error} retry={channels.retry} />
          )}
          {channels.data?.length === 0 && (
            <p className="text-sm">
              No workspace notification channels are configured.
            </p>
          )}
          {channels.data?.map(channel => {
            const pinned = selectedChannels.find(
              item => item.id === channel.id
            );
            const available =
              channel.enabled &&
              channel.credentialsConfigured &&
              !channel.requiresCredentialReplacement;
            return (
              <div key={channel.id} className="space-y-2">
                <div className="flex items-center gap-3">
                  <Checkbox
                    id={`alert-channel-${channel.id}`}
                    checked={!!pinned}
                    disabled={
                      locked ||
                      (!pinned && (!available || selectedChannels.length >= 2))
                    }
                    onCheckedChange={value =>
                      setChannels(previous =>
                        value === true
                          ? [
                              ...previous.filter(
                                item => item.id !== channel.id
                              ),
                              { id: channel.id, revision: channel.revision },
                            ]
                          : previous.filter(item => item.id !== channel.id)
                      )
                    }
                  />
                  <Label htmlFor={`alert-channel-${channel.id}`}>
                    {channel.name} / {channel.type} / revision{" "}
                    {channel.revision}
                    {!available ? " (unavailable)" : ""}
                  </Label>
                </div>
                {pinned && pinned.revision !== channel.revision && (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm">
                      Pinned revision {pinned.revision} changed. Select the
                      current revision explicitly or remove this channel.
                    </p>
                    <Button
                      variant="outline"
                      disabled={locked || !available}
                      onClick={() =>
                        setChannels(previous =>
                          previous.map(item =>
                            item.id === channel.id
                              ? { id: channel.id, revision: channel.revision }
                              : item
                          )
                        )
                      }
                    >
                      Use current {channel.name} revision
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          {selectedChannels
            .filter(
              ref =>
                channels.data &&
                !channels.data.some(channel => channel.id === ref.id)
            )
            .map(ref => (
              <div key={ref.id} className="flex flex-wrap items-center gap-3">
                <p className="text-sm break-all">
                  Selected channel {ref.id} is no longer available.
                </p>
                <Button
                  variant="outline"
                  disabled={locked}
                  onClick={() =>
                    setChannels(previous =>
                      previous.filter(item => item.id !== ref.id)
                    )
                  }
                >
                  Remove unavailable channel
                </Button>
              </div>
            ))}
          {pinnedInvalid && (
            <p role="alert">
              Review unavailable or changed notification channel references
              before saving.
            </p>
          )}
        </div>
        {mutation.error && <p role="alert">{mutation.error}</p>}
        <div className="flex flex-wrap gap-3">
          {mutation.uncertain ? (
            <Button disabled={mutation.busy} onClick={mutation.retry}>
              Retry same alert save
            </Button>
          ) : (
            <Button
              disabled={
                locked ||
                !name.trim() ||
                sourceInvalid ||
                pinnedInvalid ||
                channels.loading ||
                sources.loading ||
                environments.loading ||
                !!channels.error
              }
              onClick={submit}
            >
              {mutation.busy
                ? "Saving..."
                : legacy
                  ? "Confirm rule assignment"
                  : "Save alert rule"}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={mutation.busy || mutation.uncertain}
            onClick={onClose}
          >
            {mutation.conflict ? "Refresh current alerts" : "Cancel alert edit"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
