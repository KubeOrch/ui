import { AppLayout } from "@/components/layout/AppLayout";
import { DirectConnectionsPanel } from "@/components/clusters/DirectConnectionsPanel";

export default function DirectConnectionsPage() {
  return (
    <AppLayout>
      <DirectConnectionsPanel />
    </AppLayout>
  );
}
