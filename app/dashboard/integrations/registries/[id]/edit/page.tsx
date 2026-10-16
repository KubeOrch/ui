import { AppLayout } from "@/components/layout/AppLayout";
import { CredentialRetirement } from "@/components/credentials/CredentialRetirement";
export default function RetiredRegistryPage() {
  return (
    <AppLayout>
      <CredentialRetirement kind="registry" />
    </AppLayout>
  );
}
