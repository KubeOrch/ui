import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import WorkflowPage from "../page";
import {
  listWorkflows,
  listLegacyWorkflows,
  archiveLegacyWorkflow,
} from "@/lib/services/workflow";
import { useWorkflowAuthority } from "@/lib/workflow-authority";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/workflow/WorkflowScopeBoundary", () => ({
  WorkflowScopeBoundary: ({ page: Page }: { page: React.ComponentType }) => (
    <Page />
  ),
}));
vi.mock("@/components/workflow/WorkspaceNewWorkflow", () => ({
  WorkflowDefinitionForm: () => null,
}));
vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("@/lib/services/workflow", () => ({
  listWorkflows: vi.fn(),
  listLegacyWorkflows: vi.fn(),
  archiveLegacyWorkflow: vi.fn(),
  cloneWorkflow: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
const legacy = {
  id: "original-owner-record",
  created_at: "2026-10-15T00:00:00Z",
  updated_at: "2026-10-16T00:00:00Z",
  revision: 0,
  status: "unassigned" as const,
};
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard/workflow?workspaceId=a");
  useWorkflowAuthority.setState({
    workspace: { id: "a", role: "owner", name: "A", accessScope: null } as any,
  });
  vi.mocked(listWorkflows).mockResolvedValue({
    workflows: [],
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(listLegacyWorkflows).mockResolvedValue({
    workflows: [legacy],
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(archiveLegacyWorkflow).mockResolvedValue({
    workflow: { ...legacy, revision: 1, status: "archived" },
  });
});

it("refreshes only the changed legacy metadata after archive without a competing canonical read", async () => {
  render(<WorkflowPage />);
  await screen.findByText("No workflow definitions in the permitted scope.");
  fireEvent.click(screen.getByText("Original-owner legacy records"));
  await screen.findByText(legacy.id);
  expect(listWorkflows).toHaveBeenCalledTimes(1);
  expect(listLegacyWorkflows).toHaveBeenCalledTimes(1);
  vi.mocked(listLegacyWorkflows).mockResolvedValue({
    workflows: [{ ...legacy, revision: 1, status: "archived" }],
    pageInfo: { nextCursor: null, hasMore: false },
  });
  fireEvent.click(screen.getByText("Archive legacy record"));
  fireEvent.click(screen.getByText("Confirm legacy archive"));
  await waitFor(() => expect(listLegacyWorkflows).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/archived; revision 1/)).toBeInTheDocument();
  expect(listWorkflows).toHaveBeenCalledTimes(1);
  expect(archiveLegacyWorkflow).toHaveBeenCalledWith(
    legacy.id,
    expect.objectContaining({ revision: 0, key: expect.any(String) })
  );
});
