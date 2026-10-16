"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLegacySurfaceAvailability } from "@/lib/runtime-capabilities";
import { AppLayout } from "./AppLayout";
import { PageContainer } from "./PageContainer";
import { Button } from "@/components/ui/button";
import { AgentInstallationPanel } from "@/components/clusters/AgentInstallationPanel";
import { CredentialRetirement } from "@/components/credentials/CredentialRetirement";

export function legacyPageSurface(
  pathname: string,
  workspaceId: string | null
): string | undefined {
  if (pathname === "/dashboard" || pathname === "/dashboard/")
    return "dashboard";
  const section = pathname.split("/")[2];
  if (section === "workflow") return undefined;
  if (section === "clusters") return "clusters";
  if (section === "resources") return "resources";
  if (section === "build") return "builds";
  if (section === "notifications")
    return pathname === "/dashboard/notifications"
      ? undefined
      : "user-notifications";
  if (section === "monitoring") {
    if (pathname === "/dashboard/monitoring/alerts") return undefined;
    return pathname.split("/")[3] === "alerts" ? "alerts" : "metrics";
  }
  if (section === "integrations") {
    const integration = pathname.split("/")[3];
    if (!integration || integration === "registries")
      return workspaceId && pathname === "/dashboard/integrations/registries"
        ? undefined
        : "registries";
    if (integration === "notifications")
      return workspaceId && pathname === "/dashboard/integrations/notifications"
        ? undefined
        : "notifications";
  }
  return undefined;
}

// Do not mount closed pages: their fetching and stream effects cannot present
// unavailable infrastructure as a transient failure or enter retry loops.
export function LegacyPageAvailability({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const surface = legacyPageSurface(pathname, params.get("workspaceId"));
  const availability = useLegacySurfaceAvailability(surface || "");
  const credentialKind = pathname.startsWith(
    "/dashboard/integrations/registries"
  )
    ? "registry"
    : pathname.startsWith("/dashboard/integrations/notifications")
      ? "channel"
      : undefined;
  if (credentialKind && (surface || !params.get("workspaceId")))
    return (
      <AppLayout>
        <CredentialRetirement kind={credentialKind} />
      </AppLayout>
    );
  if (!surface || availability.available) return <>{children}</>;
  return (
    <AppLayout>
      <PageContainer
        title="Feature availability"
        description={availability.message}
      >
        {pathname === "/dashboard/clusters/new" && <AgentInstallationPanel />}
        <div role="status" className="space-y-4 py-6 text-sm">
          <p>
            Workspace applications and Observe integrations are available from
            the workspace views.
          </p>
          <Button asChild variant="outline">
            <Link href="/dashboard/applications">Open applications</Link>
          </Button>
          <Button asChild variant="outline">
            <Link
              href={
                params.get("workspaceId")
                  ? `/dashboard/direct-clusters?workspaceId=${encodeURIComponent(params.get("workspaceId")!)}`
                  : "/dashboard/direct-clusters"
              }
            >
              Open direct connections
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link
              href={
                params.get("workspaceId")
                  ? `/dashboard/inventory?workspaceId=${encodeURIComponent(params.get("workspaceId")!)}`
                  : "/dashboard/inventory"
              }
            >
              Open Observe inventory
            </Link>
          </Button>
        </div>
      </PageContainer>
    </AppLayout>
  );
}
