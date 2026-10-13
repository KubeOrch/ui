import { IntegrationConnectionsPanel } from "@/components/integrations/IntegrationConnectionsPanel";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
export default function ConnectionsPage() {
  return (
    <AppLayout>
      <PageContainer title="Integration connections">
        <IntegrationConnectionsPanel />
      </PageContainer>
    </AppLayout>
  );
}
