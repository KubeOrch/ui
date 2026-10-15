import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function LegacyResourceDetailPage() {
  return (
    <AppLayout>
      <RetiredDirectView title="Legacy resource review" />
    </AppLayout>
  );
}
