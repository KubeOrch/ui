"use client";
import { useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useWorkspace } from "./WorkspaceProvider";
import { ReadState, WorkspaceReadState } from "./WorkspaceReadState";
import { getApplication, getEnvironment } from "@/lib/services/platform";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ApplicationDeliveryView } from "./ApplicationDeliveryView";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";

export function ApplicationDetailView() {
  const builds = useLegacySurfaceAvailability("builds");
  const context = useWorkspace();
  const { id } = useParams<{ id: string }>();
  const workspace = context?.workspace;
  const scope =
    context?.userId && workspace && !context.error
      ? `${context.userId}:${workspace.id}`
      : null;
  const readApplication = useCallback(
    () => getApplication(workspace!.id, id),
    [workspace?.id, id]
  );
  const application = useScopedRead(
    scope ? `${scope}:application:${id}` : null,
    readApplication
  );
  const applicationMatchesScope =
    !!application.data && application.data.workspaceId === workspace?.id;
  const environmentId = applicationMatchesScope
    ? application.data?.environmentId
    : undefined;
  const readEnvironment = useCallback(
    () => getEnvironment(workspace!.id, environmentId!),
    [workspace?.id, environmentId]
  );
  const environment = useScopedRead(
    scope && environmentId ? `${scope}:environment:${environmentId}` : null,
    readEnvironment
  );
  const unavailable =
    !context?.userId || context.loading || context.error || !workspace;
  return (
    <PageContainer
      title="Application"
      description="Saved application definition"
      breadcrumbs={[
        { label: "Dashboard", href: "/dashboard" },
        {
          label: "Applications",
          href: workspace
            ? `/dashboard/applications?workspaceId=${encodeURIComponent(workspace.id)}`
            : "/dashboard/applications",
        },
        { label: application.data?.name || "Details" },
      ]}
    >
      {unavailable ? (
        <WorkspaceReadState context={context} />
      ) : application.loading ? (
        <ReadState message="Loading application..." />
      ) : application.error ? (
        <ReadState
          error
          message={application.error}
          retry={application.retry}
        />
      ) : application.data && applicationMatchesScope ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{application.data.name}</CardTitle>
              <CardDescription>
                {application.data.description || "No description"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Badge variant="outline">{application.data.status}</Badge>
              <dl className="grid gap-2 text-sm">
                <dt>Workspace</dt>
                <dd>{workspace!.name}</dd>
                <dt>Environment</dt>
                <dd>{environment.data?.name || environmentId}</dd>
                <dt>Created</dt>
                <dd>{application.data.createdAt}</dd>
                <dt>Updated</dt>
                <dd>{application.data.updatedAt}</dd>
              </dl>
              {environment.error && (
                <ReadState
                  error
                  message={environment.error}
                  retry={environment.retry}
                />
              )}
            </CardContent>
          </Card>
          <ApplicationDeliveryView
            key={`${scope}:${application.data.id}:${application.data.environmentId}:${application.data.updatedAt}`}
            scope={scope!}
            application={application.data}
            costAccess={!workspace!.accessScope}
          />
          <Card>
            <CardHeader>
              <CardTitle>Desired state</CardTitle>
              <CardDescription>
                Saved configuration. Observe inventory maps resources carrying
                canonical application ownership labels.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-auto rounded-md bg-muted p-4 text-sm">
                {JSON.stringify(application.data.desiredState, null, 2)}
              </pre>
            </CardContent>
          </Card>
          <Link
            className="text-sm text-primary underline"
            href={`/dashboard/inventory?workspaceId=${encodeURIComponent(workspace!.id)}&environmentId=${encodeURIComponent(application.data.environmentId)}&applicationId=${encodeURIComponent(application.data.id)}`}
          >
            View observed application resources
          </Link>
          {builds.available && (
            <Link
              className="text-sm text-primary underline"
              href={`/dashboard/build?workspaceId=${encodeURIComponent(workspace!.id)}&applicationId=${encodeURIComponent(application.data.id)}`}
            >
              View application builds
            </Link>
          )}
          <Link
            className="text-sm text-primary underline"
            href={`/dashboard/applications?workspaceId=${encodeURIComponent(workspace!.id)}&environmentId=${encodeURIComponent(application.data.environmentId)}`}
          >
            View applications in this environment
          </Link>
        </div>
      ) : (
        <ReadState message="Application does not belong to the active workspace." />
      )}
    </PageContainer>
  );
}
