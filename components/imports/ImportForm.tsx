"use client";
import { useCallback, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import { useImportMutation, useImportRead } from "@/lib/hooks/useImportRequest";
import {
  listImportEnvironments,
  MAX_COMPOSE_BYTES,
  ImportInputError,
  migrateImport,
  startImport,
  type LegacyImport,
  type StartImportRequest,
  type WorkspaceImport,
} from "@/lib/services/import";
import type { Environment } from "@/lib/types/platform";

export function ImportForm({
  workspaceId,
  legacy,
  onCreated,
  onClose,
  onDenied,
}: {
  workspaceId: string;
  legacy?: LegacyImport;
  onCreated: (job: WorkspaceImport) => void;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [cursor, setCursor] = useState("");
  const [known, setKnown] = useState<Environment[]>([]);
  const read = useCallback(
    (signal: AbortSignal) =>
      listImportEnvironments(workspaceId, cursor, signal),
    [workspaceId, cursor]
  );
  const environments = useImportRead(
    `${workspaceId}:environments:${cursor}`,
    read
  );
  const options = [
    ...new Map(
      [...known, ...(environments.data?.items || [])].map(item => [
        item.id,
        item,
      ])
    ).values(),
  ];
  const [environmentId, setEnvironmentId] = useState("");
  const [namespace, setNamespace] = useState("");
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  const operation = useImportMutation(onCreated, onDenied);
  const locked = operation.busy || operation.uncertain || operation.conflict;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked || !file || !environmentId || !namespace) return;
    setMessage("");
    if (
      !/\.(yaml|yml)$/i.test(file.name) ||
      file.size > MAX_COMPOSE_BYTES ||
      file.size === 0
    ) {
      setMessage(
        "Choose a nonempty .yaml or .yml Compose file no larger than 256 KiB."
      );
      return;
    }
    // Read the local file inside the operation so unmount cancellation also gates
    // the API dispatch. The same promise, body and key survive uncertain retry.
    const content = file
      .arrayBuffer()
      .then(buffer => {
        if (buffer.byteLength > MAX_COMPOSE_BYTES)
          throw new ImportInputError("Compose file exceeds 256 KiB.");
        try {
          return new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(buffer);
        } catch {
          throw new ImportInputError(
            "Compose file must contain valid UTF-8 text."
          );
        }
      })
      .catch(error => {
        throw error instanceof ImportInputError
          ? error
          : new ImportInputError(
              "Unable to read the selected Compose file. Choose it again."
            );
      });
    const key = crypto.randomUUID();
    const request: StartImportRequest = {
      environmentId,
      namespace,
      fileName: file.name,
      fileContent: "",
    };
    void operation.execute(async signal => {
      const fileContent = await content;
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (new TextEncoder().encode(fileContent).byteLength > MAX_COMPOSE_BYTES)
        throw new ImportInputError("Compose file exceeds 256 KiB.");
      const frozen = { ...request, fileContent };
      return legacy
        ? migrateImport(workspaceId, legacy, frozen, key, signal)
        : startImport(workspaceId, frozen, key, signal);
    });
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {legacy ? "Reanalyze a personal import" : "Upload Compose file"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Upload a Compose file with at most 32 services. Container ports are
          supported; host ports, local builds, secrets, environment values,
          mounts and repository fetching are unavailable.
        </p>
        {legacy && (
          <p className="text-sm">
            This permanently assigns your original import to this workspace and
            replaces its old analysis with a fresh analysis of the file you
            choose.
          </p>
        )}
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
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="import-environment">Environment</Label>
            <select
              id="import-environment"
              value={environmentId}
              onChange={event => setEnvironmentId(event.target.value)}
              disabled={locked || !!environments.error}
              required
              className="w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="">Select an environment</option>
              {options.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          {environments.data?.pageInfo.hasMore && (
            <Button
              type="button"
              variant="outline"
              disabled={locked}
              onClick={() => {
                setKnown(options);
                setCursor(environments.data!.pageInfo.nextCursor!);
              }}
            >
              More environments
            </Button>
          )}
          <div className="space-y-2">
            <Label htmlFor="import-namespace">Namespace</Label>
            <Input
              id="import-namespace"
              value={namespace}
              onChange={event => setNamespace(event.target.value)}
              maxLength={63}
              pattern={"[a-z0-9]([a-z0-9\\-]*[a-z0-9])?"}
              placeholder="apps"
              disabled={locked}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="compose-file">Compose file</Label>
            <Input
              id="compose-file"
              type="file"
              accept=".yaml,.yml"
              disabled={locked}
              onChange={event => {
                setFile(event.target.files?.[0]);
                setMessage("");
              }}
              required
            />
          </div>
          {(message || operation.error) && (
            <p role="alert">{message || operation.error}</p>
          )}
          {operation.uncertain ? (
            <Button
              type="button"
              onClick={operation.retry}
              disabled={operation.busy}
            >
              Retry same operation
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={
                locked ||
                !file ||
                !environmentId ||
                !namespace ||
                !!environments.error
              }
            >
              {operation.busy
                ? "Submitting..."
                : legacy
                  ? "Assign and reanalyze"
                  : "Analyze Compose file"}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Close and refresh imports
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
