"use client";

import { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { listApplications, getApplication } from "@/lib/services/platform";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import type { Application } from "@/lib/types/platform";

export function useBuildApplication() {
  const context = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const workspace = context?.workspace;
  const workspaceId = workspace?.id;
  const applicationId = params.get("applicationId") || "";
  const scope =
    context?.userId && workspace && !context.error && !context.loading
      ? `${context.userId}:${workspace.id}`
      : null;
  const cursor = params.get("applicationCursor") || "";
  const readOptions = useCallback(
    () =>
      listApplications(workspaceId!, {
        limit: 25,
        ...(cursor ? { cursor } : {}),
      }),
    [workspaceId, cursor]
  );
  const applications = useScopedRead(
    scope ? `${scope}:build-applications:${cursor}` : null,
    readOptions
  );
  const readApplication = useCallback(
    () => getApplication(workspaceId!, applicationId),
    [workspaceId, applicationId]
  );
  const application = useScopedRead(
    scope && applicationId
      ? `${scope}:build-application:${applicationId}`
      : null,
    readApplication
  );
  const selected =
    application.data &&
    application.data.workspaceId === workspace?.id &&
    application.data.id === applicationId
      ? application.data
      : undefined;
  const select = (id: string) => {
    const query = new URLSearchParams(params.toString());
    query.set("applicationId", id);
    query.delete("cursor");
    router.push(`/dashboard/build?${query.toString()}`);
  };
  return {
    context,
    workspace,
    scope,
    applicationId,
    applications,
    application,
    selected,
    select,
    params,
    router,
  };
}

export function BuildApplicationSelection({
  state,
}: {
  state: ReturnType<typeof useBuildApplication>;
}) {
  const {
    context,
    workspace,
    applications,
    application,
    selected,
    applicationId,
    select,
    params,
    router,
  } = state;
  if (!context?.userId || context.loading || context.error || !workspace)
    return <WorkspaceReadState context={context} />;
  if (applications.loading)
    return <ReadState message="Loading applications..." />;
  if (applications.error)
    return (
      <ReadState
        error
        message={applications.error}
        retry={applications.retry}
      />
    );
  const options = [
    ...new Map(
      [
        ...(applications.data?.items || []),
        ...(selected ? [selected] : []),
      ].map(item => [item.id, item])
    ).values(),
  ];
  return (
    <div className="space-y-3">
      <Label htmlFor="build-application">Application</Label>
      <select
        id="build-application"
        className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
        value={applicationId}
        onChange={event => select(event.target.value)}
      >
        <option value="">Select an application</option>
        {options.map(item => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
      {!options.length && (
        <p className="text-sm text-muted-foreground">
          No applications are available in this workspace.
        </p>
      )}
      {applications.data?.pageInfo.nextCursor && (
        <Button
          variant="outline"
          onClick={() => {
            const query = new URLSearchParams(params.toString());
            query.set(
              "applicationCursor",
              applications.data!.pageInfo.nextCursor!
            );
            router.push(`/dashboard/build?${query.toString()}`);
          }}
        >
          More applications
        </Button>
      )}
      {application.loading && (
        <ReadState message="Loading selected application..." />
      )}
      {application.error && (
        <ReadState
          error
          message={application.error}
          retry={application.retry}
        />
      )}
      {application.data && !selected && (
        <ReadState
          error
          message="Application does not match the current workspace."
        />
      )}
    </div>
  );
}

export function buildComponents(
  application: Application
): { id: string; type: string }[] {
  const nodes = application.desiredState.nodes;
  if (!Array.isArray(nodes)) return [];
  const seen = new Set<string>();
  const supported = new Set([
    "deployment",
    "statefulset",
    "daemonset",
    "job",
    "cronjob",
  ]);
  const components: { id: string; type: string }[] = [];
  for (const value of nodes) {
    if (!value || typeof value !== "object") return [];
    const node = value as Record<string, unknown>;
    if (typeof node.id !== "string" || !node.id || seen.has(node.id)) return [];
    seen.add(node.id);
    if (typeof node.type === "string" && supported.has(node.type))
      components.push({ id: node.id, type: node.type });
  }
  return components;
}

export function canManageBuilds(workspace: {
  role: string;
  accessScope?: unknown;
}) {
  return (
    (workspace.role === "owner" || workspace.role === "admin") &&
    workspace.accessScope == null
  );
}
