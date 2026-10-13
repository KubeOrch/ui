"use client";
import { AppLayout } from "@/components/layout/AppLayout";
import { ClusterInventoryView } from "@/components/workspace/ClusterInventoryView";

export default function InventoryPage() {
  return (
    <AppLayout>
      <ClusterInventoryView />
    </AppLayout>
  );
}
