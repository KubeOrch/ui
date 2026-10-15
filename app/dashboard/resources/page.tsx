import { AppLayout } from "@/components/layout/AppLayout";
import { RetiredDirectView } from "@/components/clusters/RetiredDirectView";

export default function ResourcesPage() {
  return (
    <AppLayout>
      <RetiredDirectView title="Resource inventory" />
    </AppLayout>
  );
}
