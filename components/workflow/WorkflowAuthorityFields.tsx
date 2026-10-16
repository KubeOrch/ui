"use client";
import { useCallback, useState } from "react";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { listEnvironments } from "@/lib/services/platform";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function WorkflowAuthorityFields({
  environmentId,
  namespace,
  onChange,
  disabled = false,
}: {
  environmentId: string;
  namespace: string;
  onChange: (environment: string, namespace: string) => void;
  disabled?: boolean;
}) {
  const workspace = useWorkflowAuthority(state => state.workspace)!;
  const [cursor, setCursor] = useState("");
  const read = useCallback(
    () =>
      listEnvironments(workspace.id, {
        limit: 50,
        ...(cursor ? { cursor } : {}),
      }),
    [workspace.id, cursor]
  );
  const environments = useDirectRead(`${workspace.id}:${cursor}`, read);
  const grant = workspace.accessScope?.environments.find(
    item => item.environmentId === environmentId
  );
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="workflow-environment">Environment</Label>
        <Select
          value={environmentId}
          onValueChange={value => onChange(value, "")}
          disabled={disabled || environments.loading}
        >
          <SelectTrigger id="workflow-environment">
            <SelectValue placeholder="Select an environment explicitly" />
          </SelectTrigger>
          <SelectContent>
            {environments.data?.items
              .filter(
                item =>
                  workspace.accessScope == null ||
                  workspace.accessScope.environments.some(
                    grant => grant.environmentId === item.id
                  )
              )
              .map(item => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {environments.error && (
          <p role="alert">
            Unable to load current environments.{" "}
            <Button
              variant="outline"
              type="button"
              onClick={environments.retry}
            >
              Retry environments
            </Button>
          </p>
        )}
        {environments.data?.pageInfo.hasMore && (
          <Button
            variant="outline"
            type="button"
            disabled={disabled}
            onClick={() => setCursor(environments.data!.pageInfo.nextCursor!)}
          >
            More environments
          </Button>
        )}
        {cursor && (
          <Button
            variant="outline"
            type="button"
            disabled={disabled}
            onClick={() => setCursor("")}
          >
            First environments
          </Button>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="workflow-namespace">Namespace</Label>
        {workspace.accessScope == null ? (
          <Input
            id="workflow-namespace"
            value={namespace}
            onChange={event => onChange(environmentId, event.target.value)}
            required
            maxLength={63}
            pattern="[a-z0-9]([-a-z0-9]*[a-z0-9])?"
            disabled={disabled || !environmentId}
          />
        ) : (
          <Select
            value={namespace}
            onValueChange={value => onChange(environmentId, value)}
            disabled={disabled || !environmentId}
          >
            <SelectTrigger id="workflow-namespace">
              <SelectValue placeholder="Select a granted namespace" />
            </SelectTrigger>
            <SelectContent>
              {grant?.namespaces.map(value => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <p className="text-sm text-muted-foreground">
          The environment and namespace stay fixed for this definition and its
          new version history.
        </p>
      </div>
    </>
  );
}
