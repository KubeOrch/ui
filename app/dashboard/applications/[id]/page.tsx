"use client";
import { AppLayout } from "@/components/layout/AppLayout";
import { ApplicationDetailView } from "@/components/workspace/ApplicationDetailView";
export default function ApplicationPage() {
  return (
    <AppLayout>
      <ApplicationDetailView />
    </AppLayout>
  );
}
