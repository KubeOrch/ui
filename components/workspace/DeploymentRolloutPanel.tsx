"use client";
import { useCallback, useMemo, useState } from "react";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { getDeploymentRollout } from "@/lib/services/rollout";
import type { EvidenceSelection } from "@/lib/services/agent-evidence";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const reasonLabels: Record<string, string> = {
  rollout_complete:
    "The controller reports all replicas updated and available.",
  rollout_progressing: "The controller reports an update in progress.",
  progress_deadline_exceeded: "The rollout exceeded its progress deadline.",
  replica_failure: "A controller reports a replica failure.",
  paused: "The Deployment is paused.",
  terminating: "The Deployment is being deleted.",
  generation_lag: "The controller has not reported the current generation.",
  coverage_unavailable:
    "Complete Deployment and ReplicaSet observation is unavailable.",
  projection_unavailable: "Required controller facts are unavailable.",
  revision_unavailable: "The current controller revision is unavailable.",
  replicaset_ambiguous:
    "More than one ReplicaSet matches the current revision.",
  replicaset_unavailable: "The current owned ReplicaSet is unavailable.",
  replica_mismatch: "Replica counts have not converged.",
  scaled_to_zero:
    "The desired replica count is zero; this does not establish application health.",
};

function ReadRollout({
  selection,
  refreshAccess,
}: {
  selection: EvidenceSelection;
  refreshAccess: () => void;
}) {
  const key = JSON.stringify(selection);
  const selected = useMemo(() => JSON.parse(key) as EvidenceSelection, [key]);
  const [attempt, setAttempt] = useState(0);
  const read = useCallback(
    (signal: AbortSignal) => getDeploymentRollout(selected, signal),
    [selected]
  );
  const result = useDirectRead(`${key}:${attempt}`, read);
  return (
    <div className="space-y-3">
      {result.loading && (
        <p role="status">Reading current rollout evidence...</p>
      )}
      {result.error && (
        <div role="alert" className="space-y-2">
          <p>
            Unable to verify current rollout evidence. Previous data has been
            cleared.
          </p>
          <Button variant="outline" onClick={refreshAccess}>
            Refresh current access
          </Button>
        </div>
      )}
      {result.data && (
        <>
          <p>
            Controller rollout snapshot:{" "}
            <strong>{result.data.assessment.state}</strong>
            {result.data.assessment.scaledToZero ? " (scaled to zero)" : ""}
          </p>
          {result.data.availability === "unavailable" && (
            <p>Required current controller evidence is unavailable.</p>
          )}
          <p className="text-sm text-muted-foreground">
            Snapshot received {result.data.receivedAt}
          </p>
          <p className="text-sm">
            {result.data.assessment.reasons
              .map(reason => reasonLabels[reason])
              .join(" ")}
          </p>
          {result.data.deployment.facts && (
            <p>
              Desired {result.data.deployment.facts.desiredReplicas} · Updated{" "}
              {result.data.deployment.facts.updatedReplicas} · Ready{" "}
              {result.data.deployment.facts.readyReplicas} · Available{" "}
              {result.data.deployment.facts.availableReplicas}
            </p>
          )}
          <p className="text-sm">
            Observed owned ReplicaSets: {result.data.replicaSets.length}
          </p>
          <Button
            variant="outline"
            onClick={() => setAttempt(value => value + 1)}
          >
            Refresh rollout evidence
          </Button>
        </>
      )}
    </div>
  );
}
export function DeploymentRolloutPanel({
  selection,
  refreshAccess,
}: {
  selection: EvidenceSelection;
  refreshAccess: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Deployment rollout</CardTitle>
        <CardDescription>
          Current controller evidence for the selected Deployment UID
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          This read reports Kubernetes controller state. It does not verify
          application health or equivalence to a saved image or release. Missing
          evidence remains unknown.
        </p>
        <Button variant="outline" onClick={() => setShown(value => !value)}>
          {shown ? "Close rollout evidence" : "Show rollout evidence"}
        </Button>
        {shown && (
          <ReadRollout
            key={JSON.stringify(selection)}
            selection={selection}
            refreshAccess={refreshAccess}
          />
        )}
      </CardContent>
    </Card>
  );
}
