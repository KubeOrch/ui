import React from "react";
import { CheckCircle2, AlertCircle, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NodeSettingsConfig } from "../NodeSettingsPanel";
import { SecretNodeData, SecretKeyEntry } from "@/lib/types/nodes";
import { useWorkflowStore } from "@/stores/WorkflowStore";

// Generate a stable unique ID for a key entry
const generateKeyId = () =>
  `key_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

// Status renderer for Secret nodes
function SecretStatus({ data }: { data: SecretNodeData }) {
  if (!data._status) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Status</h3>
        <Badge
          variant={
            data._status.state === "created"
              ? "default"
              : data._status.state === "error"
                ? "destructive"
                : "secondary"
          }
          className="flex items-center gap-1"
        >
          {data._status.state === "created" && (
            <CheckCircle2 className="h-3 w-3" />
          )}
          {data._status.state === "error" && (
            <AlertCircle className="h-3 w-3" />
          )}
          {data._status.state || "Pending"}
        </Badge>
      </div>

      {data._secretCreated && (
        <div className="rounded-md bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 p-3">
          <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" />
            Secret exists in Kubernetes
          </p>
        </div>
      )}

      {data._status.message && (
        <div className="rounded-md bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">
            {data._status.message}
          </p>
        </div>
      )}
    </div>
  );
}

// Only key names belong to a definition; execution values are unavailable.
function SecretKeysEditor({
  data,
  nodeId,
  editable,
}: {
  data: SecretNodeData;
  nodeId: string;
  editable: boolean;
}) {
  const updateNodeData = useWorkflowStore(state => state.updateNodeData);
  const keys = data.keys || [];
  function update(next: SecretKeyEntry[]) {
    updateNodeData(nodeId, { ...data, keys: next });
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Secret key names</h3>
        {editable && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => update([...keys, { id: generateKeyId(), name: "" }])}
          >
            <Plus className="h-3 w-3 mr-1" />
            Add Key
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Secret values and workflow execution are unavailable. This definition
        stores key names only.
      </p>
      {keys.map(entry => (
        <div key={entry.id} className="flex items-center gap-2">
          <Label className="sr-only" htmlFor={entry.id}>
            Secret key name
          </Label>
          <Input
            id={entry.id}
            value={entry.name}
            disabled={!editable}
            placeholder="SECRET_KEY"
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
              aria-label="Remove secret key name"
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

export const secretSettingsConfig: NodeSettingsConfig = {
  title: "Secret Settings",
  sections: [
    {
      id: "basic",
      title: "Basic Configuration",
      fields: [
        {
          id: "namespace",
          label: "Namespace",
          type: "text",
          field: "namespace",
          placeholder: "default",
        },
        {
          id: "secretType",
          label: "Secret Type",
          type: "select",
          field: "secretType",
          options: [
            { value: "Opaque", label: "Opaque (Generic)" },
            { value: "kubernetes.io/tls", label: "TLS Certificate" },
            {
              value: "kubernetes.io/dockerconfigjson",
              label: "Docker Registry",
            },
          ],
        },
        {
          id: "mountPath",
          label: "Mount Path",
          type: "text",
          field: "mountPath",
          placeholder: "/etc/secrets",
          description:
            "Directory path where Secret will be mounted in containers",
        },
      ],
    },
  ],
  statusRenderer: data => <SecretStatus data={data as SecretNodeData} />,
  extraContent: (data, { nodeId, editable }) => (
    <SecretKeysEditor
      data={data as SecretNodeData}
      nodeId={nodeId}
      editable={editable}
    />
  ),
};
