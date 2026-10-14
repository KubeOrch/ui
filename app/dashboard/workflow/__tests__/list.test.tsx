import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkflowPage from "../page";
import { listWorkflows } from "@/lib/services/workflow";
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
  DropdownMenuItem: ({ children, onClick, disabled }: any) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/lib/services/workflow", () => ({
  listWorkflows: vi.fn(),
  cloneWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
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
  it("keeps workspace workflow definitions from implicitly running through a direct connection", async () => {
    window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
    render(<WorkflowPage />);
    const run = await screen.findByText("Run");
    expect(run).toBeDisabled();
    fireEvent.click(run);
    expect(state.push).not.toHaveBeenCalledWith(
      expect.stringContaining("run=open")
    );
    expect(toast.info).not.toHaveBeenCalled();
  });
  it("shows one retryable workspace workflow error instead of an empty state", async () => {
    window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
    vi.mocked(listWorkflows).mockRejectedValueOnce(new Error("offline"));
    render(<WorkflowPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("retry");
    expect(screen.queryByText("No clusters configured")).toBeNull();
    expect(screen.queryByText("No workflows yet")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("Test workflow");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("does not load personal workflows through a retired direct-cluster join", async () => {
    render(<WorkflowPage />);
    await screen.findByText(/Personal cluster workflows have been retired/);
    expect(listWorkflows).not.toHaveBeenCalled();
  });
});

it("shows workspace definitions without a legacy cluster query and disables viewer creation", async () => {
  window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
  vi.mocked(listWorkflows).mockResolvedValue([]);
  render(<WorkflowPage />);
  expect(
    await screen.findByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
  await screen.findByText(/Workspace A \(viewer\)/);
  expect(
    screen.getByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
});
