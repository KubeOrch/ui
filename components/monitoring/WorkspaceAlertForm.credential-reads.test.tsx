import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AlertDefinitionForm } from "./WorkspaceAlertForm";
import {
  listAlertEnvironments,
  listAlertSources,
  listAlertChannels,
} from "@/lib/services/workspace-alerts";
vi.mock("@/lib/services/workspace-alerts", () => ({
  listAlertEnvironments: vi.fn(),
  listAlertSources: vi.fn(),
  listAlertChannels: vi.fn(),
  createAlertRule: vi.fn(),
  updateAlertRule: vi.fn(),
  migrateAlertRule: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);
it("serializes current environment, source and credential reads instead of competing for workspace policy", async () => {
  let environments!: (value: unknown) => void;
  let sources!: (value: unknown) => void;
  let channels!: (value: unknown) => void;
  vi.mocked(listAlertEnvironments).mockImplementation(
    () =>
      new Promise(resolve => {
        environments = resolve;
      }) as never
  );
  vi.mocked(listAlertSources).mockImplementation(
    () =>
      new Promise(resolve => {
        sources = resolve;
      }) as never
  );
  vi.mocked(listAlertChannels).mockImplementation(
    () =>
      new Promise(resolve => {
        channels = resolve;
      }) as never
  );
  render(
    <AlertDefinitionForm
      workspace="workspace"
      environment="environment"
      namespace="apps"
      onSaved={vi.fn()}
      onClose={vi.fn()}
      onDenied={vi.fn()}
    />
  );
  expect(listAlertEnvironments).toHaveBeenCalledTimes(1);
  expect(listAlertSources).not.toHaveBeenCalled();
  expect(listAlertChannels).not.toHaveBeenCalled();
  await act(async () =>
    environments({
      items: [{ id: "environment", workspaceId: "workspace", name: "Staging" }],
      pageInfo: { hasMore: false, nextCursor: null },
    })
  );
  await waitFor(() => expect(listAlertSources).toHaveBeenCalledTimes(1));
  expect(listAlertChannels).not.toHaveBeenCalled();
  await act(async () =>
    sources({
      items: [
        {
          id: "source",
          workspaceId: "workspace",
          environmentId: "environment",
          namespace: "apps",
          name: "Observe",
          status: "active",
          transport: "agent",
        },
      ],
      pageInfo: { hasMore: false, nextCursor: null },
    })
  );
  await waitFor(() => expect(listAlertChannels).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Environment")).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Save alert rule" })
  ).toBeDisabled();
  await act(async () => channels([]));
  expect(screen.getByLabelText("Environment")).not.toBeDisabled();
  expect(listAlertEnvironments).toHaveBeenCalledTimes(1);
  expect(listAlertSources).toHaveBeenCalledTimes(1);
  expect(listAlertChannels).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Unable to verify/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Rule name"), {
    target: { value: "Failed pods" },
  });
  fireEvent.change(screen.getByLabelText("Observe source"), {
    target: { value: "source" },
  });
  expect(
    screen.getByRole("button", { name: "Save alert rule" })
  ).not.toBeDisabled();
});
