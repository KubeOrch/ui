import React, { useState } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { LegacyPageAvailability } from "@/components/layout/LegacyPageAvailability";
import {
  RuntimeCapabilitiesProvider,
  useLegacySurfaceAvailability,
} from "./runtime-capabilities";

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  token: "session-a" as string | null,
  user: { id: "user-a" } as { id: string } | null,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/workflow/editor",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("@/components/clusters/AgentInstallationPanel", () => ({
  AgentInstallationPanel: () => null,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth),
}));

function Actions() {
  const builds = useLegacySurfaceAvailability("builds");
  const terminal = useLegacySurfaceAvailability("resources");
  const workflows = useLegacySurfaceAvailability("workflows");
  return (
    <>
      <button disabled={!builds.available}>Build</button>
      <button disabled={!terminal.available}>Terminal</button>
      <button disabled={!workflows.available}>Run</button>
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.isAuthenticated = true;
  auth.token = "session-a";
  auth.user = { id: "user-a" };
});

describe("deployment availability", () => {
  it("preserves Community child state during JWT refresh and discards it on real logout/account changes", async () => {
    function Editor() {
      const [value, setValue] = useState("");
      return (
        <input
          aria-label="Unsaved workflow"
          value={value}
          onChange={event => setValue(event.target.value)}
        />
      );
    }
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { deploymentMode: "community", unavailableLegacySurfaces: [] },
    });
    let finish!: (response: unknown) => void;
    vi.mocked(api.get).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const content = () => (
      <RuntimeCapabilitiesProvider>
        <LegacyPageAvailability>
          <Editor />
        </LegacyPageAvailability>
      </RuntimeCapabilitiesProvider>
    );
    const view = render(content());
    const original = await screen.findByRole("textbox", {
      name: "Unsaved workflow",
    });
    fireEvent.change(original, { target: { value: "unsaved state" } });
    auth.token = "routine-refreshed-token";
    view.rerender(content());
    expect(screen.getByRole("textbox", { name: "Unsaved workflow" })).toBe(
      original
    );
    expect(original).toHaveValue("unsaved state");
    expect(api.get).toHaveBeenCalledOnce();
    // Even retained store fields cannot keep a logged-out account authorized.
    auth.isAuthenticated = false;
    view.rerender(content());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    auth.isAuthenticated = true;
    auth.user = { id: "user-b" };
    auth.token = "session-b";
    view.rerender(content());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
    await act(async () =>
      finish({
        data: { deploymentMode: "community", unavailableLegacySurfaces: [] },
      })
    );
    expect(
      screen.getByRole("textbox", { name: "Unsaved workflow" })
    ).toHaveValue("");
  });
  it("keeps execution disabled until verified and enables Community behavior", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(api.get).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    render(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    expect(screen.getByRole("button", { name: "Build" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Terminal" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    await act(async () =>
      finish({
        data: { deploymentMode: "community", unavailableLegacySurfaces: [] },
      })
    );
    expect(screen.getByRole("button", { name: "Build" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Terminal" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
  });

  it("disables hosted surfaces and clears availability immediately on account changes", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { deploymentMode: "community", unavailableLegacySurfaces: [] },
    });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        deploymentMode: "hosted",
        unavailableLegacySurfaces: ["builds", "resources", "workflows"],
      },
    });
    const view = render(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Build" })).toBeEnabled()
    );
    auth.token = "session-b";
    auth.user = { id: "user-b" };
    view.rerender(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    expect(screen.getByRole("button", { name: "Build" })).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Hosted mode")
    );
    expect(screen.getByRole("button", { name: "Terminal" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    auth.token = null;
    auth.user = null;
    view.rerender(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Build" })).toBeDisabled();
  });

  it("keeps unavailable/error states disabled and permits retry", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { deploymentMode: "community", unavailableLegacySurfaces: [] },
    });
    render(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "could not be verified"
      )
    );
    expect(screen.getByRole("button", { name: "Build" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Build" })).toBeEnabled()
    );
  });
});
