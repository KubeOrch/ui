"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAlertMutation } from "@/lib/hooks/useAlertRequest";
import {
  archiveAlertRule,
  updateAlertRule,
  changeAlertEvent,
} from "@/lib/services/workspace-alerts";
import type { AlertAction } from "./WorkspaceAlertsPanel";

export function AlertOperation({
  workspace,
  action,
  onSaved,
  onClose,
  onDenied,
}: {
  workspace: string;
  action: AlertAction;
  onSaved: () => void;
  onClose: () => void;
  onDenied: () => void;
}) {
  const mutation = useAlertMutation(onSaved, onDenied);
  const title =
    action.type === "archive"
      ? "Archive alert rule"
      : action.type === "toggle"
        ? "Change alert monitoring"
        : action.type === "resolve"
          ? "Close alert occurrence"
          : "Acknowledge alert occurrence";
  function submit() {
    const key = crypto.randomUUID();
    if (action.type === "archive")
      void mutation.execute(signal =>
        archiveAlertRule(workspace, action.rule, key, signal)
      );
    else if (action.type === "toggle") {
      const rule = action.rule;
      const request = {
        name: rule.name,
        description: rule.description,
        severity: rule.severity,
        enabled: !rule.enabled,
        channels: rule.channels.map(channel => ({ ...channel })),
      };
      void mutation.execute(signal =>
        updateAlertRule(workspace, rule, request, key, signal)
      );
    } else {
      const event = action.event;
      const type = action.type;
      void mutation.execute(signal =>
        changeAlertEvent(workspace, event, type, key, signal)
      );
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm">
          {action.type === "archive"
            ? "Archiving disables future evaluation and keeps existing evidence and operation history. This rule continues to count toward the workspace lifetime rule limit."
            : action.type === "toggle"
              ? "This changes the enabled preference; current source and membership checks still determine whether evaluation is available."
              : action.type === "resolve"
                ? "Closing is a manual history action. It does not change Kubernetes resources, claim recovery, or rearm this rule for the same UID."
                : "Acknowledgment records that this occurrence was reviewed; it does not change the observed resource."}
        </p>
        {mutation.error && <p role="alert">{mutation.error}</p>}
        <div className="flex flex-wrap gap-3">
          {mutation.uncertain ? (
            <Button disabled={mutation.busy} onClick={mutation.retry}>
              Retry same alert operation
            </Button>
          ) : (
            <Button
              disabled={mutation.busy || mutation.conflict}
              onClick={submit}
            >
              {mutation.busy ? "Recording..." : "Confirm alert operation"}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={mutation.busy || mutation.uncertain}
            onClick={onClose}
          >
            {mutation.conflict
              ? "Refresh current alerts"
              : "Cancel alert operation"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
