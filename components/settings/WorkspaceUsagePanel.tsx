"use client";
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import {
  getWorkspaceUsage,
  USAGE_LABELS,
} from "@/lib/services/workspace-usage";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function UsageRead({
  workspaceId,
  refreshAccess,
}: {
  workspaceId: string;
  refreshAccess: () => void;
}) {
  const read = useCallback(
    (signal: AbortSignal) => getWorkspaceUsage(workspaceId, signal),
    [workspaceId]
  );
  const result = useDirectRead(workspaceId, read);
  return (
    <div className="space-y-3">
      {result.loading && (
        <p role="status">Loading workspace admission usage...</p>
      )}
      {result.error && (
        <div role="alert" className="space-y-2">
          <p>
            Current workspace usage is unavailable. Previous counts have been
            cleared.
          </p>
          <Button variant="outline" onClick={refreshAccess}>
            Refresh current access
          </Button>
        </div>
      )}
      {result.data && (
        <>
          <p className="text-sm text-muted-foreground">
            Snapshot captured {result.data.capturedAt}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Resource</TableHead>
                <TableHead>Limit</TableHead>
                <TableHead>Committed</TableHead>
                <TableHead>Pending</TableHead>
                <TableHead>Remaining</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.families.map(row => (
                <TableRow key={row.family}>
                  <TableCell>
                    {USAGE_LABELS[row.family]}
                    {row.overLimit ? " (over limit)" : ""}
                  </TableCell>
                  <TableCell>{row.limit}</TableCell>
                  <TableCell>{row.committed}</TableCell>
                  <TableCell>{row.pending}</TableCell>
                  <TableCell>{row.remaining}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button variant="outline" onClick={result.retry}>
            Refresh usage
          </Button>
        </>
      )}
    </div>
  );
}
function UsageActions({
  workspaceId,
  refreshAccess,
}: {
  workspaceId: string;
  refreshAccess: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setShown(value => !value)}>
        {shown ? "Close usage" : "Show workspace usage"}
      </Button>
      {shown && (
        <UsageRead workspaceId={workspaceId} refreshAccess={refreshAccess} />
      )}
    </>
  );
}
export function WorkspaceUsagePanel() {
  const context = useWorkspace(),
    params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  const workspace = context?.workspace,
    requested = params.get("workspaceId");
  const current =
    !!account &&
    context?.userId === account &&
    !context.loading &&
    !context.error &&
    workspace &&
    (!requested || requested === workspace.id);
  const allowed =
    current &&
    (workspace.role === "owner" || workspace.role === "admin") &&
    workspace.accessScope == null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspace usage</CardTitle>
        <CardDescription>
          Metadata admission limits for the current workspace
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Pending admissions keep their capacity until explicitly resolved.
          Archiving or revoking a resource does not automatically free admission
          history.
        </p>
        <p className="text-sm text-muted-foreground">
          These limits cover metadata admissions. Execution, rate, audit and
          storage budgets have separate operating limits.
        </p>
        {allowed ? (
          <UsageActions
            key={`${account}:${epoch}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope)}:${params.toString()}`}
            workspaceId={workspace.id}
            refreshAccess={context.retry}
          />
        ) : (
          <p>
            {current
              ? "Unrestricted workspace owners and admins can view aggregate usage."
              : "Verifying the current workspace and access..."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
