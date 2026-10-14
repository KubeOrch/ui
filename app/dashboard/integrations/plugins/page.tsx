"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { WorkspaceExtensionsPanel } from "@/components/extensions/WorkspaceExtensionsPanel";

export default function PluginsPage() {
  return (
    <AppLayout>
      <WorkspaceExtensionsPanel />
    </AppLayout>
  );
}
