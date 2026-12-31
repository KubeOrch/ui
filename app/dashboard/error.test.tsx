import React, { StrictMode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { ErrorBoundary } from "next/dist/client/components/error-boundary";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorReporter } from "@/lib/utils/errorReporter";
import DashboardError from "./error";

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => (
    <>
      <nav>Sidebar</nav>
      {children}
    </>
  ),
}));

let path = "/dashboard/clusters";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

let crash = true;
function Page() {
  if (crash) throw new Error("boom");
  return <p>Page content</p>;
}

const router = { refresh: vi.fn() } as never;

function tree(pathname: string) {
  path = pathname;
  return (
    <StrictMode>
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value={pathname}>
          <ErrorBoundary errorComponent={DashboardError}>
            <Page />
          </ErrorBoundary>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    </StrictMode>
  );
}

describe("dashboard error page", () => {
  beforeEach(() => {
    crash = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps navigation and reports the error once", () => {
    const report = vi.spyOn(errorReporter, "report");
    render(tree("/dashboard/clusters"));

    expect(screen.getByText("Sidebar")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("offers the dashboard link only away from the dashboard", () => {
    const link = { name: "Go to dashboard" };
    const view = render(tree("/dashboard/clusters"));
    expect(screen.getByRole("link", link)).toBeInTheDocument();
    view.unmount();

    render(tree("/dashboard"));
    expect(screen.queryByRole("link", link)).not.toBeInTheDocument();
  });

  it("recovers when the user retries", async () => {
    render(tree("/dashboard/clusters"));
    crash = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Page content")).toBeInTheDocument();
  });

  it("clears the error after moving to another page", async () => {
    const view = render(tree("/dashboard/clusters"));
    crash = false;
    view.rerender(tree("/dashboard/resources"));

    expect(await screen.findByText("Page content")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});