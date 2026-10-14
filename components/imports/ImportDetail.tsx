"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import { useImportMutation, useImportRead } from "@/lib/hooks/useImportRequest";
import {
  cancelImport,
  createImportDraft,
  getImport,
  isImportTerminal,
  importWarnings,
  type WorkspaceImport,
} from "@/lib/services/import";

export function ImportDetail({
  workspaceId,
  id,
  canWrite,
  onChanged,
  onDenied,
}: {
  workspaceId: string;
  id: string;
  canWrite: boolean;
  onChanged: () => void;
  onDenied: () => void;
}) {
  const read = useCallback(
    (signal: AbortSignal) => getImport(workspaceId, id, signal),
    [workspaceId, id]
  );
  const state = useImportRead(`${workspaceId}:import:${id}`, read);
  const deadline = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [mutationActive, setMutationActive] = useState(false);
  useEffect(() => {
    if (
      !state.data ||
      isImportTerminal(state.data.status) ||
      state.error ||
      mutationActive
    )
      return;
    deadline.current ??= Date.now() + 5 * 60 * 1000;
    if (Date.now() >= deadline.current) {
      setPaused(true);
      return;
    }
    const timer = setTimeout(state.retry, 2000);
    return () => clearTimeout(timer);
  }, [state.data, state.error, state.retry, mutationActive]);
  return (
    <div className="space-y-4">
      <Button
        variant="outline"
        disabled={mutationActive}
        onClick={() => {
          deadline.current = Date.now() + 5 * 60 * 1000;
          setPaused(false);
          state.retry();
        }}
      >
        Refresh import
      </Button>
      {paused && (
        <p role="status">
          Automatic updates paused after five minutes. Refresh to check the
          latest status.
        </p>
      )}
      {state.loading && <ReadState message="Loading current import..." />}
      {state.error && (
        <ReadState error message={state.error} retry={state.retry} />
      )}
      {state.data && (
        <ImportReview
          key={`${state.data.id}:${state.data.revision}`}
          job={state.data}
          canWrite={canWrite}
          onChanged={() => {
            state.retry();
            onChanged();
          }}
          onDenied={onDenied}
          onActivity={setMutationActive}
        />
      )}
    </div>
  );
}

function ImportReview({
  job,
  canWrite,
  onChanged,
  onDenied,
  onActivity,
}: {
  job: WorkspaceImport;
  canWrite: boolean;
  onChanged: () => void;
  onDenied: () => void;
  onActivity: (active: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const operation = useImportMutation<{ import: WorkspaceImport }>(
    () => onChanged(),
    onDenied,
    onActivity
  );
  const locked = operation.busy || operation.uncertain || operation.conflict;
  const applicationLink = job.draftApplicationId
    ? `/dashboard/applications/${encodeURIComponent(job.draftApplicationId)}?workspaceId=${encodeURIComponent(job.workspaceId)}&environmentId=${encodeURIComponent(job.environmentId)}`
    : null;
  function cancel() {
    if (!canWrite || locked) return;
    const key = crypto.randomUUID();
    void operation.execute(async signal => ({
      import: await cancelImport(job.workspaceId, job, key, signal),
    }));
  }
  function draft(event: React.FormEvent) {
    event.preventDefault();
    if (!canWrite || locked || !reviewed || !job.analysis || !name.trim())
      return;
    const request = {
      name: name.trim(),
      description,
      analysisDigest: job.analysis.digest,
    };
    const key = crypto.randomUUID();
    void operation.execute(signal =>
      createImportDraft(job.workspaceId, job, request, key, signal)
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="break-all">{job.fileName}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <Badge variant="outline">{job.status}</Badge>
          <span className="text-sm">Stage: {job.stage}</span>
          <span className="text-sm">Namespace: {job.namespace}</span>
        </div>
        <p className="text-sm break-all">Source SHA-256: {job.sourceSHA256}</p>
        {job.status === "cancelled" && <p role="status">Import cancelled.</p>}
        {job.status === "failed" && job.failureCode && (
          <p role="alert">
            Analysis failed: {job.failureCode}. Upload a supported Compose file
            for a new analysis.
          </p>
        )}
        {job.cancelRequested && !isImportTerminal(job.status) && (
          <p role="status">
            Cancellation requested. Waiting for the current worker to stop.
          </p>
        )}
        {canWrite && !isImportTerminal(job.status) && !job.cancelRequested && (
          <Button variant="outline" onClick={cancel} disabled={locked}>
            Cancel import
          </Button>
        )}
        {operation.error && <p role="alert">{operation.error}</p>}
        {operation.uncertain && (
          <Button onClick={operation.retry} disabled={operation.busy}>
            Retry same operation
          </Button>
        )}
        {job.analysis && (
          <div className="space-y-4">
            <p className="text-sm">
              {job.analysis.services.length} service(s) analyzed. Review these
              generated draft resources before creating an Application. Creating
              a draft does not build images, deploy resources or change a
              workflow.
            </p>
            {!!job.analysis.warnings.length && (
              <div className="space-y-1">
                <p className="font-medium">Review warnings</p>
                {job.analysis.warnings.map((warning, index) => (
                  <p key={index} className="text-sm">
                    {importWarnings[warning]}
                  </p>
                ))}
              </div>
            )}
            {job.analysis.services.map(service => (
              <div
                key={service.name}
                className="rounded-md border p-3 space-y-1 text-sm"
              >
                <p className="font-medium">{service.name}</p>
                <p className="break-all">Image: {service.image}</p>
                <p>
                  Replicas: {service.replicas};{" "}
                  {service.immutableImage
                    ? "digest-pinned image"
                    : "mutable image reference"}
                </p>
                {!!service.ports.length && (
                  <p>
                    Container ports:{" "}
                    {service.ports
                      .map(port => `${port.containerPort}/${port.protocol}`)
                      .join(", ")}
                  </p>
                )}
                {!!service.dependsOn.length && (
                  <p>Dependencies for review: {service.dependsOn.join(", ")}</p>
                )}
              </div>
            ))}
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                Review generated draft manifests
              </summary>
              <pre className="mt-3 max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs">
                {JSON.stringify(job.analysis.draftManifests, null, 2)}
              </pre>
            </details>
            <p className="text-xs break-all text-muted-foreground">
              Analysis digest: {job.analysis.digest}
            </p>
            {applicationLink ? (
              <Button asChild>
                <Link href={applicationLink}>View Application</Link>
              </Button>
            ) : canWrite && job.status === "completed" ? (
              <form onSubmit={draft} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="import-application-name">
                    Application name
                  </Label>
                  <Input
                    id="import-application-name"
                    value={name}
                    onChange={event => setName(event.target.value)}
                    maxLength={100}
                    required
                    disabled={locked}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="import-application-description">
                    Description
                  </Label>
                  <Textarea
                    id="import-application-description"
                    value={description}
                    onChange={event => setDescription(event.target.value)}
                    maxLength={1000}
                    disabled={locked}
                  />
                </div>
                <Label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={event => setReviewed(event.target.checked)}
                    disabled={locked}
                  />
                  I reviewed the services, warnings and generated draft
                  manifests for this analysis.
                </Label>
                <Button
                  type="submit"
                  disabled={locked || !reviewed || !name.trim()}
                >
                  {operation.busy
                    ? "Creating draft..."
                    : "Create Application draft"}
                </Button>
              </form>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
