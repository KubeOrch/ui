"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createWorkflow,
  migrateWorkflow,
  type LegacyWorkflow,
} from "@/lib/services/workflow";
import { workflowHref } from "@/lib/workflow-scope";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { useWorkflowMutation } from "@/lib/hooks/useWorkflowMutation";
import { WorkflowAuthorityFields } from "./WorkflowAuthorityFields";

export function WorkflowDefinitionForm({
  legacy,
  onCancel,
  onComplete,
  controller,
}: {
  legacy?: LegacyWorkflow;
  onCancel?: () => void;
  onComplete?: (id: string) => void;
  controller?: ReturnType<typeof useWorkflowMutation>;
}) {
  const router = useRouter();
  const workspace = useWorkflowAuthority(state => state.workspace)!;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [binding, setBinding] = useState({ environmentId: "", namespace: "" });
  const localMutation = useWorkflowMutation();
  const mutation = controller || localMutation;
  const canWrite = legacy
    ? workspace.accessScope == null &&
      (workspace.role === "owner" || workspace.role === "admin") &&
      legacy.status !== "quarantined" &&
      legacy.status !== "archived"
    : ["owner", "admin", "operator", "member"].includes(workspace.role);
  const disabled = mutation.busy || mutation.uncertain;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canWrite || disabled) return;
    const body = { name: name.trim(), description, ...binding };
    try {
      await mutation.run(
        legacy?.revision || 0,
        action =>
          legacy
            ? migrateWorkflow(
                { ...body, workflow_id: legacy.id, nodes: [], edges: [] },
                action
              )
            : createWorkflow(body, action),
        result => {
          const id = result.workflow.id;
          if (onComplete) onComplete(id);
          else
            router.push(
              workflowHref(`/dashboard/workflow/${encodeURIComponent(id)}`)
            );
        }
      );
    } catch {
      /* The mutation owns the finite error and exact retry. */
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {legacy && (
        <p role="status" className="text-sm text-muted-foreground">
          Replace original record {legacy.id} with a fresh empty definition in
          this workspace. Its primary graph and cluster binding are replaced.
          Old versions and runtime history stay unavailable and are not copied.
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor="workflow-name">Name</Label>
        <Input
          id="workflow-name"
          value={name}
          onChange={event => setName(event.target.value)}
          maxLength={200}
          required
          disabled={disabled}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="workflow-description">Description</Label>
        <Textarea
          id="workflow-description"
          value={description}
          onChange={event => setDescription(event.target.value)}
          maxLength={8192}
          disabled={disabled}
        />
      </div>
      <WorkflowAuthorityFields
        {...binding}
        onChange={(environmentId, namespace) =>
          setBinding({ environmentId, namespace })
        }
        disabled={disabled}
      />
      {!canWrite && (
        <p role="status">
          Your current role or this record state does not permit a fresh
          definition.
        </p>
      )}
      {mutation.error && <p role="alert">{mutation.error}</p>}
      {mutation.uncertain && (
        <Button type="button" disabled={mutation.busy} onClick={mutation.retry}>
          Retry exact action
        </Button>
      )}
      <Button
        type="submit"
        disabled={
          disabled ||
          !canWrite ||
          !name.trim() ||
          !binding.environmentId ||
          !binding.namespace
        }
      >
        {mutation.busy
          ? "Saving..."
          : legacy
            ? "Replace with fresh definition"
            : "Create Workflow"}
      </Button>
      {onCancel && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </Button>
      )}
    </form>
  );
}

export function WorkspaceNewWorkflow() {
  const router = useRouter();
  return (
    <AppLayout>
      <PageContainer
        title="New Workflow"
        description="Create a workspace workflow definition"
        breadcrumbs={[
          { label: "Workflows", href: workflowHref("/dashboard/workflow") },
          { label: "New Workflow" },
        ]}
      >
        <Card>
          <CardHeader>
            <CardTitle>Workflow details</CardTitle>
          </CardHeader>
          <CardContent>
            <WorkflowDefinitionForm
              onCancel={() => router.push(workflowHref("/dashboard/workflow"))}
            />
          </CardContent>
        </Card>
      </PageContainer>
    </AppLayout>
  );
}
