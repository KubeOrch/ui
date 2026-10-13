"use client";
import { useWorkspace } from "./WorkspaceProvider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export function WorkspaceSelector() {
  const context = useWorkspace();
  if (!context) return null;
  const {
    workspace,
    workspaces,
    loading,
    error,
    hasMore,
    loadMore,
    retry,
    select,
  } = context;
  const options =
    workspace && !workspaces.some(item => item.id === workspace.id)
      ? [...workspaces, workspace]
      : workspaces;
  return (
    <div className="space-y-2">
      <Label htmlFor="active-workspace">Workspace</Label>
      <Select
        value={workspace?.id || ""}
        onValueChange={select}
        disabled={!options.length}
      >
        <SelectTrigger id="active-workspace">
          <SelectValue
            placeholder={loading ? "Loading workspaces..." : "Select workspace"}
          />
        </SelectTrigger>
        <SelectContent>
          {options.map(item => (
            <SelectItem key={item.id} value={item.id}>
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {workspace && (
        <p className="text-xs text-muted-foreground">
          Membership: {workspace.role}
          {workspace.accessScope &&
            `; ${workspace.accessScope.environments.length} environment grants`}
        </p>
      )}
      {error ? (
        <div>
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={retry}>
            Retry workspaces
          </Button>
        </div>
      ) : !loading && !options.length ? (
        <p className="text-sm text-muted-foreground">No workspaces available</p>
      ) : null}
      {hasMore && (
        <Button
          variant="outline"
          size="sm"
          onClick={loadMore}
          disabled={loading}
        >
          Load more workspaces
        </Button>
      )}
    </div>
  );
}
