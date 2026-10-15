import React from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  DeploymentNodeData,
  StatefulSetNodeData,
  JobNodeData,
  CronJobNodeData,
  DaemonSetNodeData,
  EnvVarEntry,
} from "@/lib/types/nodes";
import { useWorkflowStore } from "@/stores/WorkflowStore";

export function EnvVarsEditor({
  data,
  nodeId,
  editable,
}: {
  data:
    | DeploymentNodeData
    | StatefulSetNodeData
    | JobNodeData
    | CronJobNodeData
    | DaemonSetNodeData;
  nodeId: string;
  editable: boolean;
}) {
  const updateNodeData = useWorkflowStore(state => state.updateNodeData);
  const keys = data.envKeys || [];
  function update(next: EnvVarEntry[]) {
    updateNodeData(nodeId, { ...data, envKeys: next });
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Environment key names</h3>
        {editable && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              update([...keys, { id: `env_${crypto.randomUUID()}`, name: "" }])
            }
          >
            <Plus className="h-3 w-3 mr-1" />
            Add Variable
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Literal environment values and execution are unavailable. Keep intended
        key names only.
      </p>
      {keys.map(entry => (
        <div key={entry.id} className="flex items-center gap-2">
          <Label className="sr-only" htmlFor={entry.id}>
            Environment key name
          </Label>
          <Input
            id={entry.id}
            value={entry.name}
            disabled={!editable}
            placeholder="ENVIRONMENT_KEY"
            onChange={event =>
              update(
                keys.map(key =>
                  key.id === entry.id
                    ? { ...key, name: event.target.value }
                    : key
                )
              )
            }
          />
          {editable && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove environment key name"
              onClick={() => update(keys.filter(key => key.id !== entry.id))}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
