"use client";
import { WorkflowScopeBoundary } from "@/components/workflow/WorkflowScopeBoundary";
import { workflowHref, workflowWorkspaceId } from "@/lib/workflow-scope";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import type { Node, Edge } from "reactflow";
import { toast } from "sonner";
import {
  getWorkflow,
  saveWorkflow,
  runWorkflow,
  updateWorkflowStatus,
  type Workflow,
  type WorkflowNode,
  type WorkflowEdge,
} from "@/lib/services/workflow";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import { Logo } from "@/components/ui/logo";
import { useWorkflowStatusStream } from "@/lib/hooks/useWorkflowStatusStream";
import { useWorkflowStore } from "@/stores/WorkflowStore";
import { SecretKeyEntry, EnvVarEntry } from "@/lib/types/nodes";

// Inline loading component for instant display
const LoadingComponent = () => (
  <div className="flex items-center justify-center h-screen bg-background">
    <div className="flex flex-col items-center justify-center gap-4">
      <Logo width={80} height={80} className="animate-pulse" />
    </div>
  </div>
);

const WorkflowCanvas = dynamic(
  () => import("@/components/workflow/WorkflowCanvas"),
  {
    ssr: false,
    loading: LoadingComponent,
  }
);

function WorkflowDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const workflowId = params.id as string;
  const openSettings = searchParams.get("settings") === "open";

  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [nodes, setNodes] = useState<any[]>([]);
  const [edges, setEdges] = useState<any[]>([]);
  const [executionLogs, setExecutionLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  // Real-time workflow status updates via SSE - returns Map<nodeId, status>
  const { nodeStatuses } = useWorkflowStatusStream(
    workflowId,
    !loading && !!workflow && !workflowWorkspaceId()
  );

  useEffect(() => {
    loadWorkflow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflowId]);

  // nodeStatuses is passed directly to WorkflowCanvas which handles merging

  const loadWorkflow = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getWorkflow(workflowId);
      setWorkflow(data);
      setNodes(data.nodes || []);
      setEdges(data.edges || []);
    } catch (error) {
      setLoadError(
        getErrorMessage(
          error,
          "Unable to load workflow. Check your connection and retry."
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (nodes: any[], edges: any[]) => {
    try {
      const response = await saveWorkflow(
        workflowId,
        nodes as WorkflowNode[],
        edges as WorkflowEdge[]
      );
      toast.success("Workflow saved successfully");
      // Use the workflow from save response instead of making another GET request
      if (response.workflow) {
        setWorkflow(response.workflow);
        setNodes(response.workflow.nodes || []);
        setEdges(response.workflow.edges || []);
      }
    } catch (error) {
      if (
        (error as { response?: { status?: number } })?.response?.status !== 401
      ) {
        toast.error(getErrorMessage(error, "Failed to save workflow"));
      }
      throw error;
    }
  };

  const handleRun = async (currentNodes: Node[], currentEdges: Edge[]) => {
    if (workflowWorkspaceId())
      throw new Error(
        "Execution requires workspace cluster and namespace authorization. Editing and version history remain available."
      );
    setRunStatus(null);
    // Persist the exact graph being run before publishing a draft.
    if (workflow?.status === "draft") {
      await saveWorkflow(
        workflowId,
        currentNodes as WorkflowNode[],
        currentEdges as WorkflowEdge[]
      );
    }

    // Auto-publish if in draft mode
    if (workflow?.status === "draft") {
      await updateWorkflowStatus(workflowId, "published");
      // Update local state to reflect published status
      setWorkflow(prev => (prev ? { ...prev, status: "published" } : null));
    }

    // Clear previous logs and show the panel
    setExecutionLogs([]);
    setShowLogs(true);

    // Collect secret values from store (pass-through to K8s, not stored in DB)
    // Transform from { nodeId: { entryId: value } } to { nodeId: { keyName: value } }
    const rawSecretValues = useWorkflowStore.getState().getSecretValues();
    const secretValues: Record<string, Record<string, string>> = {};

    for (const nodeId of Object.keys(rawSecretValues)) {
      const node = currentNodes.find(n => n.id === nodeId);
      if (node?.type === "secret" && node.data?.keys) {
        const keyEntries = node.data.keys as SecretKeyEntry[];
        secretValues[nodeId] = {};
        for (const entry of keyEntries) {
          const value = rawSecretValues[nodeId][entry.id];
          if (entry.name && value !== undefined) {
            secretValues[nodeId][entry.name] = value;
          }
        }
      }
    }

    // Collect env values from store (pass-through to K8s, not stored in DB)
    // Transform from { nodeId: { entryId: value } } to { nodeId: { keyName: value } }
    const rawEnvValues = useWorkflowStore.getState().getEnvValues();
    const envValues = Object.keys(rawEnvValues).reduce(
      (acc, nodeId) => {
        const node = currentNodes.find(n => n.id === nodeId);
        if (
          (node?.type === "deployment" || node?.type === "statefulset") &&
          node.data?.envKeys
        ) {
          const keyEntries = node.data.envKeys as EnvVarEntry[];
          acc[nodeId] = keyEntries.reduce(
            (envAcc, entry) => {
              const value = rawEnvValues[nodeId][entry.id];
              if (entry.name && value !== undefined) {
                envAcc[entry.name] = value;
              }
              return envAcc;
            },
            {} as Record<string, string>
          );
        }
        return acc;
      },
      {} as Record<string, Record<string, string>>
    );

    setRunStatus("submitting");
    let result;
    try {
      result = await runWorkflow(workflowId, {
        secrets: secretValues,
        envVars: envValues,
      });
    } catch (error) {
      // A lost response does not prove the cluster operation failed.
      setRunStatus("unknown");
      throw error;
    }

    // Update logs from the response
    if (result.logs && result.logs.length > 0) {
      setExecutionLogs(result.logs);
    }

    const status = result.run_id ? result.status : "unknown";
    setRunStatus(status || "unknown");
    if (status === "failed") {
      throw new Error(
        "Workflow execution failed. Review the execution logs, check your cluster, and retry."
      );
    }
    if (status === "completed") {
      toast.success("Workflow execution completed");
    } else if (status === "running" || status === "pending") {
      toast.info(
        "Workflow execution started. Follow node status and execution logs for progress."
      );
    } else {
      toast.warning(
        "Execution status is unavailable. Review the logs and cluster state before retrying."
      );
    }
  };

  const handleStatusChange = async (
    status: "draft" | "published" | "archived"
  ) => {
    try {
      const result = await updateWorkflowStatus(workflowId, status);
      if (status === "archived") {
        if (result.warning) {
          toast.warning(result.warning);
        } else {
          toast.success(
            workflowWorkspaceId()
              ? "Workflow archived"
              : "Workflow archived and K8s resources cleaned up"
          );
        }
        router.push(workflowHref("/dashboard/workflow"));
      } else {
        toast.success(
          `Workflow ${status === "draft" ? "unpublished" : status}`
        );
        await loadWorkflow();
      }
    } catch {
      toast.error(`Failed to update workflow status`);
    }
  };

  // Use callbacks to prevent unnecessary re-renders
  const handleNodesChange = useCallback((newNodes: any[]) => {
    setNodes(newNodes);
  }, []);

  const handleEdgesChange = useCallback((newEdges: any[]) => {
    setEdges(newEdges);
  }, []);

  // Clear the settings query param from URL when settings panel is closed
  const handleCloseSettings = useCallback(() => {
    router.replace(workflowHref(`/dashboard/workflow/${workflowId}`), {
      scroll: false,
    });
  }, [router, workflowId]);

  // Close the logs panel
  const handleCloseLogs = useCallback(() => {
    setShowLogs(false);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="flex flex-col items-center justify-center gap-4">
          <Logo width={80} height={80} className="animate-pulse" />
          <p className="text-sm text-muted-foreground animate-pulse">
            Loading workflow...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !workflow) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-background gap-4">
        <p role="alert">{loadError || "Workflow not found"}</p>
        <Button onClick={loadWorkflow}>Retry</Button>
        <Button
          variant="outline"
          onClick={() => router.push(workflowHref("/dashboard/workflow"))}
        >
          Back to workflows
        </Button>
      </div>
    );
  }

  return (
    <div className="h-screen w-full bg-background flex flex-col">
      {workflowWorkspaceId() && (
        <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
          Workspace workflow: editing and version history are available.
          Execution and live status require workspace cluster and namespace
          authorization.
        </p>
      )}
      {!workflowWorkspaceId() &&
        (runStatus || searchParams.get("run") === "open") && (
          <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
            {runStatus
              ? `Execution status: ${runStatus}`
              : "Review your workflow and supply any secret values, then select Run."}
          </p>
        )}
      <div className="flex-1 min-h-0">
        <WorkflowCanvas
          workflow={workflow}
          initialNodes={nodes}
          initialEdges={edges}
          nodeStatuses={nodeStatuses}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onSave={handleSave}
          onRun={workflowWorkspaceId() ? undefined : handleRun}
          onStatusChange={handleStatusChange}
          onArchive={() => handleStatusChange("archived")}
          onWorkflowUpdate={updated => setWorkflow(updated)}
          editable={workflow?.status === "draft" && workflow.can_edit !== false}
          openSettings={openSettings}
          onCloseSettings={handleCloseSettings}
          executionLogs={executionLogs}
          showLogs={showLogs}
          onCloseLogs={handleCloseLogs}
        />
      </div>
    </div>
  );
}

export default function WorkflowPageBoundary() {
  return <WorkflowScopeBoundary page={WorkflowDetailPage} />;
}
