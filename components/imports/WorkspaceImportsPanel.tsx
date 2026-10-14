"use client";
import { useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import { PageContainer } from "@/components/layout/PageContainer";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useImportRead } from "@/lib/hooks/useImportRequest";
import {
  listImports,
  listLegacyImports,
  type LegacyImport,
  type WorkspaceImport,
} from "@/lib/services/import";
import type { Workspace } from "@/lib/types/platform";
import { ImportForm } from "./ImportForm";
import { ImportDetail } from "./ImportDetail";

export function WorkspaceImportsPanel() {
  const context = useWorkspace();
  const params = useSearchParams();
  const accountId = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id || null : null
  );
  const identityRevision = useWorkflowIdentityStore(state => state.revision);
  if (!accountId || (context?.userId && context.userId !== accountId))
    return <ReadState message="Verifying the current account..." />;
  if (
    !context?.userId ||
    !context.workspace ||
    context.loading ||
    context.error
  )
    return <WorkspaceReadState context={context} />;
  const workspace = context.workspace;
  const requestedWorkspace = params.get("workspaceId");
  if (requestedWorkspace && requestedWorkspace !== workspace.id)
    return <ReadState message="Switching workspace..." />;
  return (
    <ImportManager
      key={`${context.userId}:${identityRevision}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope || null)}`}
      workspace={workspace}
      refreshMembership={context.retry}
    />
  );
}
function ImportManager({
  workspace,
  refreshMembership,
}: {
  workspace: Workspace;
  refreshMembership: () => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  // Selection and router transitions can settle in separate renders. A detail
  // ID or cursor belongs only to the explicit workspace in that same URL.
  const routeMatches = params.get("workspaceId") === workspace.id;
  const cursor = routeMatches ? params.get("cursor") || "" : "";
  const id = routeMatches ? params.get("importId") || "" : "";
  const canWrite =
    (workspace.role === "owner" || workspace.role === "admin") &&
    workspace.accessScope == null;
  const [legacyMode, setLegacyMode] = useState(false);
  const [form, setForm] = useState<{ legacy?: LegacyImport }>();
  const [denied, setDenied] = useState(false);
  const [message, setMessage] = useState("");
  const read = useCallback(
    (signal: AbortSignal) => listImports(workspace.id, cursor, signal),
    [workspace.id, cursor]
  );
  const list = useImportRead(
    !denied && !legacyMode ? `${workspace.id}:imports:${cursor}` : null,
    read
  );
  const readLegacy = useCallback(
    (signal: AbortSignal) => listLegacyImports(workspace.id, signal),
    [workspace.id]
  );
  const legacy = useImportRead(
    !denied && legacyMode && canWrite ? `${workspace.id}:legacy-imports` : null,
    readLegacy
  );
  function select(job?: WorkspaceImport) {
    const query = new URLSearchParams();
    query.set("workspaceId", workspace.id);
    if (job) query.set("importId", job.id);
    router.push(`/dashboard/imports?${query.toString()}`);
  }
  function created(job: WorkspaceImport) {
    setForm(undefined);
    setLegacyMode(false);
    setMessage(
      "Import saved. Review its completed analysis before creating an Application draft."
    );
    select(job);
    list.retry();
  }
  function close() {
    setForm(undefined);
    list.retry();
    legacy.retry();
  }
  const deny = () => {
    setDenied(true);
    setForm(undefined);
    setMessage("");
  };
  if (denied)
    return (
      <PageContainer title="Compose imports">
        <ReadState
          error
          message="Import access changed. Refresh current workspace membership before continuing."
          retry={refreshMembership}
        />
      </PageContainer>
    );
  return (
    <PageContainer
      title="Compose imports"
      description="Analyze Compose files in a workspace, then review a new Application draft."
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Imports store server-generated analysis. Repository fetching, workflow
          merging, builds and deployment are unavailable through this flow.
        </p>
        {!canWrite && (
          <p className="text-sm">
            Your current membership can read imports within its environment and
            namespace grants. An unrestricted owner or admin is required to
            upload, reanalyze, cancel or create a draft.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            onClick={() => {
              close();
              setLegacyMode(false);
              select();
            }}
          >
            Import list
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              list.retry();
              legacy.retry();
            }}
          >
            Refresh imports
          </Button>
          {canWrite && (
            <>
              <Button
                disabled={!!form}
                onClick={() => {
                  setLegacyMode(false);
                  setForm({});
                  setMessage("");
                }}
              >
                Upload Compose file
              </Button>
              <Button
                variant="outline"
                disabled={!!form}
                onClick={() => {
                  setLegacyMode(value => !value);
                  setMessage("");
                  select();
                }}
              >
                {legacyMode
                  ? "View workspace imports"
                  : "Reanalyze a personal import"}
              </Button>
            </>
          )}
        </div>
        {message && <p role="status">{message}</p>}
        {form ? (
          <ImportForm
            key={form.legacy?.id || "new"}
            workspaceId={workspace.id}
            legacy={form.legacy}
            onCreated={created}
            onClose={close}
            onDenied={deny}
          />
        ) : legacyMode ? (
          <>
            <p className="text-sm">
              Only imports you originally created are listed. Supply a fresh
              file; migration permanently assigns the record to this workspace
              and replaces its old analysis.
            </p>
            {legacy.loading && (
              <ReadState message="Loading personal imports..." />
            )}
            {legacy.error && (
              <ReadState error message={legacy.error} retry={legacy.retry} />
            )}
            {legacy.data?.length === 0 && (
              <ReadState message="No personal imports are available to reanalyze." />
            )}
            {legacy.data?.map(item => (
              <Card key={item.id}>
                <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm break-all">
                    Import {item.id}; created {item.createdAt}
                  </span>
                  <Button onClick={() => setForm({ legacy: item })}>
                    Assign and reanalyze
                  </Button>
                </CardContent>
              </Card>
            ))}
          </>
        ) : id ? (
          <ImportDetail
            key={id}
            workspaceId={workspace.id}
            id={id}
            canWrite={canWrite}
            onChanged={list.retry}
            onDenied={deny}
          />
        ) : (
          <>
            {list.loading && (
              <ReadState message="Loading workspace imports..." />
            )}
            {list.error && (
              <ReadState error message={list.error} retry={list.retry} />
            )}
            {list.data?.items.length === 0 && (
              <ReadState message="No imports are available in your current workspace scope." />
            )}
            {list.data?.items.map(job => (
              <Card key={job.id}>
                <CardContent className="pt-6 space-y-2">
                  <Button
                    variant="link"
                    className="px-0 break-all"
                    onClick={() => select(job)}
                  >
                    {job.fileName}
                  </Button>
                  <div className="flex flex-wrap gap-3 text-sm">
                    <Badge variant="outline">{job.status}</Badge>
                    <span>Namespace: {job.namespace}</span>
                    <span>{job.createdAt}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
            {list.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                onClick={() => {
                  const query = new URLSearchParams(params.toString());
                  query.set("workspaceId", workspace.id);
                  query.set("cursor", list.data!.pageInfo.nextCursor!);
                  router.push(`/dashboard/imports?${query.toString()}`);
                }}
              >
                More imports
              </Button>
            )}
          </>
        )}
      </div>
    </PageContainer>
  );
}
