import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function DashboardPage() {
  return (
    <AppLayout>
      <RetiredDirectView title="Workspace dashboard" />
    </AppLayout>
  );
}
