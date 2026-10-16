"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function IntegrationsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const workspace = params.get("workspaceId");

  useEffect(() => {
    // Redirect to registries by default
    router.replace(
      `/dashboard/integrations/registries${workspace ? `?workspaceId=${encodeURIComponent(workspace)}` : ""}`
    );
  }, [router, workspace]);

  return null;
}
