import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function LegacyClusterEditPage() {
  return (
    <AppLayout>
      <RetiredDirectView title="Legacy cluster review" />
    </AppLayout>
  );
}
