import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function MetricsPage() {
  return (
    <AppLayout>
      <RetiredDirectView title="Cluster metrics" />
    </AppLayout>
  );
}
