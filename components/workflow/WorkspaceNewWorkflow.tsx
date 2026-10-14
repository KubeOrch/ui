"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createWorkflow } from "@/lib/services/workflow";
import { getWorkspace } from "@/lib/services/platform";
import { workflowHref, workflowWorkspaceId } from "@/lib/workflow-scope";
import { getErrorMessage } from "@/lib/utils/errorHandling";

export function WorkspaceNewWorkflow() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  useEffect(() => {
    let current = true;
    getWorkspace(workflowWorkspaceId()!)
      .then(workspace => {
        if (current) setCanWrite(workspace.role !== "viewer");
      })
      .catch(err => {
        if (current)
          setError(
            getErrorMessage(err, "Unable to verify workspace membership.")
          );
      });
    return () => {
      current = false;
    };
  }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canWrite) {
      setError("Your workspace role does not allow creating workflows.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await createWorkflow({ name: name.trim(), description });
      router.push(workflowHref(`/dashboard/workflow/${result.id}`));
    } catch (err) {
      setError(getErrorMessage(err, "Unable to create workspace workflow."));
      setBusy(false);
    }
  };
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
            <p className="text-sm text-muted-foreground mb-4">
              Design and version this workflow in the selected workspace.
              Compose imports are reviewed separately before creating an
              Application draft.
            </p>
            <Button asChild variant="outline" className="mb-4">
              <Link href={workflowHref("/dashboard/imports")}>
                Review Compose imports
              </Link>
            </Button>
            <form onSubmit={submit} className="space-y-4">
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
                disabled={busy || !name.trim() || !canWrite}
              >
                {busy ? "Creating..." : "Create Workflow"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(workflowHref("/dashboard/workflow"))}
              >
                Cancel
              </Button>
            </form>
          </CardContent>
        </Card>
      </PageContainer>
    </AppLayout>
  );
}
