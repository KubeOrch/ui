"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { listWorkspaces } from "@/lib/services/platform";
import {
  listLegacyWorkflows,
  archiveLegacyWorkflow,
  type LegacyWorkflow,
} from "@/lib/services/workflow";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { useWorkflowMutation } from "@/lib/hooks/useWorkflowMutation";
import { workflowWorkspaceId, workflowHref } from "@/lib/workflow-scope";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WorkflowDefinitionForm } from "./WorkspaceNewWorkflow";

export function WorkflowContextControls({
  reload,
  controller,
}: {
  reload: () => void;
  onWritePermission?: (allowed: boolean) => void;
  controller?: ReturnType<typeof useWorkflowMutation>;
}) {
  const router = useRouter();
  const workspace = useWorkflowAuthority(state => state.workspace);
  const workspaceId = workflowWorkspaceId();
  const [showLegacy, setShowLegacy] = useState(false);
  const [cursor, setCursor] = useState("");
  const [chosen, setChosen] = useState<LegacyWorkflow>();
  const [archive, setArchive] = useState<LegacyWorkflow>();
  const localMutation = useWorkflowMutation();
  const mutation = controller || localMutation;
  const readTargets = useCallback(
    () => listWorkspaces({ limit: 50, ...(cursor ? { cursor } : {}) }),
    [cursor]
  );
  const targets = useDirectRead(
    workspaceId ? null : `workflow-targets:${cursor}`,
    readTargets
  );
  const readLegacy = useCallback(
    (signal: AbortSignal) => listLegacyWorkflows(cursor, signal),
    [cursor]
  );
  const legacy = useDirectRead(
    workspace && workspace.accessScope == null && showLegacy
      ? `${workspace.id}:legacy:${cursor}`
      : null,
    readLegacy
  );
  const canReplace =
    workspace?.accessScope == null &&
    (workspace?.role === "owner" || workspace?.role === "admin");
  async function confirmArchive() {
    if (!archive) return;
    const record = archive;
    try {
      await mutation.run(
        record.revision,
        action => archiveLegacyWorkflow(record.id, action),
        () => {
          setArchive(undefined);
          legacy.retry();
          reload();
        }
      );
    } catch {}
  }
  if (!workspaceId)
    return (
      <div className="space-y-3 mb-4">
        <p className="text-sm text-muted-foreground">
          Select a workspace explicitly to review definitions. Personal
          workflows and live execution have been retired.
        </p>
        <Label htmlFor="workflow-workspace">Workspace</Label>
        <Select
          onValueChange={id =>
            router.push(
              `/dashboard/workflow?workspaceId=${encodeURIComponent(id)}`
            )
          }
        >
          <SelectTrigger id="workflow-workspace">
            <SelectValue placeholder="Select workspace" />
          </SelectTrigger>
          <SelectContent>
            {targets.data?.items.map(item => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {targets.error && (
          <p role="alert">
            Unable to load workspace choices.{" "}
            <Button onClick={targets.retry}>Retry workspaces</Button>
          </p>
        )}
        {targets.data?.pageInfo.hasMore && (
          <Button
            variant="outline"
            onClick={() => setCursor(targets.data!.pageInfo.nextCursor!)}
          >
            More workspaces
          </Button>
        )}
      </div>
    );
  return (
    <div className="space-y-3 mb-4">
      <p className="text-sm text-muted-foreground">
        Workspace definitions: {workspace?.name} ({workspace?.role}). Editing
        and version history use each definition&apos;s fixed environment and
        namespace. Execution, live status and logs are unavailable.
      </p>
      {workspace?.accessScope == null && (
        <Button
          variant="outline"
          onClick={() => {
            setShowLegacy(value => !value);
            setCursor("");
            setChosen(undefined);
            setArchive(undefined);
          }}
          disabled={mutation.busy || mutation.uncertain}
        >
          Original-owner legacy records
        </Button>
      )}
      {showLegacy && (
        <div className="space-y-3">
          {legacy.loading && (
            <p role="status">Loading original-owner metadata...</p>
          )}
          {legacy.error && (
            <p role="alert">
              Unable to verify legacy ownership.{" "}
              <Button onClick={legacy.retry}>Retry legacy metadata</Button>
            </p>
          )}
          {legacy.data?.workflows.length === 0 && (
            <p>No original-owner legacy records.</p>
          )}
          {legacy.data?.workflows.map(record => (
            <div key={record.id} className="rounded-md border p-3 space-y-2">
              <p className="font-mono text-sm">{record.id}</p>
              <p className="text-sm">
                {record.status}; revision {record.revision}; updated{" "}
                {new Date(record.updated_at).toLocaleString()}
              </p>
              {canReplace &&
                record.status !== "archived" &&
                record.status !== "quarantined" && (
                  <Button
                    variant="outline"
                    disabled={mutation.busy || mutation.uncertain}
                    onClick={() => {
                      setChosen(record);
                      setArchive(undefined);
                    }}
                  >
                    Fresh replacement
                  </Button>
                )}
              {record.status !== "archived" &&
                record.status !== "quarantined" && (
                  <Button
                    variant="outline"
                    disabled={mutation.busy || mutation.uncertain}
                    onClick={() => {
                      setArchive(record);
                      setChosen(undefined);
                    }}
                  >
                    Archive legacy record
                  </Button>
                )}
            </div>
          ))}
          {legacy.data?.pageInfo.hasMore && (
            <Button
              variant="outline"
              disabled={mutation.busy || mutation.uncertain}
              onClick={() => setCursor(legacy.data!.pageInfo.nextCursor!)}
            >
              More legacy records
            </Button>
          )}
          {chosen && (
            <WorkflowDefinitionForm
              controller={mutation}
              key={chosen.id}
              legacy={chosen}
              onCancel={() => setChosen(undefined)}
              onComplete={id =>
                router.push(
                  workflowHref(`/dashboard/workflow/${encodeURIComponent(id)}`)
                )
              }
            />
          )}
          {archive && (
            <div className="space-y-2">
              <p>
                Archive {archive.id} and replace its primary graph with a
                permanent metadata receipt. Old versions and runtime history
                stay unavailable.
              </p>
              <Button
                disabled={mutation.busy || mutation.uncertain}
                onClick={confirmArchive}
              >
                Confirm legacy archive
              </Button>
              <Button
                variant="outline"
                disabled={mutation.busy || mutation.uncertain}
                onClick={() => setArchive(undefined)}
              >
                Cancel
              </Button>
            </div>
          )}
          {mutation.error && <p role="alert">{mutation.error}</p>}
          {mutation.uncertain && (
            <Button disabled={mutation.busy} onClick={mutation.retry}>
              Retry exact action
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
