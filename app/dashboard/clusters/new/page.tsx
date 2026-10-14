import { AppLayout } from "@/components/layout/AppLayout";
import { PageContainer } from "@/components/layout/PageContainer";
import { AgentInstallationPanel } from "@/components/clusters/AgentInstallationPanel";

export default function NewClusterPage() {
  return (
    <AppLayout>
      <PageContainer
        title="Install Observe Agent"
        description="Connect an environment and namespace through an outbound read-only Agent."
      >
        <AgentInstallationPanel />
      </PageContainer>
    </AppLayout>
  );
}
