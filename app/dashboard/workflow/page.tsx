"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { WorkflowContextControls } from "@/components/workflow/WorkflowContextControls";
import { WorkflowScopeBoundary } from "@/components/workflow/WorkflowScopeBoundary";
import { workflowHref, workflowWorkspaceId } from "@/lib/workflow-scope";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import { useWorkflowMutation } from "@/lib/hooks/useWorkflowMutation";
import {
  listWorkflows,
  cloneWorkflow,
  updateWorkflowStatus,
  type WorkflowMetadata,
} from "@/lib/services/workflow";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

function WorkflowPage() {
  const router = useRouter();
  const workspace = useWorkflowAuthority(state => state.workspace);
  const [cursor, setCursor] = useState("");
  const [action, setAction] = useState<{
    kind: "clone" | "archive";
    record: WorkflowMetadata;
  }>();
  const [name, setName] = useState("");
  const mutation = useWorkflowMutation();
  const read = useCallback(
    (signal: AbortSignal) => listWorkflows(cursor, signal),
    [cursor]
  );
  const page = useDirectRead(
    workflowWorkspaceId() ? `workflows:${cursor}` : null,
    read
  );
  const canWrite =
    workspace &&
    ["owner", "admin", "operator", "member"].includes(workspace.role);
  async function confirm() {
    if (!action) return;
    const captured = action;
    try {
      await mutation.run(
        captured.record.revision,
        options =>
          captured.kind === "clone"
            ? cloneWorkflow(captured.record, name.trim(), options)
            : updateWorkflowStatus(captured.record, "archived", options),
        result => {
          setAction(undefined);
          page.retry();
          if (captured.kind === "clone")
            router.push(
              workflowHref(
                `/dashboard/workflow/${encodeURIComponent(result.workflow.id)}`
              )
            );
        }
      );
    } catch {}
  }
  return (
    <AppLayout>
      <PageContainer
        title="Workflow Designer"
        description="Workspace definitions and version history"
        actions={
          canWrite ? (
            <Button
              disabled={mutation.busy || mutation.uncertain}
              onClick={() =>
                router.push(workflowHref("/dashboard/workflow/new"))
              }
            >
              New Workflow
            </Button>
          ) : undefined
        }
      >
        <WorkflowContextControls reload={page.retry} controller={mutation} />
        {page.loading && <p role="status">Loading workflow metadata...</p>}
        {page.error && (
          <div className="space-y-2">
            <p role="alert">
              Unable to verify current workflow metadata. Refresh access and
              retry.
            </p>
            <Button onClick={page.retry}>Retry workflows</Button>
          </div>
        )}
        {page.data?.workflows.length === 0 && (
          <p>No workflow definitions in the permitted scope.</p>
        )}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {page.data?.workflows.map(record => (
            <Card key={record.id}>
              <CardHeader>
                <CardTitle>{record.name}</CardTitle>
                <Badge variant="outline">{record.status}</Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {record.description}
                </p>
                <p className="text-sm">
                  Namespace: {record.namespace}; revision {record.revision};
                  version {record.current_version}
                </p>
                <Button
                  variant="outline"
                  onClick={() =>
                    router.push(
                      workflowHref(
                        `/dashboard/workflow/${encodeURIComponent(record.id)}`
                      )
                    )
                  }
                >
                  Open definition
                </Button>
                {canWrite && (
                  <Button
                    variant="outline"
                    disabled={mutation.busy || mutation.uncertain}
                    onClick={() => {
                      setAction({ kind: "clone", record });
                      setName(`${record.name} (Copy)`);
                    }}
                  >
                    Clone definition
                  </Button>
                )}
                {record.can_edit && (
                  <Button
                    variant="outline"
                    disabled={mutation.busy || mutation.uncertain}
                    onClick={() => setAction({ kind: "archive", record })}
                  >
                    Archive definition
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
        {page.data?.pageInfo.hasMore && (
          <Button
            variant="outline"
            disabled={mutation.busy || mutation.uncertain}
            onClick={() => setCursor(page.data!.pageInfo.nextCursor!)}
          >
            More workflows
          </Button>
        )}
        {cursor && (
          <Button variant="outline" onClick={() => setCursor("")}>
            First workflows
          </Button>
        )}
        {action && (
          <Card className="mt-4">
            <CardHeader>
              <CardTitle>
                {action.kind === "clone"
                  ? "Clone definition"
                  : "Archive definition"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {action.kind === "clone" ? (
                <>
                  <Label htmlFor="clone-name">Name</Label>
                  <Input
                    id="clone-name"
                    value={name}
                    maxLength={200}
                    disabled={mutation.busy || mutation.uncertain}
                    onChange={event => setName(event.target.value)}
                  />
                </>
              ) : (
                <p>
                  Archive {action.record.name}. The permitted definition and
                  history remain readable; editing stops.
                </p>
              )}
              <Button
                disabled={
                  mutation.busy ||
                  mutation.uncertain ||
                  (action.kind === "clone" && !name.trim())
                }
                onClick={confirm}
              >
                Confirm {action.kind}
              </Button>
              <Button
                variant="outline"
                disabled={mutation.busy || mutation.uncertain}
                onClick={() => setAction(undefined)}
              >
                Cancel
              </Button>
            </CardContent>
          </Card>
        )}
        {mutation.error && <p role="alert">{mutation.error}</p>}
        {mutation.uncertain && (
          <Button disabled={mutation.busy} onClick={mutation.retry}>
            Retry exact action
          </Button>
        )}
      </PageContainer>
    </AppLayout>
  );
}
export default function WorkflowPageBoundary() {
  return <WorkflowScopeBoundary page={WorkflowPage} />;
}
