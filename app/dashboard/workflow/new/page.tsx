"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WorkspaceNewWorkflow } from "@/components/workflow/WorkspaceNewWorkflow";
import { WorkflowScopeBoundary } from "@/components/workflow/WorkflowScopeBoundary";
import { workflowHref, workflowWorkspaceId } from "@/lib/workflow-scope";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import { createWorkflow } from "@/lib/services/workflow";
import { clusterService, type Cluster } from "@/lib/services/cluster";
import { getErrorMessage } from "@/lib/utils/errorHandling";

function ManualCommunityWorkflow() {
  const router = useRouter();
  const [clusters, setClusters] = useState<Cluster[]>();
  const [clusterId, setClusterId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    clusterService.listClusters().then(
      data => {
        if (!current) return;
        setClusters(data.clusters || []);
        const preferred = data.clusters?.find(
          item => item.id === data.default || item.default
        );
        setClusterId(preferred?.name || "");
      },
      failure => {
        if (current)
          setError(getErrorMessage(failure, "Unable to load clusters."));
      }
    );
    return () => {
      current = false;
    };
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !name.trim() || !clusterId) return;
    setBusy(true);
    setError("");
    try {
      const result = await createWorkflow({
        name: name.trim(),
        description,
        cluster_id: clusterId,
      });
      router.push(workflowHref(`/dashboard/workflow/${result.id}`));
    } catch (failure) {
      setError(getErrorMessage(failure, "Unable to create workflow."));
      setBusy(false);
    }
  }
  return (
    <AppLayout>
      <PageContainer
        title="New Workflow"
        description="Create a manual workflow definition"
      >
        <Card>
          <CardHeader>
            <CardTitle>Workflow details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Compose files are reviewed through workspace imports before
              creating an Application draft.
            </p>
            <Button asChild variant="outline">
              <Link href="/dashboard/imports">Review Compose imports</Link>
            </Button>
            {!clusters && !error ? (
              <ReadState message="Loading clusters..." />
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="workflow-cluster">Cluster</Label>
                  <select
                    id="workflow-cluster"
                    value={clusterId}
                    onChange={event => setClusterId(event.target.value)}
                    disabled={busy}
                    required
                    className="w-full rounded-md border bg-background p-2 text-sm"
                  >
                    <option value="">Select a cluster</option>
                    {clusters?.map(cluster => (
                      <option key={cluster.id} value={cluster.name}>
                        {cluster.name}
                      </option>
                    ))}
                  </select>
                </div>
                {clusters?.length === 0 && (
                  <p>No clusters are available for manual workflow creation.</p>
                )}
                <div className="space-y-2">
                  <Label htmlFor="workflow-name">Name</Label>
                  <Input
                    id="workflow-name"
                    value={name}
                    onChange={event => setName(event.target.value)}
                    maxLength={200}
                    required
                    disabled={busy}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="workflow-description">Description</Label>
                  <Textarea
                    id="workflow-description"
                    value={description}
                    onChange={event => setDescription(event.target.value)}
                    disabled={busy}
                  />
                </div>
                {error && <p role="alert">{error}</p>}
                <Button
                  type="submit"
                  disabled={busy || !name.trim() || !clusterId}
                >
                  {busy ? "Creating..." : "Create Workflow"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </PageContainer>
    </AppLayout>
  );
}

export default function WorkflowCreationPage() {
  return <WorkflowScopeBoundary page={WorkflowCreationRouter} />;
}
function WorkflowCreationRouter() {
  return workflowWorkspaceId() ? (
    <WorkspaceNewWorkflow />
  ) : (
    <ManualCommunityWorkflow />
  );
}
