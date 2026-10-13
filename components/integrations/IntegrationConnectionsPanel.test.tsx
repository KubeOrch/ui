import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IntegrationConnectionsPanel } from "./IntegrationConnectionsPanel";
import {
  integrationConnectionsApi,
  type IntegrationConnection,
} from "@/lib/integration-connections";
const identity = vi.hoisted(() => ({
  role: "owner",
  workspace: "w",
  user: "u" as string | null,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: identity.user,
    workspace: { id: identity.workspace, role: identity.role },
  }),
}));
vi.mock("@/lib/integration-connections", () => ({
  integrationConnectionsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    test: vi.fn(),
    remove: vi.fn(),
  },
}));
const connection: IntegrationConnection = {
  id: "cost",
  workspaceId: "w",
  provider: "opencost",
  name: "Costs",
  status: "healthy",
  transport: "direct",
  revision: 1,
  credentialConfigured: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  identity.role = "owner";
  identity.workspace = "w";
  identity.user = "u";
  vi.mocked(integrationConnectionsApi.list).mockResolvedValue([connection]);
});
afterEach(cleanup);
it.each(["viewer", "member", "operator"])(
  "shows scoped reads and denies management to %s",
  async role => {
    identity.role = role;
    render(<IntegrationConnectionsPanel />);
    await screen.findByText("Costs");
    expect(screen.getByText(/Owner or admin role/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create connection" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove Costs" })
    ).not.toBeInTheDocument();
  }
);
it("creates, manages, checks and confirms removal with real client calls and empty secret inputs", async () => {
  vi.mocked(integrationConnectionsApi.create).mockResolvedValue(connection);
  vi.mocked(integrationConnectionsApi.update).mockResolvedValue({
    ...connection,
    revision: 2,
  });
  vi.mocked(integrationConnectionsApi.test).mockResolvedValue({
    ...connection,
    status: "disconnected",
    revision: 3,
  });
  vi.mocked(integrationConnectionsApi.remove).mockResolvedValue({
    ...connection,
    revokedAt: "now",
    revision: 4,
  });
  render(<IntegrationConnectionsPanel />);
  await screen.findByText("Costs");
  fireEvent.change(screen.getByLabelText("Connection name"), {
    target: { value: "New costs" },
  });
  fireEvent.change(screen.getByLabelText("OpenCost HTTPS endpoint"), {
    target: { value: "https://approved.example" },
  });
  fireEvent.change(screen.getByLabelText("Provider bearer token (optional)"), {
    target: { value: "private-token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create connection" }));
  await waitFor(() =>
    expect(integrationConnectionsApi.create).toHaveBeenCalled()
  );
  expect(
    vi.mocked(integrationConnectionsApi.create).mock.calls[0].slice(0, 2)
  ).toEqual([
    "w",
    {
      name: "New costs",
      provider: "opencost",
      transport: "direct",
      credentials: {
        baseUrl: "https://approved.example",
        token: "private-token",
        currency: "USD",
      },
    },
  ]);
  await waitFor(() =>
    expect(
      screen.getByLabelText("Provider bearer token (optional)")
    ).toHaveValue("")
  );
  await screen.findByRole("button", { name: "Manage Costs" });
  fireEvent.click(screen.getByRole("button", { name: "Manage Costs" }));
  expect(
    screen.queryByLabelText("Provider bearer token (optional)")
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Connection name"), {
    target: { value: "Renamed" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save connection" }));
  await waitFor(() =>
    expect(integrationConnectionsApi.update).toHaveBeenCalledWith(
      "w",
      connection,
      { name: "Renamed" },
      expect.any(String)
    )
  );
  await screen.findByRole("button", { name: "Test Costs" });
  fireEvent.click(screen.getByRole("button", { name: "Test Costs" }));
  await waitFor(() =>
    expect(integrationConnectionsApi.test).toHaveBeenCalledWith(
      "w",
      connection,
      expect.any(String)
    )
  );
  await screen.findByRole("button", { name: "Remove Costs" });
  fireEvent.click(screen.getByRole("button", { name: "Remove Costs" }));
  expect(integrationConnectionsApi.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
  await waitFor(() =>
    expect(integrationConnectionsApi.remove).toHaveBeenCalledWith(
      "w",
      connection,
      expect.any(String)
    )
  );
});
it("supports private creation without provider URL/token and retains identical retry key", async () => {
  vi.mocked(integrationConnectionsApi.create)
    .mockRejectedValueOnce(new Error("private-provider-password"))
    .mockResolvedValue(connection);
  render(<IntegrationConnectionsPanel />);
  await screen.findByText("Costs");
  fireEvent.change(screen.getByLabelText("Transport"), {
    target: { value: "agent" },
  });
  fireEvent.change(screen.getByLabelText("Connection name"), {
    target: { value: "Private" },
  });
  fireEvent.change(screen.getByLabelText("Environment ID"), {
    target: { value: "environment" },
  });
  fireEvent.change(screen.getByLabelText("Agent registration ID"), {
    target: { value: "registration" },
  });
  expect(
    screen.queryByLabelText("OpenCost HTTPS endpoint")
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create connection" }));
  await screen.findByRole("alert");
  expect(
    screen.queryByText(/private-provider-password/)
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create connection" }));
  await waitFor(() =>
    expect(integrationConnectionsApi.create).toHaveBeenCalledTimes(2)
  );
  const calls = vi.mocked(integrationConnectionsApi.create).mock.calls;
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[0][1]).toEqual({
    provider: "opencost",
    name: "Private",
    transport: "agent",
    environmentId: "environment",
    agentRegistrationId: "registration",
    credentials: { currency: "USD" },
  });
});
it("clears inputs immediately on workspace/user switches and ignores delayed tenant reads", async () => {
  let resolveOld!: (items: IntegrationConnection[]) => void;
  vi.mocked(integrationConnectionsApi.list)
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveOld = resolve;
        })
    )
    .mockResolvedValue([]);
  const view = render(<IntegrationConnectionsPanel />);
  fireEvent.change(screen.getByLabelText("Provider bearer token (optional)"), {
    target: { value: "pending-private-token" },
  });
  identity.workspace = "other";
  view.rerender(<IntegrationConnectionsPanel />);
  expect(
    screen.queryByDisplayValue("pending-private-token")
  ).not.toBeInTheDocument();
  resolveOld([connection]);
  await screen.findByText("No OpenCost connections yet.");
  expect(screen.queryByText("Costs")).not.toBeInTheDocument();
  identity.user = null;
  view.rerender(<IntegrationConnectionsPanel />);
  expect(
    screen.queryByLabelText("Provider bearer token (optional)")
  ).not.toBeInTheDocument();
});
it("rejects a foreign connection response", async () => {
  vi.mocked(integrationConnectionsApi.list).mockResolvedValue([
    { ...connection, workspaceId: "foreign" },
  ]);
  render(<IntegrationConnectionsPanel />);
  await screen.findByText(/Unable to load connections/);
  expect(screen.queryByText("Costs")).not.toBeInTheDocument();
});
