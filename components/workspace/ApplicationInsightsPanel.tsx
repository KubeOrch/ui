"use client";
import { useCallback, useState } from "react";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { getApplicationInsights } from "@/lib/services/readonly-context";
import type { Application } from "@/lib/types/platform";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ReadState } from "./WorkspaceReadState";

export interface InsightSelection {
  mode: "explain" | "diagnose";
  componentId?: string;
}
const evidenceLimits: Record<string, string> = {
  observation_unavailable: "Observation is unavailable.",
  no_authorized_observation_source:
    "No Observe source is available for this selection.",
  no_canonical_observations: "No observed resources map to this application.",
  stale_observation:
    "Observations are stale and do not establish current state.",
  component_summary_unavailable: "Some saved components cannot be summarized.",
};
export function ApplicationInsightsPanel({
  application,
  scope,
  selection,
  select,
}: {
  application: Application;
  scope: string;
  selection: InsightSelection | null;
  select: (selection: InsightSelection) => void;
}) {
  const read = useCallback(async () => {
    const result = await getApplicationInsights(
      application.workspaceId,
      application.id,
      selection!.mode,
      selection?.componentId
    );
    if (
      result.context.workspaceId !== application.workspaceId ||
      result.context.applicationId !== application.id ||
      result.context.environmentId !== application.environmentId ||
      result.mode !== selection?.mode ||
      result.engine !== "deterministic-evidence" ||
      result.schemaVersion !== "kubeorch.insights.v1"
    )
      throw new Error("Insights do not match the current application.");
    if (
      selection?.componentId &&
      (result.context.components.length !== 1 ||
        result.context.components[0].nodeId.value !== selection.componentId)
    )
      throw new Error("Insights do not match the selected component.");
    return result;
  }, [
    application.id,
    application.workspaceId,
    application.environmentId,
    selection,
  ]);
  const result = useScopedRead(
    selection
      ? `${scope}:${application.id}:${application.updatedAt}:${selection.mode}:${JSON.stringify(selection.componentId === undefined ? ["application"] : ["component", selection.componentId])}`
      : null,
    read
  );
  const [showEvidence, setShowEvidence] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Explain and diagnose</CardTitle>
        <CardDescription>
          Read-only findings from saved definitions and authorized Observe
          summaries.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => select({ mode: "explain" })}>
            Explain application
          </Button>
          <Button
            variant="outline"
            onClick={() => select({ mode: "diagnose" })}
          >
            Diagnose application
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Results use deterministic checks. Provider-backed AI reasoning is
          unavailable. Customer and cluster text is untrusted data.
        </p>
        {selection && (
          <p className="text-sm">
            Selection: {selection.componentId || "application"} ·{" "}
            {selection.mode}
          </p>
        )}
        {result.loading ? (
          <ReadState message="Reading authorized evidence..." />
        ) : result.error ? (
          <ReadState error message={result.error} retry={result.retry} />
        ) : (
          result.data && (
            <div className="space-y-4">
              <Badge variant="outline">
                {result.data.context.availability}
              </Badge>
              <p className="text-sm">
                Evidence collected: {result.data.context.generatedAt}
              </p>
              {result.data.context.reasons.length > 0 && (
                <p className="text-sm">
                  {result.data.context.reasons
                    .map(
                      reason =>
                        evidenceLimits[reason] ||
                        "Some evidence is unavailable."
                    )
                    .join(" ")}
                </p>
              )}
              {!result.data.findings.length && (
                <p>
                  No supported findings for this selection. This does not
                  establish health.
                </p>
              )}
              {result.data.findings.map((finding, index) => (
                <div
                  key={`${finding.code}:${index}`}
                  className="space-y-2 rounded-md border p-3 text-sm"
                >
                  <Badge variant="outline">{finding.severity}</Badge>
                  <p>{finding.summary}</p>
                  {finding.evidenceRefs.length > 0 && (
                    <p className="break-all text-muted-foreground">
                      Evidence: {finding.evidenceRefs.join(", ")}
                    </p>
                  )}
                  {finding.nextChecks.map(check => (
                    <p key={check}>{check}</p>
                  ))}
                </div>
              ))}
              <p className="text-sm text-muted-foreground">
                Not checked: {result.data.notChecked.join(", ")}
              </p>
              <Button
                variant="outline"
                onClick={() => setShowEvidence(value => !value)}
              >
                {showEvidence ? "Hide evidence" : "Show redacted evidence"}
              </Button>
              {showEvidence && (
                <pre className="overflow-auto rounded-md bg-muted p-4 text-sm">
                  {JSON.stringify(result.data.context, null, 2)}
                </pre>
              )}
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}
