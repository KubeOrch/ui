"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { WorkspaceAlertsPanel } from "@/components/monitoring/WorkspaceAlertsPanel";

export default function AlertsPage() {
  return (
    <AppLayout>
      <WorkspaceAlertsPanel />
    </AppLayout>
  );
}
