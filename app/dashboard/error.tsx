"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { errorReporter } from "@/lib/utils/errorReporter";

/**
 * Shown when a dashboard page crashes. Each page renders its own AppLayout,
 * so the fallback renders it again to keep the sidebar and top bar usable.
 * Next.js clears this boundary when the pathname changes.
 */
export default function DashboardError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // A link to the current path would not clear the error, so hide it there.
  const onDashboard = usePathname() === "/dashboard";
  // Effects run twice in Strict Mode; report each error only once.
  const reported = useRef<Error | null>(null);

  useEffect(() => {
    if (reported.current === error) return;
    reported.current = error;
    errorReporter.report(error, {
      source: "DashboardError",
      severity: "fatal",
      metadata: { digest: error.digest },
    });
  }, [error]);

  return (
    <AppLayout>
      <div
        role="alert"
        className="flex min-h-[400px] flex-col items-center justify-center gap-4 p-8 text-center"
      >
        <h2 className="text-xl font-semibold">This page could not be shown</h2>
        <p className="text-sm text-muted-foreground">
          Try again, or use the navigation to open another page.
        </p>
        <div className="flex gap-2">
          <Button onClick={() => retry()}>Try again</Button>
          {!onDashboard && (
            <Button variant="outline" asChild>
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
          )}
        </div>
      </div>
    </AppLayout>
  );
}