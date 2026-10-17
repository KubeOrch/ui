import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WorkspaceUsagePanel } from "./WorkspaceUsagePanel";
import {
  getWorkspaceUsage,
  type WorkspaceUsage,
} from "@/lib/services/workspace-usage";
const fixture = vi.hoisted(() => ({
  role: "owner",
  scope: null as null | { environments: unknown[] },
  workspace: "1".repeat(24),
  epoch: 0,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(`workspaceId=${fixture.workspace}`),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: "account",
    workspace: {
      id: fixture.workspace,
      role: fixture.role,
      accessScope: fixture.scope,
    },
    loading: false,
    error: undefined,
    retry: vi.fn(),
  }),
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (select: (s: unknown) => unknown) =>
    select({
      isAuthenticated: true,
      token: "private",
      user: { id: "account" },
    }),
}));
vi.mock("@/lib/workflow-identity", () => ({
  useWorkflowIdentityStore: (select: (s: unknown) => unknown) =>
    select({ revision: fixture.epoch }),
}));
vi.mock("@/lib/services/workspace-usage", () => ({
  getWorkspaceUsage: vi.fn(),
  USAGE_LABELS: { applications: "Applications" },
}));
const usage = {
  capturedAt: new Date().toISOString(),
  families: [
    {
      family: "applications",
      limit: 3,
      committed: 2,
      pending: 1,
      remaining: 0,
      overLimit: false,
    },
  ],
} as WorkspaceUsage;
beforeEach(() => {
  vi.clearAllMocks();
  fixture.role = "owner";
  fixture.scope = null;
  fixture.workspace = "1".repeat(24);
  fixture.epoch = 0;
});
it("keeps viewer and restricted aggregates quiet without any request", () => {
  fixture.role = "viewer";
  const view = render(<WorkspaceUsagePanel />);
  expect(
    screen.queryByRole("button", { name: "Show workspace usage" })
  ).not.toBeInTheDocument();
  fixture.role = "admin";
  fixture.scope = { environments: [] };
  view.rerender(<WorkspaceUsagePanel />);
  expect(getWorkspaceUsage).not.toHaveBeenCalled();
});
it("requires a manual read, aborts close and ignores a delayed result", async () => {
  let finish!: (value: WorkspaceUsage) => void;
  vi.mocked(getWorkspaceUsage).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  render(<WorkspaceUsagePanel />);
  expect(getWorkspaceUsage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Show workspace usage" }));
  await waitFor(() => expect(getWorkspaceUsage).toHaveBeenCalledOnce());
  const signal = vi.mocked(getWorkspaceUsage).mock.calls[0][1];
  fireEvent.click(screen.getByRole("button", { name: "Close usage" }));
  expect(signal.aborted).toBe(true);
  finish(usage);
  expect(screen.queryByText(/Snapshot captured/)).not.toBeInTheDocument();
});
it("clears counts after current access rejection and workspace or epoch change", async () => {
  vi.mocked(getWorkspaceUsage)
    .mockResolvedValueOnce(usage)
    .mockRejectedValueOnce({ response: { status: 404 } });
  const view = render(<WorkspaceUsagePanel />);
  fireEvent.click(screen.getByRole("button", { name: "Show workspace usage" }));
  await screen.findByText(/Snapshot captured/);
  fireEvent.click(screen.getByRole("button", { name: "Refresh usage" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("Applications")).not.toBeInTheDocument();
  fixture.epoch++;
  view.rerender(<WorkspaceUsagePanel />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(getWorkspaceUsage).toHaveBeenCalledTimes(2);
});
