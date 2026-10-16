import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { WorkflowDefinitionForm } from "../WorkspaceNewWorkflow";
import { useWorkflowAuthority } from "@/lib/workflow-authority";
import { createWorkflow, migrateWorkflow } from "@/lib/services/workflow";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/services/workflow", () => ({
  createWorkflow: vi.fn(),
  migrateWorkflow: vi.fn(),
}));
vi.mock("../WorkflowAuthorityFields", () => ({
  WorkflowAuthorityFields: ({
    environmentId,
    namespace,
    onChange,
    disabled,
  }: any) => (
    <>
      <label>
        Environment
        <input
          aria-label="Environment"
          disabled={disabled}
          value={environmentId}
          onChange={event => onChange(event.target.value, namespace)}
        />
      </label>
      <label>
        Namespace
        <input
          aria-label="Namespace"
          disabled={disabled}
          value={namespace}
          onChange={event => onChange(environmentId, event.target.value)}
        />
      </label>
    </>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  useWorkflowAuthority.setState({
    workspace: {
      id: "a",
      name: "A",
      role: "operator",
      accessScope: {
        environments: [{ environmentId: "env", namespaces: ["allowed"] }],
      },
    } as any,
  });
  vi.mocked(createWorkflow).mockResolvedValue({
    workflow: { id: "new" },
  } as any);
  vi.mocked(migrateWorkflow).mockResolvedValue({
    workflow: { id: "old" },
  } as any);
});
function fill() {
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Definition" },
  });
  fireEvent.change(screen.getByLabelText("Environment"), {
    target: { value: "env" },
  });
  fireEvent.change(screen.getByLabelText("Namespace"), {
    target: { value: "allowed" },
  });
}
it("requires explicit environment and namespace and sends a create revision of zero", async () => {
  render(<WorkflowDefinitionForm />);
  expect(
    screen.getByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "Create Workflow" }));
  await waitFor(() =>
    expect(createWorkflow).toHaveBeenCalledWith(
      {
        name: "Definition",
        description: "",
        environmentId: "env",
        namespace: "allowed",
      },
      expect.objectContaining({
        revision: 0,
        key: expect.any(String),
        signal: expect.any(AbortSignal),
      })
    )
  );
});
it("supports the existing member authoring role and blocks viewer creation", () => {
  useWorkflowAuthority.setState({
    workspace: { id: "a", name: "A", role: "member", accessScope: null } as any,
  });
  const view = render(<WorkflowDefinitionForm />);
  fill();
  expect(screen.getByRole("button", { name: "Create Workflow" })).toBeEnabled();
  useWorkflowAuthority.setState({
    workspace: { id: "a", name: "A", role: "viewer", accessScope: null } as any,
  });
  view.rerender(<WorkflowDefinitionForm />);
  expect(
    screen.getByRole("button", { name: "Create Workflow" })
  ).toBeDisabled();
});
it("fresh replacement sends only explicitly authored binding and empty graph without copying old data", async () => {
  useWorkflowAuthority.setState({
    workspace: { id: "a", name: "A", role: "owner", accessScope: null } as any,
  });
  render(
    <WorkflowDefinitionForm
      legacy={{
        id: "old",
        revision: 0,
        status: "unassigned",
        created_at: "",
        updated_at: "",
      }}
    />
  );
  fill();
  fireEvent.click(
    screen.getByRole("button", { name: "Replace with fresh definition" })
  );
  await waitFor(() =>
    expect(migrateWorkflow).toHaveBeenCalledWith(
      {
        workflow_id: "old",
        name: "Definition",
        description: "",
        environmentId: "env",
        namespace: "allowed",
        nodes: [],
        edges: [],
      },
      expect.objectContaining({ revision: 0 })
    )
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "Old versions and runtime history stay unavailable and are not copied"
  );
});
