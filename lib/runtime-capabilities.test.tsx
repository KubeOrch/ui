import React, { useEffect, useState } from "react";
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
  useDirectClusterAvailability,
} from "./runtime-capabilities";

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  token: "session-a" as string | null,
  user: { id: "user-a" } as { id: string } | null,
}));
const route = vi.hoisted(() => ({ pathname: "/dashboard/workflow/editor" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({
    children,
    description,
  }: {
    children: React.ReactNode;
    description?: string;
  }) => (
    <>
      <p>{description}</p>
      {children}
    </>
  ),
}));
vi.mock("@/components/clusters/AgentInstallationPanel", () => ({
  AgentInstallationPanel: () => null,
}));
vi.mock("@/components/credentials/CredentialRetirement", () => ({
  CredentialRetirement: () => <div>Personal credential management retired</div>,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth),
}));

function Actions() {
  const builds = useLegacySurfaceAvailability("builds");
  const terminal = useLegacySurfaceAvailability("resources");
  const workflows = useLegacySurfaceAvailability("workflows");
  const direct = useDirectClusterAvailability();
  return (
    <>
      <button disabled={!builds.available}>Build</button>
      <button disabled={!terminal.available}>Terminal</button>
      <button disabled={!workflows.available}>Run</button>
      <button disabled={!direct.available}>Direct connection</button>
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.isAuthenticated = true;
  auth.token = "session-a";
  auth.user = { id: "user-a" };
  route.pathname = "/dashboard/workflow/editor";
});

describe("deployment availability", () => {
  it("keeps disabled or unverified Community source pages quiet without forms or build fetches", async () => {
    route.pathname = "/dashboard/build/new";
    const fetchedBuild = vi.fn();
    function BuildSurface() {
      useEffect(() => {
        fetchedBuild();
      }, []);
      return (
        <form aria-label="Source build">
          <button>Start build</button>
        </form>
      );
    }
    for (const flag of [false, undefined]) {
      vi.mocked(api.get).mockResolvedValueOnce({
        data: {
          deploymentMode: "community",
          unavailableLegacySurfaces: [],
          ...(flag !== undefined ? { workspaceBuildsAvailable: flag } : {}),
        },
      });
      const view = render(
        <RuntimeCapabilitiesProvider>
          <LegacyPageAvailability>
            <BuildSurface />
          </LegacyPageAvailability>
        </RuntimeCapabilitiesProvider>
      );
      await screen.findByText(
        "Source builds are disabled for this Community instance. Ask its administrator to configure a local build driver."
      );
      expect(
        screen.queryByRole("form", { name: "Source build" })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Start build" })
      ).not.toBeInTheDocument();
      expect(fetchedBuild).not.toHaveBeenCalled();
      expect(
        screen.queryByText(/unavailable in hosted mode/)
      ).not.toBeInTheDocument();
      view.unmount();
    }
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(
      vi
        .mocked(api.get)
        .mock.calls.every(([url]) => url === "/runtime-capabilities")
    ).toBe(true);
  });
  it("fails closed for a malformed explicit build capability", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        deploymentMode: "community",
        unavailableLegacySurfaces: [],
        workspaceBuildsAvailable: "true",
      },
    });
    render(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Build" })).toBeDisabled();
  });
  it.each([
    ["hosted", true, false],
    ["community", undefined, false],
    ["community", false, false],
    ["community", true, true],
  ])(
    "requires the explicit Community direct connection capability",
    async (deploymentMode, workspaceDirectClustersAvailable, expected) => {
      vi.mocked(api.get).mockResolvedValueOnce({
        data: {
          deploymentMode,
          unavailableLegacySurfaces: [],
          workspaceDirectClustersAvailable,
        },
      });
      render(
        <RuntimeCapabilitiesProvider>
          <Actions />
        </RuntimeCapabilitiesProvider>
      );
      await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
      await act(async () => {});
      expect(
        screen
          .getByRole("button", { name: "Direct connection" })
          .hasAttribute("disabled")
      ).toBe(!expected);
    }
  );
  it("fails closed for a malformed explicit direct connection capability", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        deploymentMode: "community",
        unavailableLegacySurfaces: [],
        workspaceDirectClustersAvailable: "true",
      },
    });
    render(
      <RuntimeCapabilitiesProvider>
        <Actions />
      </RuntimeCapabilitiesProvider>
    );
    await screen.findByRole("alert");
    expect(
      screen.getByRole("button", { name: "Direct connection" })
    ).toBeDisabled();
  });
  it("preserves enabled source-page child state during JWT refresh and discards it on real logout/account changes", async () => {
    route.pathname = "/dashboard/build/editor";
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
      data: {
        deploymentMode: "community",
        unavailableLegacySurfaces: [],
        workspaceBuildsAvailable: true,
      },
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
        data: {
          deploymentMode: "community",
          unavailableLegacySurfaces: [],
          workspaceBuildsAvailable: true,
        },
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
        data: {
          deploymentMode: "community",
          unavailableLegacySurfaces: [],
          workspaceBuildsAvailable: true,
        },
      })
    );
    expect(screen.getByRole("button", { name: "Build" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Terminal" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
  });

  it("disables hosted surfaces and clears availability immediately on account changes", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        deploymentMode: "community",
        unavailableLegacySurfaces: [],
        workspaceBuildsAvailable: true,
      },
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
      data: {
        deploymentMode: "community",
        unavailableLegacySurfaces: [],
        workspaceBuildsAvailable: true,
      },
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
