import React, { useEffect } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LegacyPageAvailability } from "./LegacyPageAvailability";

const route = vi.hoisted(() => ({
  pathname: "/dashboard/resources/pod",
  workspaceId: null as string | null,
  available: false,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () =>
    new URLSearchParams(
      route.workspaceId ? { workspaceId: route.workspaceId } : {}
    ),
}));
vi.mock("@/lib/runtime-capabilities", () => ({
  useLegacySurfaceAvailability: () => ({
    available: route.available,
    message: "Unavailable in hosted mode",
  }),
}));
vi.mock("./AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/clusters/AgentInstallationPanel", () => ({
  AgentInstallationPanel: () => <div>Install Observe Agent</div>,
}));
vi.mock("@/components/credentials/CredentialRetirement", () => ({
  CredentialRetirement: () => <div>Personal credential management retired</div>,
}));
vi.mock("./PageContainer", () => ({
  PageContainer: ({
    children,
    description,
  }: {
    children: React.ReactNode;
    description: string;
  }) => (
    <>
      {description}
      {children}
    </>
  ),
}));

describe("hosted page availability", () => {
  it("keeps the workspace Observe installer available while excluding the direct cluster form", () => {
    route.pathname = "/dashboard/clusters/new";
    route.workspaceId = null;
    route.available = false;
    const mounted = vi.fn();
    function LegacyClusterForm() {
      useEffect(mounted, []);
      return <div>Direct cluster credentials</div>;
    }
    render(
      <LegacyPageAvailability>
        <LegacyClusterForm />
      </LegacyPageAvailability>
    );
    expect(screen.getByText("Install Observe Agent")).toBeInTheDocument();
    expect(
      screen.queryByText("Direct cluster credentials")
    ).not.toBeInTheDocument();
    expect(mounted).not.toHaveBeenCalled();
  });
  it("does not mount legacy direct URL pages or their data/stream effects", () => {
    const mounted = vi.fn();
    function LegacyDataPage() {
      useEffect(mounted, []);
      return <div>Legacy page</div>;
    }
    for (const pathname of [
      "/dashboard",
      "/dashboard/resources/pod",
      "/dashboard/clusters/new",
      "/dashboard/build/new",
      "/dashboard/integrations/registries",
      "/dashboard/integrations/notifications",
      "/dashboard/monitoring/alerts/legacy",
      "/dashboard/monitoring/metrics",
      "/dashboard/notifications/legacy",
    ]) {
      route.pathname = pathname;
      route.workspaceId = null;
      route.available = false;
      const view = render(
        <LegacyPageAvailability>
          <LegacyDataPage />
        </LegacyPageAvailability>
      );
      expect(screen.queryByText("Legacy page")).not.toBeInTheDocument();
      if (pathname.startsWith("/dashboard/integrations/")) {
        expect(
          screen.getByText("Personal credential management retired")
        ).toBeInTheDocument();
      } else {
        expect(
          screen.getByText("Unavailable in hosted mode")
        ).toBeInTheDocument();
        expect(
          screen.getByRole("link", { name: "Open applications" })
        ).toHaveAttribute("href", "/dashboard/applications");
      }
      view.unmount();
    }
    expect(mounted).not.toHaveBeenCalled();
  });

  it("permits workspace workflows and safe application/integration pages", () => {
    for (const [pathname, workspaceId] of [
      ["/dashboard/workflow/id", "workspace"],
      ["/dashboard/workflow", null],
      ["/dashboard/applications/id", null],
      ["/dashboard/integrations/opencost", null],
      ["/dashboard/integrations/notifications", "workspace"],
      ["/dashboard/integrations/registries", "workspace"],
      ["/dashboard/integrations/plugins", null],
      ["/dashboard/monitoring/alerts", null],
      ["/dashboard/monitoring/alerts", "workspace"],
      ["/dashboard/notifications", null],
      ["/dashboard/notifications", "workspace"],
    ]) {
      route.pathname = pathname!;
      route.workspaceId = workspaceId;
      route.available = false;
      const view = render(
        <LegacyPageAvailability>
          <div>Scoped page</div>
        </LegacyPageAvailability>
      );
      expect(screen.getByText("Scoped page")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("keeps other notification paths closed even with a workspace query", () => {
    route.pathname = "/dashboard/integrations/notifications/other";
    route.workspaceId = "workspace";
    route.available = false;
    render(
      <LegacyPageAvailability>
        <div>Unscoped notification editor</div>
      </LegacyPageAvailability>
    );
    expect(
      screen.queryByText("Unscoped notification editor")
    ).not.toBeInTheDocument();
  });

  it("keeps verified Community legacy pages available", () => {
    route.pathname = "/dashboard/resources/pod";
    route.workspaceId = null;
    route.available = true;
    render(
      <LegacyPageAvailability>
        <div>Community resources</div>
      </LegacyPageAvailability>
    );
    expect(screen.getByText("Community resources")).toBeInTheDocument();
  });
});
