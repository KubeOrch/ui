"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import {
  getBuild,
  cancelBuild,
  publishBuild,
  getBuildPlan,
  isBuildInProgress,
  type Build,
} from "@/lib/services/build";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";
import { getErrorMessage } from "@/lib/utils/errorHandling";
import { canManageBuilds } from "./BuildApplicationSelection";

export function WorkspaceBuildDetail() {
  const context = useWorkspace();
  const workspace = context?.workspace;
  const params = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const applicationId = params.get("applicationId") || "";
  const availability = useLegacySurfaceAvailability("builds");
  const scope =
    context?.userId && workspace && !context.loading && !context.error
      ? `${context.userId}:${workspace.id}:${applicationId}:${id}`
      : null;
  return (
    <PageContainer
      title="Build"
      description="Source build status and immutable handoff result."
    >
      {!context?.userId || context.loading || context.error || !workspace ? (
        <WorkspaceReadState context={context} />
      ) : !availability.available ? (
        <ReadState
          message={availability.message || "Builds are unavailable."}
        />
      ) : !applicationId ? (
        <ReadState message="Choose this build from its workspace application." />
      ) : (
        <BuildDetail
          key={scope}
          workspaceId={workspace.id}
          applicationId={applicationId}
          buildId={id}
          scope={scope!}
          manage={canManageBuilds(workspace)}
          allowPlanRead={workspace.accessScope == null}
        />
      )}
    </PageContainer>
  );
}

function BuildDetail({
  workspaceId,
  applicationId,
  buildId,
  scope,
  manage,
  allowPlanRead,
}: {
  workspaceId: string;
  applicationId: string;
  buildId: string;
  scope: string;
  manage: boolean;
  allowPlanRead: boolean;
}) {
  const [build, setBuild] = useState<Build>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const active = useRef(true);
  const actionController = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      actionController.current?.abort();
    };
  }, []);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const next = await getBuild(
          workspaceId,
          applicationId,
          buildId,
          controller.signal
        );
        if (!current) return;
        setBuild(next);
        setError("");
        setLoading(false);
        if (isBuildInProgress(next.status)) timer = setTimeout(refresh, 2000);
      } catch (error) {
        if (current) {
          setBuild(undefined);
          setError(getErrorMessage(error, "Build could not be loaded."));
          setLoading(false);
        }
      }
    };
    setLoading(true);
    void refresh();
    return () => {
      current = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [workspaceId, applicationId, buildId, attempt]);
  const act = async (kind: "cancel" | "publish") => {
    if (!build || pending || loading || !manage) return;
    setPending(true);
    setActionError("");
    actionController.current = new AbortController();
    try {
      const next = await (kind === "cancel" ? cancelBuild : publishBuild)(
        workspaceId,
        applicationId,
        buildId,
        build.revision,
        actionController.current.signal
      );
      if (active.current) {
        setBuild(next);
        setAttempt(value => value + 1);
      }
    } catch (error) {
      if (active.current) {
        setActionError(
          getErrorMessage(
            error,
            "Current build state changed. Refresh and retry."
          )
        );
        setAttempt(value => value + 1);
      }
    } finally {
      if (active.current) setPending(false);
    }
  };
  const query = `workspaceId=${encodeURIComponent(workspaceId)}&applicationId=${encodeURIComponent(applicationId)}`;
  if (loading && !build) return <ReadState message="Loading build..." />;
  if (error)
    return (
      <ReadState
        error
        message={error}
        retry={() => setAttempt(value => value + 1)}
      />
    );
  if (!build) return <ReadState message="Build is unavailable." />;
  return (
    <div className="space-y-4">
      <div className="flex gap-3">
        <Button asChild variant="outline">
          <Link href={`/dashboard/build?${query}`}>Application builds</Link>
        </Button>
        <Button
          variant="outline"
          disabled={loading || pending}
          onClick={() => setAttempt(value => value + 1)}
        >
          Refresh status
        </Button>
        {manage &&
          (build.status === "queued" || build.status === "running") && (
            <Button
              variant="destructive"
              disabled={pending || loading}
              onClick={() => void act("cancel")}
            >
              {pending ? "Requesting cancellation..." : "Cancel build"}
            </Button>
          )}
        {manage && build.status === "failed" && build.imageDigest && (
          <Button
            disabled={pending || loading}
            onClick={() => void act("publish")}
          >
            {pending ? "Retrying handoff..." : "Retry handoff"}
          </Button>
        )}
      </div>
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{build.imageRepository}</CardTitle>
          <CardDescription>
            Publication creates a proposed Plan. Approval and execution are
            separate.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Badge variant="outline">{build.status}</Badge>
          <dl className="grid gap-2">
            <dt>Current stage</dt>
            <dd>{build.stage}</dd>
            <dt>Component</dt>
            <dd>{build.componentId}</dd>
            <dt>Captured application revision</dt>
            <dd>{build.applicationRevision}</dd>
            <dt>Source repository</dt>
            <dd className="break-all">{build.sourceUrl}</dd>
            <dt>Pinned source commit</dt>
            <dd className="break-all">{build.sourceCommit}</dd>
            <dt>Build context</dt>
            <dd>{build.contextPath}</dd>
            <dt>Dockerfile</dt>
            <dd>{build.dockerfilePath}</dd>
            <dt>Registry connection revision</dt>
            <dd>{build.registryRevision}</dd>
            <dt>Started</dt>
            <dd>{build.createdAt}</dd>
            <dt>Updated</dt>
            <dd>{build.updatedAt}</dd>
          </dl>
          {(build.status === "failed" || build.status === "cancelled") &&
            build.failureCode &&
            build.failureCode !== "ready_for_review" && (
              <p role="alert">Build stopped: {build.failureCode}</p>
            )}
          {build.publication?.reason && (
            <p role="status">{build.publication.reason}</p>
          )}
          {build.status === "publishing" && (
            <p>
              The verified image is being handed off. Cancellation is
              unavailable while this write completes.
            </p>
          )}
        </CardContent>
      </Card>
      {build.imageDigest && <BuildResult build={build} />}
      {build.publication?.status === "ready-for-review" &&
        build.publication.planId &&
        allowPlanRead && (
          <PlanPreview
            scope={scope}
            workspaceId={workspaceId}
            applicationId={applicationId}
            planId={build.publication.planId}
            desiredRevision={build.publication.desiredRevision}
          />
        )}
      <Card>
        <CardHeader>
          <CardTitle>Build events</CardTitle>
          <CardDescription>
            Stage and outcome metadata reported by the build service.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {build.events?.length ? (
            build.events.map((event, index) => (
              <p key={`${event.at}:${index}`}>
                {event.at} — {event.stage}: {event.code}
              </p>
            ))
          ) : (
            <p>No build events are available.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function BuildResult({ build }: { build: Build }) {
  const ready = build.publication?.status === "ready-for-review";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {ready ? "Ready for Plan review" : "Verified image"}
        </CardTitle>
        <CardDescription>
          {ready
            ? "The immutable Artifact, desired revision, Release and proposed Plan were recorded."
            : "The image was pushed. Its handoff has not finished."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="grid gap-2">
          <dt>Immutable image</dt>
          <dd className="break-all">{build.image}</dd>
          <dt>Verified registry digest</dt>
          <dd className="break-all">{build.imageDigest}</dd>
          {ready && (
            <>
              <dt>Artifact</dt>
              <dd>{build.publication!.artifactId}</dd>
              <dt>Release</dt>
              <dd>{build.publication!.releaseId}</dd>
              <dt>Desired revision</dt>
              <dd className="break-all">
                {build.publication!.desiredRevision}
              </dd>
              <dt>Plan</dt>
              <dd>{build.publication!.planId}</dd>
            </>
          )}
        </dl>
        <p>Review and approval are required. Deployment has not run.</p>
        <p className="text-muted-foreground">
          SBOM, provenance, scan and deployment validation evidence are
          unavailable.
        </p>
      </CardContent>
    </Card>
  );
}

function PlanPreview({
  scope,
  workspaceId,
  applicationId,
  planId,
  desiredRevision,
}: {
  scope: string;
  workspaceId: string;
  applicationId: string;
  planId: string;
  desiredRevision?: string;
}) {
  const read = useCallback(
    () => getBuildPlan(workspaceId, applicationId, planId),
    [workspaceId, applicationId, planId]
  );
  const plan = useScopedRead(`${scope}:plan:${planId}`, read);
  if (plan.loading) return <ReadState message="Loading Plan for review..." />;
  if (plan.error)
    return <ReadState error message={plan.error} retry={plan.retry} />;
  if (!plan.data || plan.data.desiredRevision !== desiredRevision)
    return (
      <ReadState
        error
        message="Plan does not match the build's immutable revision."
      />
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan review</CardTitle>
        <CardDescription>
          This preview reads the recorded Plan. Approval does not execute a
          deployment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <Badge variant="outline">{plan.data.status}</Badge>
        <p>{plan.data.diffSummary}</p>
        <p>{plan.data.evidenceSummary}</p>
        <dl className="grid gap-2">
          <dt>Validation</dt>
          <dd>
            {plan.data.validation.status}: {plan.data.validation.summary}
          </dd>
          <dt>Cost</dt>
          <dd>
            {plan.data.cost.status}: {plan.data.cost.summary}
          </dd>
          <dt>Policy</dt>
          <dd>
            {plan.data.policy.status}: {plan.data.policy.summary}
          </dd>
        </dl>
        {plan.data.policy.selfApprovalForbidden && (
          <p>
            A different workspace owner or administrator must approve this Plan.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
