import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceBuildForm } from "../WorkspaceBuildForm";
import { WorkspaceBuildDetail } from "../WorkspaceBuildDetail";
import { getApplication } from "@/lib/services/platform";
import {
  startBuild,
  getBuild,
  cancelBuild,
  getBuildPlan,
  listWorkspaceBuildRegistries,
  type Build,
} from "@/lib/services/build";
import type { WorkspaceContextValue } from "@/components/workspace/WorkspaceProvider";
import type { Application } from "@/lib/types/platform";
import { useAuthStore } from "@/stores/AuthStore";

const state = vi.hoisted(() => ({
  context: null as WorkspaceContextValue | null,
  push: vi.fn(),
  available: true,
  params: "workspaceId=w&applicationId=a",
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.params),
  useParams: () => ({ id: "b" }),
  useRouter: () => ({ push: state.push }),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => state.context,
}));
vi.mock("@/lib/runtime-capabilities", () => ({
  useLegacySurfaceAvailability: () => ({
    available: state.available,
    message: "Builds are unavailable in hosted mode.",
  }),
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("@/lib/services/platform", () => ({ getApplication: vi.fn() }));
vi.mock("@/lib/services/build", () => ({
  startBuild: vi.fn(),
  getBuild: vi.fn(),
  cancelBuild: vi.fn(),
  publishBuild: vi.fn(),
  getBuildPlan: vi.fn(),
  listWorkspaceBuildRegistries: vi.fn(),
  isBuildInProgress: (status: string) =>
    ["queued", "running", "publishing"].includes(status),
}));

const application: Application = {
  id: "a",
  workspaceId: "w",
  environmentId: "e",
  name: "Web",
  authorizationRevision: 7,
  desiredState: {
    nodes: [
      {
        id: "web",
        type: "deployment",
        data: {
          templateValues: { Image: "example/web:old", Namespace: "apps" },
        },
      },
    ],
  },
  status: "draft",
  createdAt: "now",
  updatedAt: "now",
};
function build(status: Build["status"] = "completed"): Build {
  return {
    id: "b",
    workspaceId: "w",
    applicationId: "a",
    environmentId: "e",
    componentId: "web",
    applicationRevision: 7,
    sourceUrl: "https://example.com/repo.git",
    sourceCommit: "a".repeat(40),
    contextPath: ".",
    dockerfilePath: "Dockerfile",
    registryId: "r",
    registryRevision: 3,
    imageRepository: "team/web",
    status,
    stage: status,
    revision: 8,
    events: [],
    image: "registry.example.com/team/web@sha256:" + "b".repeat(64),
    imageDigest: "sha256:" + "b".repeat(64),
    publication: {
      status: "ready-for-review",
      artifactId: "artifact",
      releaseId: "release",
      planId: "plan",
      desiredRevision: "r-build-test",
    },
    createdAt: "now",
    updatedAt: "now",
  };
}
function context(role: "owner" | "viewer" = "owner"): WorkspaceContextValue {
  return {
    userId: "user",
    workspace: {
      id: "w",
      name: "Workspace",
      role,
      createdAt: "now",
      updatedAt: "now",
    },
    workspaces: [],
    loading: false,
    hasMore: false,
    loadMore: vi.fn(),
    retry: vi.fn(),
    select: vi.fn(),
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.context = context();
  state.available = true;
  state.params = "workspaceId=w&applicationId=a";
  useAuthStore.getState().setAuthDetails("session", {
    id: "user",
    name: "User",
    email: "user@example.test",
  });
  vi.mocked(getApplication).mockResolvedValue(application);
  vi.mocked(listWorkspaceBuildRegistries).mockResolvedValue([
    {
      id: "r",
      workspaceId: "w",
      name: "Registry",
      registryType: "custom",
      status: "active",
      revision: 3,
      credentialsConfigured: true,
      requiresCredentialReplacement: false,
    },
  ]);
  vi.mocked(getBuild).mockResolvedValue(build());
  vi.mocked(getBuildPlan).mockResolvedValue({
    id: "plan",
    workspaceId: "w",
    applicationId: "a",
    environmentId: "e",
    desiredRevision: "r-build-test",
    source: "managed-build",
    status: "proposed",
    diffSummary: "Pin image",
    validation: { status: "unknown" },
    cost: { status: "unavailable" },
    policy: { status: "unknown", selfApprovalForbidden: true },
  });
});
afterEach(cleanup);
async function fillForm() {
  await screen.findByLabelText("Public HTTPS repository");
  await screen.findByRole("option", { name: "Registry" });
  fireEvent.change(screen.getByLabelText("Registry connection"), {
    target: { value: "r" },
  });
  fireEvent.change(screen.getByLabelText("Public HTTPS repository"), {
    target: { value: "https://example.com/repo.git" },
  });
  fireEvent.change(screen.getByLabelText("Pinned source commit"), {
    target: { value: "a".repeat(40) },
  });
  fireEvent.change(screen.getByLabelText("Image repository"), {
    target: { value: "team/web" },
  });
}

describe("workspace build flows", () => {
  it("waits for the current application proof before credential reads, including refresh", async () => {
    let finish!: (value: Application) => void;
    vi.mocked(getApplication).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    render(<WorkspaceBuildForm />);
    expect(listWorkspaceBuildRegistries).not.toHaveBeenCalled();
    await act(async () => finish(application));
    await fillForm();
    expect(listWorkspaceBuildRegistries).toHaveBeenCalledTimes(1);
    vi.mocked(getApplication).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh current state" })
    );
    await waitFor(() => expect(getApplication).toHaveBeenCalledTimes(2));
    expect(listWorkspaceBuildRegistries).toHaveBeenCalledTimes(1);
    await act(async () => finish(application));
    await screen.findByRole("option", { name: "Registry" });
    expect(listWorkspaceBuildRegistries).toHaveBeenCalledTimes(2);
  });
  it("submits current canonical revision and registry references, then opens the scoped actual job", async () => {
    vi.mocked(startBuild).mockResolvedValue(build("queued"));
    render(<WorkspaceBuildForm />);
    await fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Start build" }));
    await waitFor(() =>
      expect(state.push).toHaveBeenCalledWith(
        "/dashboard/build/b?workspaceId=w&applicationId=a"
      )
    );
    const args = vi.mocked(startBuild).mock.calls[0];
    expect(args.slice(0, 2)).toEqual(["w", "a"]);
    expect(args[2]).toEqual({
      componentId: "web",
      sourceUrl: "https://example.com/repo.git",
      sourceCommit: "a".repeat(40),
      contextPath: ".",
      dockerfilePath: "Dockerfile",
      imageRepository: "team/web",
      expectedApplicationRevision: 7,
      registryCredential: { kind: "registry", id: "r", revision: 3 },
    });
    expect(args[3]).toMatch(/^[a-f0-9-]{36}$/);
    expect(args[4]).toBeInstanceOf(AbortSignal);
    expect(
      screen.queryByLabelText(/password|Build args/i)
    ).not.toBeInTheDocument();
  });
  it("retains the same submission key after a network failure and discards delayed success on account change", async () => {
    vi.mocked(startBuild).mockRejectedValueOnce(
      new Error("Connection interrupted")
    );
    const view = render(<WorkspaceBuildForm />);
    await fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Start build" }));
    await screen.findByText("Connection interrupted");
    let finish!: (result: Build) => void;
    vi.mocked(startBuild).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    fireEvent.click(screen.getByRole("button", { name: "Start build" }));
    await waitFor(() => expect(startBuild).toHaveBeenCalledTimes(2));
    expect(vi.mocked(startBuild).mock.calls[1][3]).toBe(
      vi.mocked(startBuild).mock.calls[0][3]
    );
    state.context = { ...context(), userId: "new-user" };
    view.rerender(<WorkspaceBuildForm />);
    await act(async () => finish(build("queued")));
    expect(state.push).not.toHaveBeenCalled();
    expect(vi.mocked(startBuild).mock.calls[1][4]!.aborted).toBe(true);
  });
  it("does not fetch credentials or mount a start form for viewer or hosted mode", async () => {
    state.context = context("viewer");
    const view = render(<WorkspaceBuildForm />);
    await screen.findByText(/owner or administrator must start/);
    expect(listWorkspaceBuildRegistries).not.toHaveBeenCalled();
    expect(startBuild).not.toHaveBeenCalled();
    state.context = context();
    state.available = false;
    view.rerender(<WorkspaceBuildForm />);
    await screen.findByText("Builds are unavailable in hosted mode.");
    expect(
      screen.queryByRole("button", { name: "Start build" })
    ).not.toBeInTheDocument();
  });
  it("shows the actual immutable result and read-only proposed Plan without execution promises", async () => {
    vi.mocked(getBuild).mockResolvedValue({
      ...build(),
      failureCode: "ready_for_review",
    });
    render(<WorkspaceBuildDetail />);
    await screen.findByText("Ready for Plan review");
    await screen.findByText("Plan review");
    expect(screen.getByText("proposed")).toBeInTheDocument();
    expect(screen.getByText("artifact")).toBeInTheDocument();
    expect(screen.getByText("release")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Apply|Approve|Deploy|Run/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/workflow.*updated/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Build stopped/)).not.toBeInTheDocument();
  });
  it("uses current build revision to cancel and hides privileged actions/global Plan reads from restricted viewers", async () => {
    vi.mocked(getBuild).mockResolvedValueOnce({
      ...build("running"),
      publication: undefined,
      image: undefined,
      imageDigest: undefined,
    });
    vi.mocked(cancelBuild).mockResolvedValue({
      ...build("cancelled"),
      publication: undefined,
      image: undefined,
      imageDigest: undefined,
    });
    render(<WorkspaceBuildDetail />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel build" })
    );
    await waitFor(() => expect(cancelBuild).toHaveBeenCalled());
    expect(vi.mocked(cancelBuild).mock.calls[0].slice(0, 4)).toEqual([
      "w",
      "a",
      "b",
      8,
    ]);
    cleanup();
    vi.clearAllMocks();
    state.context = {
      ...context("viewer"),
      workspace: {
        ...context("viewer").workspace!,
        accessScope: {
          environments: [{ environmentId: "e", namespaces: ["apps"] }],
        },
      },
    };
    vi.mocked(getBuild).mockResolvedValue(build());
    render(<WorkspaceBuildDetail />);
    await screen.findByText("Ready for Plan review");
    expect(getBuildPlan).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /Cancel|Retry handoff/ })
    ).not.toBeInTheDocument();
  });
  it("does not expose an old job when workspace changes while its request is pending", async () => {
    let finish!: (result: Build) => void;
    vi.mocked(getBuild).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const view = render(<WorkspaceBuildDetail />);
    await waitFor(() => expect(getBuild).toHaveBeenCalled());
    state.context = {
      ...context(),
      workspace: { ...context().workspace!, id: "other" },
    };
    vi.mocked(getBuild).mockRejectedValueOnce(new Error("Build not found"));
    view.rerender(<WorkspaceBuildDetail />);
    await screen.findByText("Build not found");
    await act(async () => finish(build()));
    expect(screen.queryByText("Ready for Plan review")).not.toBeInTheDocument();
  });
});
