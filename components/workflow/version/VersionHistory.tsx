"use client";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { workflowHref } from "@/lib/workflow-scope";
import {
  getWorkflowVersions,
  getWorkflow,
  createWorkflowVersion,
  restoreWorkflowVersion,
  type Workflow,
  type WorkflowVersion,
  type WorkflowNode,
  type WorkflowEdge,
} from "@/lib/services/workflow";
import type { useWorkflowMutation } from "@/lib/hooks/useWorkflowMutation";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { Button } from "@/components/ui/button";
import VersionItem from "./VersionItem";
import CreateVersionDialog from "./CreateVersionDialog";
import RestoreConfirmDialog from "./RestoreConfirmDialog";

export default function VersionHistory({
  workflow,
  mutation,
  onParentUpdate,
  onRestore,
  canWrite = true,
}: {
  workflow: Workflow;
  mutation?: ReturnType<typeof useWorkflowMutation>;
  onParentUpdate?: (workflow: Workflow) => boolean | void;
  onRestore?: (nodes: WorkflowNode[], edges: WorkflowEdge[]) => void;
  canWrite?: boolean;
}) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [restore, setRestore] = useState<WorkflowVersion>();
  const [reloading, setReloading] = useState(false);
  const {
    id,
    workspace_id,
    environmentId,
    namespace,
    revision,
    current_version,
    name,
    description,
    status,
    owner_id,
    created_at,
    updated_at,
  } = workflow;
  // History is bound to saved metadata, not temporary editor busy/edit flags.
  const parent = useMemo(
    () => ({
      id,
      workspace_id,
      environmentId,
      namespace,
      revision,
      current_version,
      name,
      description,
      status,
      owner_id,
      created_at,
      updated_at,
      can_edit: false,
    }),
    [
      id,
      workspace_id,
      environmentId,
      namespace,
      revision,
      current_version,
      name,
      description,
      status,
      owner_id,
      created_at,
      updated_at,
    ]
  );
  const pending = !!mutation?.busy || !!mutation?.uncertain;
  async function reloadDefinition() {
    setReloading(true);
    try {
      const parent = await getWorkflow(workflow.id);
      onParentUpdate?.(parent);
      history.retry();
    } catch {
      /* Keep the finite history error; current denials hide the whole editor. */
    } finally {
      setReloading(false);
    }
  }
  const read = useCallback(
    (signal: AbortSignal) => getWorkflowVersions(parent, page, 10, signal),
    [parent, page]
  );
  const history = useDirectRead(
    pending ? null : `${id}:${revision}:${current_version}:${page}`,
    read
  );
  const allowed =
    canWrite &&
    workflow.can_edit &&
    !!mutation &&
    !pending &&
    !history.loading &&
    !reloading;
  async function create(data: {
    name?: string;
    tag?: string;
    description?: string;
  }) {
    if (!mutation || !allowed) return;
    try {
      await mutation.run(
        workflow.revision,
        action => createWorkflowVersion(workflow, data, action),
        result => {
          onParentUpdate?.(result.workflow);
          setCreateOpen(false);
          setPage(1);
          history.retry();
        }
      );
    } catch {}
  }
  async function restoreVersion() {
    if (!mutation || !allowed || !restore) return;
    const version = restore.version;
    try {
      await mutation.run(
        workflow.revision,
        action => restoreWorkflowVersion(workflow, version, action),
        result => {
          if (onParentUpdate?.(result.workflow) !== false)
            onRestore?.(result.workflow.nodes, result.workflow.edges);
          setRestore(undefined);
          setPage(1);
          history.retry();
        }
      );
    } catch {}
  }
  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b shrink-0">
        <h3 className="text-sm font-medium">Version History</h3>
        <Button
          size="sm"
          disabled={!allowed}
          onClick={() => setCreateOpen(true)}
        >
          Save Version
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-2 min-h-0">
        {history.loading && <p role="status">Loading permitted history...</p>}
        {history.error && (
          <div className="space-y-2">
            <p role="alert">
              Unable to verify this history. Previous version data has been
              cleared.
            </p>
            <Button
              disabled={reloading || !!mutation?.busy || !!mutation?.uncertain}
              onClick={reloadDefinition}
            >
              Reload definition and history
            </Button>
          </div>
        )}
        {history.data?.versions.length === 0 && <p>No permitted versions.</p>}
        {history.data?.versions.map(version => (
          <VersionItem
            key={version.id}
            version={version}
            isCurrent={version.version === workflow.current_version}
            latestVersion={workflow.current_version}
            canRestore={allowed}
            onRestore={() => setRestore(version)}
            onCompare={() =>
              router.push(
                workflowHref(
                  `/dashboard/workflow/${encodeURIComponent(workflow.id)}/compare?v1=${version.version}&v2=${workflow.current_version}`
                )
              )
            }
          />
        ))}
      </div>
      {history.data && (
        <div className="flex items-center justify-between p-4 border-t">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 1 || history.loading || !!mutation?.uncertain}
            onClick={() => setPage(value => value - 1)}
          >
            Previous
          </Button>
          <span className="text-sm">Page {page}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={
              page * 10 >= history.data.total ||
              history.loading ||
              !!mutation?.uncertain
            }
            onClick={() => setPage(value => value + 1)}
          >
            Next
          </Button>
        </div>
      )}
      <CreateVersionDialog
        open={createOpen && !mutation?.uncertain}
        onOpenChange={value => {
          if (!mutation?.busy && !mutation?.uncertain) setCreateOpen(value);
        }}
        onConfirm={create}
        loading={!!mutation?.busy || !!mutation?.uncertain}
      />
      <RestoreConfirmDialog
        open={!!restore && !mutation?.uncertain}
        onOpenChange={value => {
          if (!value && !mutation?.busy && !mutation?.uncertain)
            setRestore(undefined);
        }}
        version={restore || null}
        onConfirm={restoreVersion}
        loading={!!mutation?.busy || !!mutation?.uncertain}
      />
    </div>
  );
}
