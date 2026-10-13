import { IntegrationConnectionsPanel } from "@/components/integrations/IntegrationConnectionsPanel";
export default function ConnectionsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Integration connections</h1>
      <IntegrationConnectionsPanel />
    </div>
  );
}
