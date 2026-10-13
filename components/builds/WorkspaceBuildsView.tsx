"use client";

import { useCallback } from "react";
import Link from "next/link";
import { PageContainer } from "@/components/layout/PageContainer";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { listBuilds } from "@/lib/services/build";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import {
  BuildApplicationSelection,
  useBuildApplication,
  canManageBuilds,
} from "./BuildApplicationSelection";

export function WorkspaceBuildsView() {
  const state = useBuildApplication();
  const { selected, scope, workspace, params, router } = state;
  const workspaceId = workspace?.id;
  const applicationId = selected?.id;
  const availability = useLegacySurfaceAvailability("builds");
  const cursor = params.get("cursor") || "";
  const read = useCallback(
    () => listBuilds(workspaceId!, applicationId!, cursor),
    [workspaceId, applicationId, cursor]
  );
  const builds = useScopedRead(
    availability.available && scope && selected
      ? `${scope}:builds:${selected.id}:${cursor}`
      : null,
    read
  );
  const query =
    workspace && selected
      ? `workspaceId=${encodeURIComponent(workspace.id)}&applicationId=${encodeURIComponent(selected.id)}`
      : "";
  return (
    <PageContainer
      title="Builds"
      description="Build source into immutable images and Plans for review."
    >
      <div className="space-y-4">
        <BuildApplicationSelection state={state} />
        {!availability.available && (
          <ReadState
            message={availability.message || "Builds are unavailable."}
          />
        )}
        {selected && availability.available && (
          <>
            <div className="flex gap-3">
              <Button variant="outline" onClick={builds.retry}>
                Refresh builds
              </Button>
              {workspace &&
                canManageBuilds(workspace) &&
                selected.status !== "archived" && (
                  <Button asChild>
                    <Link href={`/dashboard/build/new?${query}`}>
                      New build
                    </Link>
                  </Button>
                )}
            </div>
            {builds.loading ? (
              <ReadState message="Loading builds..." />
            ) : builds.error ? (
              <ReadState error message={builds.error} retry={builds.retry} />
            ) : builds.data?.items.length ? (
              builds.data.items.map(build => (
                <Card key={build.id}>
                  <CardHeader>
                    <CardTitle className="text-base">
                      <Link
                        href={`/dashboard/build/${encodeURIComponent(build.id)}?${query}`}
                      >
                        {build.imageRepository}
                      </Link>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <Badge variant="outline">{build.status}</Badge>
                    <p>Component: {build.componentId}</p>
                    <p className="break-all">
                      Source commit: {build.sourceCommit}
                    </p>
                    <p>Stage: {build.stage}</p>
                    <p>{build.createdAt}</p>
                  </CardContent>
                </Card>
              ))
            ) : (
              <ReadState message="No builds have been started for this application." />
            )}
            {builds.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => {
                  const query = new URLSearchParams(params.toString());
                  query.set("cursor", builds.data!.nextCursor!);
                  router.push(`/dashboard/build?${query.toString()}`);
                }}
              >
                More builds
              </Button>
            )}
          </>
        )}
      </div>
    </PageContainer>
  );
}
