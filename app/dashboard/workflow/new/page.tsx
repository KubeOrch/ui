"use client";

import { WorkspaceNewWorkflow } from "@/components/workflow/WorkspaceNewWorkflow";
import { WorkflowScopeBoundary } from "@/components/workflow/WorkflowScopeBoundary";
import { workflowWorkspaceId } from "@/lib/workflow-scope";
import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function WorkflowCreationPage() {
  return <WorkflowScopeBoundary page={WorkflowCreationRouter} />;
}
function WorkflowCreationRouter() {
  return workflowWorkspaceId() ? (
    <WorkspaceNewWorkflow />
  ) : (
    <AppLayout>
      <RetiredDirectView title="Create a workspace draft" />
    </AppLayout>
  );
}
