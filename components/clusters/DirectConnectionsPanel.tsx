"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { useDirectClusterAvailability } from "@/lib/runtime-capabilities";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDirectRead, useDirectMutation } from "@/lib/hooks/useDirectRequest";
import {
  listDirectClusters,
  listLegacyDirect,
  readDirectInventory,
  renameDirectCluster,
  revokeDirectCluster,
  archiveLegacyDirect,
  type DirectCluster,
  type LegacyDirectRecord,
} from "@/lib/services/direct-clusters";
import type { Workspace } from "@/lib/types/platform";
import { DirectConnectionForm } from "./DirectConnectionForm";

type View = "connections" | "legacy-clusters" | "legacy-resources";
type Action =
  | { kind: "rename" | "revoke"; source: DirectCluster }
  | {
      kind: "archive";
      record: LegacyDirectRecord;
      family: "clusters" | "resources";
    };
export function directScopeAllows(workspace: Workspace, source: DirectCluster) {
  return (
    source.workspaceId === workspace.id &&
    (workspace.accessScope == null ||
      workspace.accessScope.environments.some(
        item =>
          item.environmentId === source.environmentId &&
          item.namespaces.includes(source.namespace)
      ))
  );
}

export function DirectConnectionsPanel() {
  const context = useWorkspace();
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  const availability = useDirectClusterAvailability();
  if (!account || (context?.userId && context.userId !== account))
    return <ReadState message="Verifying the current account..." />;
  if (
    !context?.userId ||
    !context.workspace ||
    context.loading ||
    context.error
  )
    return <WorkspaceReadState context={context} />;
  if (
    params.get("workspaceId") &&
    params.get("workspaceId") !== context.workspace.id
  )
    return <ReadState message="Switching workspace..." />;
  const workspace = context.workspace;
  return (
    <PageContainer
      title="Direct connections"
      description="Namespace scoped, read-only Kubernetes access"
    >
      {!availability.available ? (
        <ReadState message={availability.message} />
      ) : (
        <ConnectionManager
          key={`${account}:${epoch}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope || null)}`}
          workspace={workspace}
          refreshMembership={context.retry}
        />
      )}
      <p className="mt-4 text-sm">
        <Link
          className="text-primary underline"
          href={`/dashboard/inventory?workspaceId=${encodeURIComponent(workspace.id)}`}
        >
          Open outbound Observe inventory
        </Link>
      </p>
    </PageContainer>
  );
}

function ConnectionManager({
  workspace,
  refreshMembership,
}: {
  workspace: Workspace;
  refreshMembership: () => void;
}) {
  const [view, setView] = useState<View>("connections");
  const [cursor, setCursor] = useState("");
  const [editor, setEditor] = useState<{
    source?: DirectCluster;
    legacy?: LegacyDirectRecord;
  }>();
  const [action, setAction] = useState<Action>();
  const [inventoryId, setInventoryId] = useState("");
  const [inventoryAttempt, setInventoryAttempt] = useState(0);
  const [denied, setDenied] = useState(false);
  const unrestricted = workspace.accessScope == null;
  const canManage =
    unrestricted && (workspace.role === "owner" || workspace.role === "admin");
  const read = useCallback(
    (signal: AbortSignal) => listDirectClusters(workspace.id, signal),
    [workspace.id]
  );
  const sources = useDirectRead(
    view === "connections" ? `${workspace.id}:direct` : null,
    read
  );
  const family = view === "legacy-resources" ? "resources" : "clusters";
  const readLegacy = useCallback(
    (signal: AbortSignal) =>
      listLegacyDirect(workspace.id, family, cursor, signal),
    [workspace.id, family, cursor]
  );
  const legacy = useDirectRead(
    unrestricted && view !== "connections"
      ? `${workspace.id}:${family}:${cursor}`
      : null,
    readLegacy
  );
  const unavailable = denied || sources.denied || legacy.denied;
  const items =
    sources.data?.items.filter(item => directScopeAllows(workspace, item)) ||
    [];
  const selected = items.find(
    item => item.id === inventoryId && item.status === "active"
  );
  function complete() {
    setEditor(undefined);
    setAction(undefined);
    setInventoryId("");
    sources.retry();
    legacy.retry();
  }
  function changeView(value: View) {
    setEditor(undefined);
    setAction(undefined);
    setInventoryId("");
    setCursor("");
    setView(value);
  }
  if (unavailable)
    return (
      <ReadState
        error
        message="Connection access changed. Refresh current workspace membership."
        retry={refreshMembership}
      />
    );
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each connection is fixed to one environment, namespace and approved
        endpoint. Resource reads run only when requested; the saved connection
        does not deploy workloads or produce alerts.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={() => changeView("connections")}>
          Connections
        </Button>
        {unrestricted && (
          <>
            <Button
              variant="outline"
              onClick={() => changeView("legacy-clusters")}
            >
              My legacy connections
            </Button>
            <Button
              variant="outline"
              onClick={() => changeView("legacy-resources")}
            >
              My legacy resources
            </Button>
          </>
        )}
        <Button
          variant="outline"
          disabled={!!editor || !!action}
          onClick={() => {
            setInventoryId("");
            sources.retry();
            legacy.retry();
          }}
        >
          Refresh records
        </Button>
        {canManage && view === "connections" && (
          <Button disabled={!!editor || !!action} onClick={() => setEditor({})}>
            Add direct connection
          </Button>
        )}
      </div>
      {editor && canManage && (
        <DirectConnectionForm
          key={
            editor.source
              ? `${editor.source.id}:${editor.source.revision}`
              : editor.legacy?.id || "new"
          }
          workspaceId={workspace.id}
          {...editor}
          complete={complete}
          denied={() => setDenied(true)}
          cancel={() => setEditor(undefined)}
        />
      )}
      {action && (
        <ConnectionOperation
          key={
            action.kind === "archive"
              ? `archive:${action.record.id}`
              : `${action.kind}:${action.source.id}:${action.source.revision}`
          }
          workspaceId={workspace.id}
          action={action}
          complete={complete}
          denied={() => setDenied(true)}
          cancel={() => setAction(undefined)}
        />
      )}
      {view === "connections" ? (
        sources.loading ? (
          <ReadState message="Loading direct connections..." />
        ) : sources.error ? (
          <ReadState error message={sources.error} retry={sources.retry} />
        ) : !items.length ? (
          <ReadState message="No direct connections are available in your current scope." />
        ) : (
          <div className="space-y-4">
            {items.map(source => (
              <Card key={`${source.id}:${source.revision}`}>
                <CardHeader>
                  <CardTitle>{source.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Badge variant="outline">{source.status}</Badge>
                  <p>Namespace: {source.namespace}</p>
                  <p className="text-sm">Environment: {source.environmentId}</p>
                  <p className="text-sm">Endpoint: {source.origin}</p>
                  <p className="text-sm text-muted-foreground">
                    Revision {source.revision}.{" "}
                    {source.credentialsConfigured
                      ? "Credentials configured"
                      : "Credentials unavailable"}
                    .
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {source.status === "active" && (
                      <Button
                        variant="outline"
                        disabled={!!editor || !!action}
                        onClick={() => {
                          setInventoryId(source.id);
                          setInventoryAttempt(value => value + 1);
                        }}
                      >
                        Read resources
                      </Button>
                    )}
                    {canManage && source.status === "active" && (
                      <>
                        <Button
                          variant="outline"
                          disabled={!!editor || !!action}
                          onClick={() => {
                            setInventoryId("");
                            setAction({ kind: "rename", source });
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          variant="outline"
                          disabled={!!editor || !!action}
                          onClick={() => {
                            setInventoryId("");
                            setEditor({ source });
                          }}
                        >
                          Rotate credentials
                        </Button>
                        <Button
                          variant="destructive"
                          disabled={!!editor || !!action}
                          onClick={() => {
                            setInventoryId("");
                            setAction({ kind: "revoke", source });
                          }}
                        >
                          Revoke
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Only metadata from your own unassigned legacy records is available.
            Resource contents, credentials, sharing and history are unavailable.
            Archiving does not delete anything in Kubernetes.
          </p>
          {legacy.loading ? (
            <ReadState message="Loading legacy metadata..." />
          ) : legacy.error ? (
            <ReadState error message={legacy.error} retry={legacy.retry} />
          ) : !legacy.data?.items.length ? (
            <ReadState message="No unassigned legacy records are available." />
          ) : (
            legacy.data.items.map(record => (
              <Card key={record.id}>
                <CardContent className="space-y-3 py-6">
                  <p>
                    Legacy {family === "clusters" ? "connection" : "resource"}:{" "}
                    {record.id}
                  </p>
                  <p className="text-sm">Created: {record.createdAt}</p>
                  <p className="text-sm">Updated: {record.updatedAt}</p>
                  <div className="flex gap-3">
                    {canManage && family === "clusters" && (
                      <Button
                        variant="outline"
                        disabled={!!editor || !!action}
                        onClick={() => setEditor({ legacy: record })}
                      >
                        Replace with fresh connection
                      </Button>
                    )}
                    <Button
                      variant="destructive"
                      disabled={!!editor || !!action}
                      onClick={() =>
                        setAction({ kind: "archive", record, family })
                      }
                    >
                      Archive legacy record
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
          <div className="flex gap-3">
            {cursor && (
              <Button
                variant="outline"
                disabled={!!editor || !!action}
                onClick={() => setCursor("")}
              >
                First page
              </Button>
            )}
            {legacy.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                disabled={!!editor || !!action}
                onClick={() => setCursor(legacy.data!.pageInfo.nextCursor!)}
              >
                Next page
              </Button>
            )}
          </div>
        </>
      )}
      {selected && !editor && !action && (
        <DirectResourceInventory
          key={`${selected.id}:${selected.revision}:${inventoryAttempt}`}
          workspaceId={workspace.id}
          source={selected}
          denied={() => setDenied(true)}
        />
      )}
    </div>
  );
}

function ConnectionOperation({
  workspaceId,
  action,
  complete,
  denied,
  cancel,
}: {
  workspaceId: string;
  action: Action;
  complete: () => void;
  denied: () => void;
  cancel: () => void;
}) {
  const [name, setName] = useState(
    action.kind === "rename" ? action.source.name : ""
  );
  const operation = useDirectMutation<unknown>(complete, denied);
  function submit() {
    const key = crypto.randomUUID();
    if (action.kind === "archive")
      void operation.execute(signal =>
        archiveLegacyDirect(
          workspaceId,
          action.family,
          action.record,
          key,
          signal
        )
      );
    else if (action.kind === "revoke")
      void operation.execute(signal =>
        revokeDirectCluster(workspaceId, action.source, key, signal)
      );
    else {
      const value = name.trim();
      void operation.execute(signal =>
        renameDirectCluster(workspaceId, action.source, value, key, signal)
      );
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {action.kind === "archive"
            ? "Archive legacy record?"
            : action.kind === "revoke"
              ? `Revoke ${action.source.name}?`
              : "Rename connection"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {action.kind === "rename" ? (
          <>
            <Label htmlFor="direct-rename">Connection name</Label>
            <Input
              id="direct-rename"
              maxLength={120}
              value={name}
              disabled={operation.busy || operation.uncertain}
              onChange={e => setName(e.target.value)}
            />
          </>
        ) : (
          <p>
            {action.kind === "archive"
              ? `Archive legacy ${action.family === "clusters" ? "connection" : "resource"} record ${action.record.id} permanently. No Kubernetes resource is changed.`
              : "Revoke this connection and erase its stored credentials. This cannot be undone; no Kubernetes resource is changed."}
          </p>
        )}
        {operation.error && <p role="alert">{operation.error}</p>}
        <div className="flex gap-3">
          <Button
            disabled={
              operation.busy ||
              operation.uncertain ||
              (action.kind === "rename" && !name.trim())
            }
            onClick={submit}
          >
            {operation.busy
              ? "Saving..."
              : action.kind === "rename"
                ? "Save name"
                : "Confirm"}
          </Button>
          {operation.uncertain && (
            <Button variant="outline" onClick={operation.retry}>
              Retry exact operation
            </Button>
          )}
          <Button variant="outline" disabled={operation.busy} onClick={cancel}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function DirectResourceInventory({
  workspaceId,
  source,
  denied,
}: {
  workspaceId: string;
  source: DirectCluster;
  denied: () => void;
}) {
  const read = useCallback(
    (signal: AbortSignal) => readDirectInventory(workspaceId, source, signal),
    [workspaceId, source]
  );
  const inventory = useDirectRead(
    `${workspaceId}:${source.id}:${source.revision}:resources`,
    read
  );
  useEffect(() => {
    if (inventory.denied) denied();
  }, [inventory.denied, denied]);
  if (inventory.denied)
    return (
      <ReadState
        error
        message="Current resource access could not be verified."
        retry={denied}
      />
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>{source.name}: resource inventory</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button variant="outline" onClick={inventory.retry}>
          Refresh resources
        </Button>
        {inventory.loading ? (
          <ReadState message="Reading current namespace resources..." />
        ) : inventory.error ? (
          <ReadState error message={inventory.error} retry={inventory.retry} />
        ) : (
          <>
            <p className="text-sm">
              Read at {inventory.data?.observedAt}. Refresh to request another
              snapshot.
            </p>
            {!inventory.data?.items.length ? (
              <ReadState message="No supported resources were returned in this namespace." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>Namespace</TableHead>
                    <TableHead>Facts</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inventory.data.items.map(item => (
                    <TableRow key={item.id}>
                      <TableCell>{item.name}</TableCell>
                      <TableCell>{item.resource}</TableCell>
                      <TableCell>{item.namespace}</TableCell>
                      <TableCell>
                        {Object.entries(item.fields || {})
                          .map(([key, value]) => `${key}: ${value}`)
                          .join(", ") || "No supported state facts"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
