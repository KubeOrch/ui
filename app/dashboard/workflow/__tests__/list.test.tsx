import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import WorkflowPage from "../page";
import { cloneWorkflow, listWorkflows } from "@/lib/services/workflow";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
const state = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => state }));
vi.mock("@/components/workflow/WorkflowScopeBoundary", () => ({
  WorkflowScopeBoundary: ({ page: Page }: any) => <Page />,
}));
vi.mock("@/components/workflow/WorkflowContextControls", () => ({
  WorkflowContextControls: () => <p>Explicit workspace controls</p>,
}));
vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children, actions }: any) => (
    <div>
      {actions}
      {children}
    </div>
  ),
}));
vi.mock("@/lib/services/workflow", () => ({
  listWorkflows: vi.fn(),
  cloneWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
const metadata = {
  id: "w1",
  workspace_id: "a",
  environmentId: "env",
  namespace: "allowed",
  revision: 4,
  name: "Test workflow",
  status: "draft",
  can_edit: false,
  current_version: 2,
};
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
  useWorkflowAuthority.setState({
    workspace: { id: "a", role: "viewer", name: "A" } as any,
  });
  vi.mocked(listWorkflows).mockResolvedValue({
    workflows: [metadata],
    pageInfo: { nextCursor: null, hasMore: false },
  } as any);
});
it("renders permitted metadata without execution, runtime statistics or viewer mutation controls", async () => {
  render(<WorkflowPage />);
  await screen.findByText("Test workflow");
  expect(screen.queryByRole("button", { name: "New Workflow" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Run/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Clone definition" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Archive definition" })
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open definition" }));
  expect(state.push).toHaveBeenCalledWith(
    "/dashboard/workflow/w1?workspaceId=a"
  );
});
it("does not read a personal collection without explicit workspace navigation", async () => {
  window.history.replaceState({}, "", "/dashboard/workflow");
  render(<WorkflowPage />);
  expect(listWorkflows).not.toHaveBeenCalled();
});
it("keeps one finite retryable error instead of presenting an empty result", async () => {
  vi.mocked(listWorkflows).mockRejectedValueOnce(new Error("offline"));
  render(<WorkflowPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "current workflow metadata"
  );
  expect(
    screen.queryByText("No workflow definitions in the permitted scope.")
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry workflows" }));
  await screen.findByText("Test workflow");
});

it("navigates to a cloned definition without launching a competing list refresh", async () => {
  useWorkflowAuthority.setState({
    workspace: { id: "a", role: "owner", name: "A" } as any,
  });
  const source = { ...metadata, can_edit: true };
  vi.mocked(listWorkflows).mockResolvedValue({
    workflows: [source],
    pageInfo: { nextCursor: null, hasMore: false },
  } as any);
  vi.mocked(cloneWorkflow).mockResolvedValue({
    workflow: { ...source, id: "cloned", revision: 1 },
  } as any);
  render(<WorkflowPage />);
  await screen.findByText("Test workflow");
  fireEvent.click(screen.getByRole("button", { name: "Clone definition" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm clone" }));
  await waitFor(() =>
    expect(state.push).toHaveBeenCalledWith(
      "/dashboard/workflow/cloned?workspaceId=a"
    )
  );
  expect(listWorkflows).toHaveBeenCalledTimes(1);
  expect(cloneWorkflow).toHaveBeenCalledWith(
    source,
    "Test workflow (Copy)",
    expect.objectContaining({ revision: 4, key: expect.any(String) })
  );
});
