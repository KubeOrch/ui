"use client";
import { useCallback, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { WorkflowScopeBoundary } from "@/components/workflow/WorkflowScopeBoundary";
import { workflowHref, workflowWorkspaceId } from "@/lib/workflow-scope";
import {
  getWorkflow,
  saveWorkflow,
  updateWorkflow,
  updateWorkflowStatus,
  type Workflow,
  type WorkflowNode,
  type WorkflowEdge,
} from "@/lib/services/workflow";
import { workflowDefinitionGraph } from "@/lib/workflow-graph";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { useWorkflowMutation } from "@/lib/hooks/useWorkflowMutation";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

const WorkflowCanvas = dynamic(
  () => import("@/components/workflow/WorkflowCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="p-6">
        <Logo width={80} height={80} />
      </div>
    ),
  }
);
function WorkflowDetailPage() {
  const params = useParams();
  const router = useRouter();
  const query = useSearchParams();
  const id = params.id as string;
  const [current, setCurrent] = useState<Workflow>();
  const mutation = useWorkflowMutation();
  const read = useCallback(
    (signal: AbortSignal) => getWorkflow(id, signal),
    [id]
  );
  const result = useDirectRead(workflowWorkspaceId() ? id : null, read);
  const workflow = current || result.data;
  function reload() {
    setCurrent(undefined);
    result.retry();
  }
  if (!workflowWorkspaceId())
    return (
      <AppLayout>
        <RetiredDirectView title="Select a workspace definition" />
      </AppLayout>
    );
  if (result.loading)
    return (
      <p role="status" className="p-6">
        Loading permitted workflow definition...
      </p>
    );
  if (result.error || !workflow)
    return (
      <div className="p-6 space-y-3">
        <p role="alert">
          Unable to verify this definition&apos;s current authority. Refresh
          access and retry.
        </p>
        <Button onClick={reload}>Retry</Button>
        <Button
          variant="outline"
          onClick={() => router.push(workflowHref("/dashboard/workflow"))}
        >
          Back to workflows
        </Button>
      </div>
    );
  const visible = {
    ...workflow,
    can_edit: workflow.can_edit && !mutation.busy && !mutation.uncertain,
  };
  async function save(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
    const graph = workflowDefinitionGraph(nodes, edges, workflow!.namespace);
    await mutation.run(
      workflow!.revision,
      action => saveWorkflow(workflow!, graph.nodes, graph.edges, action),
      value => setCurrent(value.workflow)
    );
  }
  async function changeStatus(status: "draft" | "published" | "archived") {
    try {
      await mutation.run(
        workflow!.revision,
        action => updateWorkflowStatus(workflow!, status, action),
        value => {
          setCurrent(value.workflow);
          if (status === "archived")
            router.push(workflowHref("/dashboard/workflow"));
        }
      );
    } catch {}
  }
  async function saveMetadata(value: Workflow) {
    await mutation.run(
      workflow!.revision,
      action =>
        updateWorkflow(
          workflow!,
          { name: value.name, description: value.description },
          action
        ),
      result => setCurrent(result.workflow)
    );
  }
  return (
    <div className="h-screen w-full bg-background flex flex-col">
      <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
        Workspace definition · environment {workflow.environmentId} · namespace{" "}
        {workflow.namespace} · revision {workflow.revision}. Execution, live
        status, logs and exec are unavailable.
      </p>
      {mutation.error && (
        <div className="px-4 py-2 space-y-2">
          <p role="alert">{mutation.error}</p>
          {mutation.uncertain ? (
            <Button disabled={mutation.busy} onClick={mutation.retry}>
              Retry exact action
            </Button>
          ) : (
            <Button onClick={reload}>Reload definition</Button>
          )}
        </div>
      )}
      <div className="flex-1 min-h-0">
        <WorkflowCanvas
          workflow={visible}
          initialNodes={workflow.nodes}
          initialEdges={workflow.edges}
          onSave={(nodes, edges) =>
            save(nodes as WorkflowNode[], edges as WorkflowEdge[])
          }
          onStatusChange={changeStatus}
          onArchive={() => void changeStatus("archived")}
          onMetadataSave={saveMetadata}
          mutation={mutation}
          onWorkflowUpdate={setCurrent}
          editable={visible.status === "draft" && visible.can_edit}
          openSettings={query.get("settings") === "open"}
          onCloseSettings={() =>
            router.replace(
              workflowHref(`/dashboard/workflow/${encodeURIComponent(id)}`),
              { scroll: false }
            )
          }
        />
      </div>
    </div>
  );
}
export default function WorkflowPageBoundary() {
  return <WorkflowScopeBoundary page={WorkflowDetailPage} />;
}
