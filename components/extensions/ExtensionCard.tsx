"use client";

import { useId } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  HelpCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  getOptionalExtensionText,
  getSupportStatusMeta,
  resolveEvidenceReference,
} from "@/lib/extension-support";
import type { ExtensionSupportStatus } from "@/lib/services/plugins";
import type { WorkspaceExtension } from "@/lib/services/workspace-extensions";

const SUPPORT_ICONS: Record<ExtensionSupportStatus, typeof HelpCircle> = {
  compatible: CheckCircle2,
  experimental: FlaskConical,
  deprecated: AlertTriangle,
  unsupported: Ban,
  unknown: HelpCircle,
};

interface ExtensionCardProps {
  extension: WorkspaceExtension;
  canWrite: boolean;
  disabled: boolean;
  onToggle: (enabled: boolean) => void;
}

/**
 * Renders an extension catalog entry with authoring availability separated
 * from Core operational support metadata.
 */
export function ExtensionCard({
  extension,
  canWrite,
  disabled,
  onToggle,
}: ExtensionCardProps) {
  const authoringNoteId = useId();
  const support = getSupportStatusMeta(extension.support?.status);
  const StatusIcon = SUPPORT_ICONS[support.status];
  const reason = getOptionalExtensionText(extension.support?.reason);
  const testedVersion = getOptionalExtensionText(
    extension.support?.testedVersion
  );
  const evidence = resolveEvidenceReference(extension.support?.evidence);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <CardTitle className="text-base [overflow-wrap:anywhere]">
              {extension.displayName}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{extension.category}</Badge>
              <Badge variant="secondary">v{extension.version}</Badge>
              <Badge variant="outline" className={support.badgeClassName}>
                <StatusIcon className="h-3 w-3" aria-hidden="true" />
                <span>Support: {support.label}</span>
              </Badge>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              aria-hidden="true"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Authoring
            </span>
            <Switch
              aria-label={`Enable ${extension.displayName}`}
              aria-describedby={authoringNoteId}
              checked={extension.enabled}
              disabled={!canWrite || disabled}
              onCheckedChange={onToggle}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-3">
        <CardDescription className="[overflow-wrap:anywhere]">
          {extension.description}
        </CardDescription>
        <p id={authoringNoteId} className="text-xs text-muted-foreground">
          Revision {extension.revision} · Authoring availability:{" "}
          {extension.enabled
            ? "Enabled in workflow editor"
            : "Disabled in workflow editor"}
        </p>
        <div className="min-w-0 space-y-1 rounded-md border bg-muted/30 p-2.5 text-xs">
          <p className="font-medium text-foreground">
            Operational support: {support.label}
          </p>
          <p className="text-muted-foreground [overflow-wrap:anywhere]">
            {reason || support.summary}
          </p>
          {testedVersion && (
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              Tested version: <span className="font-mono">{testedVersion}</span>
            </p>
          )}
          {evidence?.kind === "link" && (
            <p className="break-all">
              <a
                href={evidence.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4 hover:text-primary/80"
              >
                View support evidence
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            </p>
          )}
          {evidence?.kind === "text" && (
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              Evidence: <span className="font-mono">{evidence.text}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {extension.crdKinds.map(kind => (
            <Badge key={kind} variant="secondary" className="text-xs font-mono">
              {kind}
            </Badge>
          ))}
        </div>
        {extension.enabled && extension.nodeTypes.length > 0 && (
          <div className="border-t pt-3">
            <p className="mb-2 text-xs text-muted-foreground">
              Available templates:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {extension.nodeTypes.map(node => (
                <Badge key={node.name} variant="outline">
                  {node.displayName}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
