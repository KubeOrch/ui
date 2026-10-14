"use client";
import { AppLayout } from "@/components/layout/AppLayout";
import { WorkspaceImportsPanel } from "@/components/imports/WorkspaceImportsPanel";

export default function ImportsPage() {
  return (
    <AppLayout>
      <WorkspaceImportsPanel />
    </AppLayout>
  );
}
