"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { WorkspaceInboxPanel } from "@/components/notification/WorkspaceInboxPanel";

export default function NotificationsPage() {
  return (
    <AppLayout>
      <WorkspaceInboxPanel />
    </AppLayout>
  );
}
