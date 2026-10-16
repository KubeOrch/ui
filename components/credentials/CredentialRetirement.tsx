"use client";
import Link from "next/link";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceReadState } from "@/components/workspace/WorkspaceReadState";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
export function CredentialRetirement({
  kind,
}: {
  kind: "registry" | "channel";
}) {
  const context = useWorkspace();
  const path = `/dashboard/integrations/${kind === "registry" ? "registries" : "notifications"}`;
  return (
    <PageContainer
      title={
        kind === "registry" ? "Container Registries" : "Notification Channels"
      }
      description="Personal credential management has been retired. Select a workspace to manage current credentials."
    >
      <div className="space-y-3 py-6">
        {context?.workspaces?.map(workspace => (
          <Button key={workspace.id} asChild variant="outline">
            <Link
              href={`${path}?workspaceId=${encodeURIComponent(workspace.id)}`}
            >
              Open {workspace.name}
            </Link>
          </Button>
        ))}
        {!context?.workspaces?.length && (
          <WorkspaceReadState context={context} />
        )}
      </div>
    </PageContainer>
  );
}
