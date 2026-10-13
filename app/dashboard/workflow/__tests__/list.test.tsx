import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkflowPage from "../page";
import { listWorkflows } from "@/lib/services/workflow";
import { clusterService } from "@/lib/services/cluster";
import { toast } from "sonner";
import { getWorkspace } from "@/lib/services/platform";
const state = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: state.push }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => (
    <button onClick={onClick}>{children}</button>
  ),
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/lib/services/workflow", () => ({
  listWorkflows: vi.fn(),
  cloneWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
vi.mock("@/lib/services/cluster", () => ({
  clusterService: { listClusters: vi.fn() },
}));
vi.mock("@/lib/services/platform", () => ({
  getWorkspace: vi.fn(),
  listWorkspaces: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow");
  vi.mocked(getWorkspace).mockResolvedValue({
    id: "a",
    name: "Workspace A",
    role: "viewer",
  } as any);
  vi.mocked(clusterService.listClusters).mockResolvedValue({
    clusters: [{ id: "c1" }],
  } as any);
  vi.mocked(listWorkflows).mockResolvedValue([
    {
      id: "w1",
      name: "Test workflow",
      status: "published",
      updated_at: "2026-01-01",
      run_count: 0,
    },
  ]);
});
describe("workflow list", () => {
  it("navigates Run to the real execution page without the stub toast or card click", async () => {
    render(<WorkflowPage />);
    fireEvent.click(await screen.findByText("Run"));
    expect(state.push).toHaveBeenCalledExactlyOnceWith(
      "/dashboard/workflow/w1?run=open"
    );
    expect(toast.info).not.toHaveBeenCalled();
  });
  it.each(["clusters", "workflows"])(
    "shows one retryable %s error instead of an empty state",
    async source => {
      if (source === "clusters")
        vi.mocked(clusterService.listClusters).mockRejectedValueOnce(
          new Error("offline")
        );
      else vi.mocked(listWorkflows).mockRejectedValueOnce(new Error("offline"));
      render(<WorkflowPage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("retry");
      expect(screen.queryByText("No clusters configured")).toBeNull();
      expect(screen.queryByText("No workflows yet")).toBeNull();
      expect(toast.error).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText("Retry"));
      await screen.findByText("Test workflow");
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );
});

it("shows workspace definitions without a legacy cluster query and disables viewer creation", async () => {
  window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
  vi.mocked(listWorkflows).mockResolvedValue([]);
  render(<WorkflowPage />);
  expect(
    await screen.findByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
  expect(clusterService.listClusters).not.toHaveBeenCalled();
  await screen.findByText(/Workspace A \(viewer\)/);
  expect(
    screen.getByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
});
