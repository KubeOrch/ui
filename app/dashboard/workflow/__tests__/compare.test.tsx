import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ComparePage from "../[id]/compare/page";
import { getWorkflow, getWorkflowVersion } from "@/lib/services/workflow";
const route = vi.hoisted(() => ({
  query: "workspaceId=a&v1=1&v2=2",
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "w" }),
  useRouter: () => route,
  useSearchParams: () => new URLSearchParams(route.query),
}));
vi.mock("@/components/workflow/WorkflowScopeBoundary", () => ({
  WorkflowScopeBoundary: ({ page: Page }: any) => <Page />,
}));
vi.mock("@/components/workflow/CompareCanvas", () => ({
  default: ({ nodes }: any) => (
    <div data-testid="compared-graph">{JSON.stringify(nodes)}</div>
  ),
}));
vi.mock("@/components/workflow/NodeSettingsPanel", () => ({
  default: () => null,
}));
vi.mock("@/lib/services/workflow", () => ({
  getWorkflow: vi.fn(),
  getWorkflowVersion: vi.fn(),
}));
const workflow = {
  id: "w",
  workspace_id: "a",
  environmentId: "env",
  namespace: "allowed",
  name: "Definition",
  current_version: 2,
};
beforeEach(() => {
  vi.clearAllMocks();
  route.query = "workspaceId=a&v1=1&v2=2";
  window.history.replaceState(
    {},
    "",
    `/dashboard/workflow/w/compare?${route.query}`
  );
  vi.mocked(getWorkflow).mockResolvedValue(workflow as any);
});
it("serializes parent and historical reads so the view does not contend with its own policy fence", async () => {
  let busy = false;
  vi.mocked(getWorkflowVersion).mockImplementation(async (parent, version) => {
    if (busy)
      throw {
        response: { status: 409, data: { code: "workflow_policy_busy" } },
      };
    busy = true;
    await Promise.resolve();
    busy = false;
    return {
      ...parent,
      id: `v${version}`,
      workflow_id: parent.id,
      version,
      nodes: [],
      edges: [],
      created_at: "2026-10-15T00:00:00Z",
    } as any;
  });
  render(<ComparePage />);
  await waitFor(() =>
    expect(screen.getAllByTestId("compared-graph")).toHaveLength(2)
  );
  expect(getWorkflowVersion).toHaveBeenNthCalledWith(
    1,
    workflow,
    1,
    expect.any(AbortSignal)
  );
  expect(getWorkflowVersion).toHaveBeenNthCalledWith(
    2,
    workflow,
    2,
    expect.any(AbortSignal)
  );
});
it("shows a finite unavailable state when one historical authority cannot be read", async () => {
  vi.mocked(getWorkflowVersion).mockRejectedValueOnce(
    new Error("history unavailable")
  );
  render(<ComparePage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Previous comparison data has been cleared"
  );
  expect(screen.queryByTestId("compared-graph")).toBeNull();
  expect(getWorkflowVersion).toHaveBeenCalledTimes(1);
});
