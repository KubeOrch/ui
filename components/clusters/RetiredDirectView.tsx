"use client";

import Link from "next/link";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { PageContainer } from "@/components/layout/PageContainer";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function RetiredDirectView({
  title = "Cluster access",
}: {
  title?: string;
}) {
  const workspace = useWorkspace()?.workspace;
  const query = workspace
    ? `?workspaceId=${encodeURIComponent(workspace.id)}`
    : "";
  return (
    <PageContainer
      title={title}
      description="Choose a workspace connection or observation source."
    >
      <Card>
        <CardContent className="space-y-4 py-6">
          <p role="status">
            Personal direct clusters, global resource views, metrics, logs, and
            terminals have been retired. Existing records require explicit
            review by their original owner.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="outline">
              <Link href={`/dashboard/direct-clusters${query}`}>
                Open direct connections
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/dashboard/inventory${query}`}>
                Open Observe inventory
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/dashboard/applications${query}`}>
                Open applications
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
