"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import { getApplication } from "@/lib/services/platform";
import {
  listWorkspaceBuildRegistries,
  startBuild,
  type StartBuildRequest,
} from "@/lib/services/build";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import type { Application } from "@/lib/types/platform";
import { buildComponents, canManageBuilds } from "./BuildApplicationSelection";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { credentialGrant } from "@/lib/credential-authority";

export function WorkspaceBuildForm() {
  const context = useWorkspace();
  const workspace = context?.workspace;
  const workspaceId = workspace?.id;
  const availability = useLegacySurfaceAvailability("builds");
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  const applicationId = params.get("applicationId") || "";
  const scope =
    account &&
    context?.userId === account &&
    workspace &&
    params.get("workspaceId") === workspace.id &&
    !context.error &&
    !context.loading
      ? `${account}:${epoch}:${credentialGrant(workspace)}`
      : null;
  const read = useCallback(
    () => getApplication(workspaceId!, applicationId),
    [workspaceId, applicationId]
  );
  const application = useScopedRead(
    scope && applicationId && availability.available
      ? `${scope}:new-build:${applicationId}`
      : null,
    read
  );
  const selected =
    application.data &&
    application.data.workspaceId === workspace?.id &&
    application.data.id === applicationId
      ? application.data
      : undefined;
  return (
    <PageContainer
      title="New build"
      description="Create an immutable image and a Plan for review."
    >
      {!account ||
      context?.userId !== account ||
      !context?.userId ||
      context.loading ||
      context.error ||
      !workspace ? (
        <WorkspaceReadState context={context} />
      ) : !availability.available ? (
        <ReadState
          message={availability.message || "Builds are unavailable."}
        />
      ) : !canManageBuilds(workspace) ? (
        <ReadState message="An unrestricted workspace owner or administrator must start source builds." />
      ) : !applicationId ? (
        <ReadState message="Choose an application from Builds before starting a build." />
      ) : application.loading ? (
        <ReadState message="Loading application..." />
      ) : application.error ? (
        <ReadState
          error
          message={application.error}
          retry={application.retry}
        />
      ) : selected ? (
        <BuildForm
          key={`${scope}:${selected.id}:${selected.authorizationRevision}`}
          application={selected}
          refresh={application.retry}
        />
      ) : (
        <ReadState
          error
          message="Application does not match the current workspace."
        />
      )}
    </PageContainer>
  );
}

function BuildForm({
  application,
  refresh,
}: {
  application: Application;
  refresh: () => void;
}) {
  const router = useRouter();
  const readRegistries = useCallback(
    () => listWorkspaceBuildRegistries(application.workspaceId),
    [application.workspaceId]
  );
  const registries = useScopedRead(
    `${application.workspaceId}:build-registries:${application.id}`,
    readRegistries
  );
  const components = buildComponents(application);
  const [componentId, setComponentId] = useState(components[0]?.id || "");
  const [registryId, setRegistryId] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceCommit, setSourceCommit] = useState("");
  const [contextPath, setContextPath] = useState(".");
  const [dockerfilePath, setDockerfilePath] = useState("Dockerfile");
  const [imageRepository, setImageRepository] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const replay = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  const usableRegistries = (registries.data || []).filter(
    registry =>
      registry.credentialsConfigured &&
      !registry.requiresCredentialReplacement &&
      registry.status !== "revoked"
  );
  const selectedRegistry = usableRegistries.find(
    registry => registry.id === registryId
  );
  const revisionAvailable =
    Number.isSafeInteger(application.authorizationRevision) &&
    application.authorizationRevision! >= 0;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      pending ||
      !selectedRegistry ||
      !revisionAvailable ||
      !components.some(component => component.id === componentId)
    )
      return;
    const request: StartBuildRequest = {
      componentId,
      sourceUrl,
      sourceCommit,
      contextPath,
      dockerfilePath,
      imageRepository,
      expectedApplicationRevision: application.authorizationRevision!,
      registryCredential: {
        kind: "registry",
        id: selectedRegistry.id,
        revision: selectedRegistry.revision,
      },
    };
    const body = JSON.stringify(request);
    if (replay.current?.body !== body)
      replay.current = { body, key: crypto.randomUUID() };
    controller.current = new AbortController();
    setPending(true);
    setError("");
    try {
      const build = await startBuild(
        application.workspaceId,
        application.id,
        request,
        replay.current.key,
        controller.current.signal
      );
      if (!active.current) return;
      replay.current = null;
      router.push(
        `/dashboard/build/${encodeURIComponent(build.id)}?workspaceId=${encodeURIComponent(application.workspaceId)}&applicationId=${encodeURIComponent(application.id)}`
      );
    } catch (error) {
      if (!active.current) return;
      setError(
        getErrorMessage(
          error,
          "Build could not be started. Refresh current application and registry connections, then retry."
        )
      );
    } finally {
      if (active.current) setPending(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{application.name}</CardTitle>
        <CardDescription>
          A successful build records the digest, immutable revision and proposed
          Plan. Review and approval happen separately. Deployment has not run.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {application.status === "archived" ? (
          <ReadState message="Archived applications cannot start builds." />
        ) : !revisionAvailable ? (
          <ReadState
            message="The current application revision is unavailable. Refresh the application."
            retry={refresh}
          />
        ) : !components.length ? (
          <ReadState message="No supported image component is available. Builds support a single image-bearing Deployment, StatefulSet, DaemonSet, Job or CronJob component." />
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-2">
              <Label htmlFor="build-component">Component</Label>
              <select
                id="build-component"
                value={componentId}
                disabled={pending}
                onChange={event => setComponentId(event.target.value)}
                className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
              >
                {components.map(component => (
                  <option key={component.id} value={component.id}>
                    {component.id} ({component.type})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-registry">Registry connection</Label>
              <select
                id="build-registry"
                value={registryId}
                disabled={pending || registries.loading}
                onChange={event => setRegistryId(event.target.value)}
                className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
              >
                <option value="">Select a registry connection</option>
                {usableRegistries.map(registry => (
                  <option key={registry.id} value={registry.id}>
                    {registry.name}
                  </option>
                ))}
              </select>
              {registries.error && <p role="alert">{registries.error}</p>}
              {!registries.loading && !usableRegistries.length && (
                <p className="text-sm text-muted-foreground">
                  No registry connections are available for this workspace.
                </p>
              )}
              <Button
                variant="outline"
                type="button"
                disabled={pending}
                onClick={registries.retry}
              >
                Refresh registry connections
              </Button>
              <Button variant="link" type="button" asChild>
                <Link
                  href={`/dashboard/integrations/registries?workspaceId=${encodeURIComponent(application.workspaceId)}`}
                >
                  Manage registry connections
                </Link>
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-source">Public HTTPS repository</Label>
              <Input
                id="build-source"
                type="url"
                required
                value={sourceUrl}
                disabled={pending}
                onChange={event => setSourceUrl(event.target.value)}
                placeholder="https://example.com/team/project.git"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-commit">Pinned source commit</Label>
              <Input
                id="build-commit"
                required
                value={sourceCommit}
                disabled={pending}
                onChange={event => setSourceCommit(event.target.value)}
                placeholder="Full commit SHA"
              />
              <p className="text-sm text-muted-foreground">
                Enter the full immutable commit identifier. Branches and tags
                are unavailable.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-context">Build context</Label>
              <Input
                id="build-context"
                required
                value={contextPath}
                disabled={pending}
                onChange={event => setContextPath(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-dockerfile">Dockerfile path</Label>
              <Input
                id="build-dockerfile"
                required
                value={dockerfilePath}
                disabled={pending}
                onChange={event => setDockerfilePath(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="build-image">Image repository</Label>
              <Input
                id="build-image"
                required
                value={imageRepository}
                disabled={pending}
                onChange={event => setImageRepository(event.target.value)}
                placeholder="team/project"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex gap-3">
              <Button type="submit" disabled={pending || !selectedRegistry}>
                {pending ? "Starting build..." : "Start build"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  refresh();
                }}
              >
                Refresh current state
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
