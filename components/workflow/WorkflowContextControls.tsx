"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { getWorkspace, listWorkspaces } from "@/lib/services/platform";
import {
  listLegacyWorkflows,
  migrateWorkflow,
  type Workflow,
} from "@/lib/services/workflow";
import { workflowWorkspaceId } from "@/lib/workflow-scope";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Workspace } from "@/lib/types/platform";

export function WorkflowContextControls({
  reload,
  onWritePermission,
}: {
  reload: () => void;
  onWritePermission?: (allowed: boolean) => void;
}) {
  const router = useRouter();
  const workspaceId = workflowWorkspaceId();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [legacy, setLegacy] = useState<Workflow[]>([]);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showTargets, setShowTargets] = useState(false);
  useEffect(() => {
    if (!workspaceId && !showTargets) return;
    let current = true;
    (async () => {
      try {
        if (!workspaceId) {
          const response = await listWorkspaces({ limit: 100 });
          if (current) setWorkspaces(response.items);
          return;
        }
        const selected = await getWorkspace(workspaceId);
        if (!current) return;
        setWorkspace(selected);
        onWritePermission?.(selected.role !== "viewer");
        if (selected.role === "owner" || selected.role === "admin") {
          const items = await listLegacyWorkflows();
          if (current) setLegacy(items);
        }
      } catch (err) {
        if (current)
          setError(getErrorMessage(err, "Unable to load migration choices."));
      }
    })();
    return () => {
      current = false;
    };
  }, [workspaceId, showTargets, onWritePermission]);
  const migrate = async () => {
    setBusy(true);
    setError("");
    try {
      await migrateWorkflow(chosen);
      setLegacy(items => items.filter(item => item.id !== chosen));
      setChosen("");
      reload();
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          "Migration could not complete. Retry the same workspace."
        )
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 mb-4">
      <p className="text-sm text-muted-foreground">
        {workspaceId
          ? `Workspace workflows${workspace ? `: ${workspace.name} (${workspace.role})` : ""}. Editing and version history are available; execution requires workspace cluster authorization.`
          : "Community workflows. Select a workspace explicitly to create or migrate workspace definitions."}
      </p>
      {workspaceId ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => router.push("/dashboard/workflow")}
        >
          Community workflows
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowTargets(true)}
        >
          Choose workspace
        </Button>
      )}
      {showTargets && !workspaceId && (
        <div className="space-y-2">
          <Label htmlFor="workflow-workspace">Workspace</Label>
          <Select
            onValueChange={id => {
              useWorkspaceStore.getState().select(id);
              router.push(
                `/dashboard/workflow?workspaceId=${encodeURIComponent(id)}`
              );
            }}
          >
            <SelectTrigger id="workflow-workspace">
              <SelectValue placeholder="Select workspace" />
            </SelectTrigger>
            <SelectContent>
              {workspaces.map(item => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {workspaceId && legacy.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="legacy-workflow">Migrate a workflow you own</Label>
          <Select value={chosen} onValueChange={setChosen} disabled={busy}>
            <SelectTrigger id="legacy-workflow">
              <SelectValue placeholder="Select Community workflow" />
            </SelectTrigger>
            <SelectContent>
              {legacy.map(item => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            Migration moves the definition and history into this workspace and
            detaches its legacy cluster. Run active workflows only after
            establishing workspace cluster authorization.
          </p>
          <Button disabled={!chosen || busy} onClick={migrate}>
            {busy ? "Migrating..." : "Migrate to this workspace"}
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
