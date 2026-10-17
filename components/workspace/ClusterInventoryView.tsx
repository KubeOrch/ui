"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspace, type WorkspaceContextValue } from "./WorkspaceProvider";
import { ReadState, WorkspaceReadState } from "./WorkspaceReadState";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import {
  listObservedClusters,
  getObservedInventory,
  getObservedResource,
  disconnectObservedCluster,
  type ObservedCluster,
} from "@/lib/services/cluster-inventory";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { DeploymentRolloutPanel } from "./DeploymentRolloutPanel";
import { AgentEvidencePanel } from "./AgentEvidencePanel";

function Disconnect({
  cluster,
  workspaceId,
  complete,
}: {
  cluster: ObservedCluster;
  workspaceId: string;
  complete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function disconnect() {
    setBusy(true);
    setError(undefined);
    try {
      await disconnectObservedCluster(workspaceId, cluster.id);
      setOpen(false);
      complete();
    } catch (failure) {
      setError(
        getErrorMessage(failure, "Unable to disconnect the observation source.")
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="destructive"
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        Disconnect source
      </Button>
      {error && <p role="alert">{error}</p>}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {cluster.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This revokes the Agent registration and its sessions. Historical
              receipts remain stored. Install a new Agent registration to
              reconnect.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={event => {
                event.preventDefault();
                void disconnect();
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function InventoryBody({
  context,
}: {
  context: WorkspaceContextValue & {
    workspace: NonNullable<WorkspaceContextValue["workspace"]>;
  };
}) {
  const { workspace, userId } = context;
  const canManage =
    workspace.accessScope == null &&
    (workspace.role === "owner" || workspace.role === "admin");
  const scope = `${userId}:${workspace.id}`;
  const params = useSearchParams();
  const router = useRouter();
  const routeMatches = params.get("workspaceId") === workspace.id;
  const environmentId = routeMatches ? params.get("environmentId") || "" : "";
  const applicationId = routeMatches ? params.get("applicationId") || "" : "";
  const clusterId = routeMatches ? params.get("clusterId") || "" : "";
  const resourceId = routeMatches ? params.get("resourceId") || "" : "";
  const cursor = routeMatches ? params.get("cursor") || "" : "";
  const sourceAllowed = (source: ObservedCluster) =>
    source.workspaceId === workspace.id &&
    (workspace.accessScope == null ||
      workspace.accessScope.environments.some(
        item =>
          item.environmentId === source.environmentId &&
          item.namespaces.includes(source.namespace)
      ));
  const readClusters = useCallback(
    () =>
      listObservedClusters(workspace.id, {
        ...(environmentId ? { environmentId } : {}),
        ...(cursor ? { cursor } : {}),
      }),
    [workspace.id, environmentId, cursor]
  );
  const clusters = useScopedRead(
    `${scope}:clusters:${environmentId}:${cursor}`,
    readClusters
  );
  const readInventory = useCallback(
    () =>
      getObservedInventory(workspace.id, clusterId, applicationId || undefined),
    [workspace.id, clusterId, applicationId]
  );
  const inventory = useScopedRead(
    clusterId ? `${scope}:inventory:${clusterId}:${applicationId}` : null,
    readInventory
  );
  const readResource = useCallback(
    () => getObservedResource(workspace.id, clusterId, resourceId),
    [workspace.id, clusterId, resourceId]
  );
  const detail = useScopedRead(
    clusterId &&
      resourceId &&
      inventory.data?.items.some(item => item.id === resourceId)
      ? `${scope}:resource:${clusterId}:${resourceId}:${applicationId}`
      : null,
    readResource
  );
  function navigate(changes: Record<string, string | null>) {
    const query = new URLSearchParams(params.toString());
    query.set("workspaceId", workspace.id);
    for (const [key, value] of Object.entries(changes)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    router.push(`/dashboard/inventory?${query.toString()}`);
  }
  const cluster = inventory.data?.cluster;
  const authorizedInventory =
    cluster && sourceAllowed(cluster) && cluster.id === clusterId;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each source observes one authorized namespace through an outbound Agent.
        Refresh reads the latest received snapshot.
      </p>
      <p className="text-sm text-muted-foreground">
        Direct connections are managed separately. Install a scoped Observe
        Agent to add an outbound source here.
      </p>
      <div className="flex gap-3">
        <Button
          variant="outline"
          onClick={() => {
            clusters.retry();
            inventory.retry();
            detail.retry();
          }}
        >
          Refresh inventory
        </Button>
        {canManage && (
          <Link
            className="text-sm text-primary underline"
            href={`/dashboard/clusters/new?workspaceId=${encodeURIComponent(workspace.id)}`}
          >
            Install Observe Agent
          </Link>
        )}
        {(environmentId || applicationId) && (
          <Button
            variant="outline"
            onClick={() =>
              navigate({
                environmentId: null,
                applicationId: null,
                clusterId: null,
                resourceId: null,
                cursor: null,
              })
            }
          >
            All authorized sources
          </Button>
        )}
      </div>
      {applicationId && (
        <p className="text-sm">
          Showing resources with canonical application ownership labels.
        </p>
      )}
      {clusters.loading ? (
        <ReadState message="Loading observation sources..." />
      ) : clusters.error ? (
        <ReadState error message={clusters.error} retry={clusters.retry} />
      ) : (
        <>
          {!clusters.data?.items.length ? (
            <ReadState message="No authorized observation sources in this selection." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {clusters.data.items.filter(sourceAllowed).map(source => (
                <Card key={source.id}>
                  <CardHeader>
                    <CardTitle>
                      <Button
                        variant="link"
                        onClick={() =>
                          navigate({ clusterId: source.id, resourceId: null })
                        }
                      >
                        {source.name}
                      </Button>
                    </CardTitle>
                    <CardDescription>
                      Namespace: {source.namespace}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <Badge variant="outline">{source.status}</Badge>
                    {source.stale && <Badge variant="secondary">Stale</Badge>}
                    <p className="text-sm">
                      {source.objectCount} observed namespace resources
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Environment: {source.environmentId}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            {cursor && (
              <Button
                variant="outline"
                onClick={() => navigate({ cursor: null })}
              >
                First page
              </Button>
            )}
            {clusters.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                onClick={() =>
                  navigate({ cursor: clusters.data!.pageInfo.nextCursor })
                }
              >
                Next page
              </Button>
            )}
          </div>
        </>
      )}
      {clusterId &&
        (inventory.loading ? (
          <ReadState message="Loading observed resources..." />
        ) : inventory.error ? (
          <ReadState error message={inventory.error} retry={inventory.retry} />
        ) : (
          authorizedInventory && (
            <Card>
              <CardHeader>
                <CardTitle>{cluster.name}: observed resources</CardTitle>
                <CardDescription>
                  {cluster.status} · {cluster.namespace}
                  {cluster.receivedAt
                    ? ` · Last snapshot: ${cluster.receivedAt}`
                    : " · No snapshot received"}
                  {cluster.stale ? " · Stale data" : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {cluster.status !== "revoked" && canManage && (
                  <Disconnect
                    key={`${scope}:${clusterId}`}
                    cluster={cluster}
                    workspaceId={workspace.id}
                    complete={() => {
                      inventory.retry();
                      clusters.retry();
                    }}
                  />
                )}
                {!inventory.data!.items.length ? (
                  <ReadState message="No observed resources in this selection." />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Resource</TableHead>
                        <TableHead>Namespace</TableHead>
                        <TableHead>Observed</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {inventory.data!.items.map(resource => (
                        <TableRow key={resource.id}>
                          <TableCell>
                            <Button
                              variant="link"
                              onClick={() =>
                                navigate({ resourceId: resource.id })
                              }
                            >
                              {resource.name}
                            </Button>
                          </TableCell>
                          <TableCell>
                            {resource.groupVersion}/{resource.resource}
                          </TableCell>
                          <TableCell>{resource.namespace}</TableCell>
                          <TableCell>{resource.observedAt}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )
        ))}
      {resourceId &&
        (detail.loading ? (
          <ReadState message="Loading resource summary..." />
        ) : detail.error ? (
          <ReadState error message={detail.error} retry={detail.retry} />
        ) : (
          detail.data && (
            <Card>
              <CardHeader>
                <CardTitle>{detail.data.name}</CardTitle>
                <CardDescription>Read-only resource summary</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="overflow-auto rounded-md bg-muted p-4 text-sm">
                  {JSON.stringify(detail.data, null, 2)}
                </pre>
              </CardContent>
            </Card>
          )
        ))}
      {authorizedInventory &&
        !clusters.loading &&
        !clusters.error &&
        !inventory.loading &&
        !inventory.error &&
        !detail.loading &&
        !detail.error &&
        detail.data?.id === resourceId &&
        detail.data.uid &&
        detail.data.namespace === cluster.namespace &&
        (detail.data.resource === "pods" || detail.data.resource === "jobs") &&
        !cluster.stale &&
        (cluster.status === "active" || cluster.status === "connected") && (
          <AgentEvidencePanel
            key={`${scope}:${clusterId}:${resourceId}:${detail.data.uid}:${params.toString()}`}
            selection={{
              workspaceId: workspace.id,
              registrationId: clusterId,
              environmentId: cluster.environmentId,
              namespace: cluster.namespace,
              resourceId,
              resource: {
                ...(detail.data.groupVersion.includes("/")
                  ? { group: detail.data.groupVersion.split("/")[0] }
                  : {}),
                version: detail.data.groupVersion.split("/").pop()!,
                resource: detail.data.resource,
                name: detail.data.name,
                uid: detail.data.uid,
              },
            }}
            refreshAccess={context.retry}
          />
        )}
      {authorizedInventory &&
        !clusters.loading &&
        !clusters.error &&
        !inventory.loading &&
        !inventory.error &&
        !detail.loading &&
        !detail.error &&
        detail.data?.id === resourceId &&
        detail.data.uid &&
        detail.data.namespace === cluster.namespace &&
        detail.data.groupVersion === "apps/v1" &&
        detail.data.resource === "deployments" &&
        !cluster.stale &&
        (cluster.status === "active" || cluster.status === "connected") && (
          <DeploymentRolloutPanel
            key={`${scope}:${clusterId}:${resourceId}:${detail.data.uid}:${params.toString()}`}
            selection={{
              workspaceId: workspace.id,
              registrationId: clusterId,
              environmentId: cluster.environmentId,
              namespace: cluster.namespace,
              resourceId,
              resource: {
                group: "apps",
                version: "v1",
                resource: "deployments",
                name: detail.data.name,
                uid: detail.data.uid,
              },
            }}
            refreshAccess={context.retry}
          />
        )}
    </div>
  );
}

export function ClusterInventoryView() {
  const context = useWorkspace();
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  if (!account || (context?.userId && context.userId !== account))
    return <ReadState message="Verifying the current account..." />;
  if (
    params.get("workspaceId") &&
    context?.workspace &&
    params.get("workspaceId") !== context.workspace.id
  )
    return <ReadState message="Switching workspace..." />;
  const available =
    context?.userId && context.workspace && !context.loading && !context.error;
  return (
    <PageContainer
      title="Cluster inventory"
      description="Workspace and namespace scoped observation"
      breadcrumbs={[
        { label: "Dashboard", href: "/dashboard" },
        { label: "Cluster inventory" },
      ]}
    >
      {available ? (
        <InventoryBody
          key={`${account}:${epoch}:${context.workspace!.id}:${context.workspace!.role}:${JSON.stringify(context.workspace!.accessScope || null)}`}
          context={
            context as WorkspaceContextValue & {
              workspace: NonNullable<WorkspaceContextValue["workspace"]>;
            }
          }
        />
      ) : (
        <WorkspaceReadState context={context} />
      )}
    </PageContainer>
  );
}
