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
  const scope = `${userId}:${workspace.id}`;
  const params = useSearchParams();
  const router = useRouter();
  const environmentId = params.get("environmentId") || "";
  const applicationId = params.get("applicationId") || "";
  const clusterId = params.get("clusterId") || "";
  const resourceId = params.get("resourceId") || "";
  const cursor = params.get("cursor") || "";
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
    cluster?.workspaceId === workspace.id && cluster.id === clusterId;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each source observes one authorized namespace through an outbound Agent.
        Refresh reads the latest received snapshot.
      </p>
      <p className="text-sm text-muted-foreground">
        Existing Community direct connections cannot be moved into this
        workspace. Install a scoped Observe Agent to add a source here.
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
        {(workspace.role === "owner" || workspace.role === "admin") && (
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
              {clusters.data.items
                .filter(source => source.workspaceId === workspace.id)
                .map(source => (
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
                {cluster.status !== "revoked" &&
                  (workspace.role === "owner" ||
                    workspace.role === "admin") && (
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
    </div>
  );
}

export function ClusterInventoryView() {
  const context = useWorkspace();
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
          key={`${context.userId}:${context.workspace!.id}`}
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
