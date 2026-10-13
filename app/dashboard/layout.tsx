import DashboardProtectionRoute from "@/components/protectedroutes/DashboardProtectRoute";
import { RuntimeCapabilitiesProvider } from "@/lib/runtime-capabilities";
import { LegacyPageAvailability } from "@/components/layout/LegacyPageAvailability";
import { Suspense } from "react";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardProtectionRoute>
      <RuntimeCapabilitiesProvider>
        <Suspense
          fallback={
            <div className="p-6 text-sm">Checking feature availability...</div>
          }
        >
          <LegacyPageAvailability>{children}</LegacyPageAvailability>
        </Suspense>
      </RuntimeCapabilitiesProvider>
    </DashboardProtectionRoute>
  );
}
