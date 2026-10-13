import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationChannelsPanel } from "@/components/notification/NotificationChannelsPanel";
import {
  notificationService,
  type NotificationChannel,
} from "@/lib/services/notifications";

const identity = vi.hoisted(() => ({
  role: "owner",
  workspace: "w",
  user: "u" as string | null,
  legacyAvailable: false,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: identity.user,
    workspace: { id: identity.workspace, role: identity.role },
  }),
}));
vi.mock("@/lib/runtime-capabilities", () => ({
  useLegacySurfaceAvailability: () => ({ available: identity.legacyAvailable }),
}));
vi.mock("@/lib/services/notifications", () => ({
  notificationService: {
    listChannels: vi.fn(),
    legacyChannels: vi.fn(),
    createChannel: vi.fn(),
    updateChannel: vi.fn(),
    deleteChannel: vi.fn(),
    testChannel: vi.fn(),
    migrateChannel: vi.fn(),
  },
}));
const channel: NotificationChannel = {
  id: "channel",
  workspaceId: "w",
  userId: "u",
  name: "Workspace alerts",
  type: "webhook",
  enabled: true,
  revision: 7,
  credentialsConfigured: true,
  requiresCredentialReplacement: false,
  createdAt: "now",
  updatedAt: "now",
};
beforeEach(() => {
  vi.clearAllMocks();
  identity.role = "owner";
  identity.workspace = "w";
  identity.user = "u";
  identity.legacyAvailable = false;
  vi.mocked(notificationService.listChannels).mockResolvedValue([channel]);
  vi.mocked(notificationService.legacyChannels).mockResolvedValue([]);
});
afterEach(cleanup);

it.each(["viewer", "member", "operator"])(
  "does not fetch channel metadata for %s",
  role => {
    identity.role = role;
    render(<NotificationChannelsPanel />);
    expect(
      screen.getByText(/Workspace owner or admin role/)
    ).toBeInTheDocument();
    expect(notificationService.listChannels).not.toHaveBeenCalled();
  }
);
it("keeps saved configuration out of the edit form and omits it on metadata changes", async () => {
  vi.mocked(notificationService.listChannels).mockResolvedValue([
    {
      ...channel,
      config: {
        url: "https://secret-url",
        headers: { Authorization: "private-secret" },
      },
    } as NotificationChannel,
  ]);
  render(<NotificationChannelsPanel />);
  await screen.findByText("Workspace alerts");
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Manage Workspace alerts" })
  );
  await user.click(screen.getByRole("menuitem", { name: "Edit" }));
  expect(screen.queryByLabelText("Webhook URL")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain("private-secret");
  expect(document.body.innerHTML).not.toContain("secret-url");
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Renamed" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(notificationService.updateChannel).toHaveBeenCalledWith(
      "channel",
      { name: "Renamed", type: "webhook", enabled: true },
      7,
      "w"
    )
  );
});
it("requires complete explicit replacement and clears secrets when replacement is canceled", async () => {
  render(<NotificationChannelsPanel />);
  await screen.findByText("Workspace alerts");
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Manage Workspace alerts" })
  );
  await user.click(screen.getByRole("menuitem", { name: "Edit" }));
  fireEvent.click(screen.getByLabelText("Replace credentials"));
  expect(screen.getByLabelText("Webhook URL")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Webhook URL"), {
    target: { value: "https://approved.example/private" },
  });
  fireEvent.click(screen.getByLabelText("Replace credentials"));
  fireEvent.click(screen.getByLabelText("Replace credentials"));
  expect(screen.getByLabelText("Webhook URL")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Webhook URL"), {
    target: { value: "https://approved.example/replacement" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(notificationService.updateChannel).toHaveBeenCalledWith(
      "channel",
      {
        name: channel.name,
        type: "webhook",
        enabled: true,
        config: { url: "https://approved.example/replacement" },
      },
      7,
      "w"
    )
  );
});
it("refreshes consumed revisions after failed tests without retrying delivery", async () => {
  vi.mocked(notificationService.testChannel).mockRejectedValue(
    new Error("provider failure")
  );
  render(<NotificationChannelsPanel />);
  await screen.findByText("Workspace alerts");
  fireEvent.click(screen.getByRole("button", { name: "Test" }));
  await waitFor(() =>
    expect(notificationService.listChannels).toHaveBeenCalledTimes(2)
  );
  expect(notificationService.testChannel).toHaveBeenCalledTimes(1);
  expect(notificationService.testChannel).toHaveBeenCalledWith(
    "channel",
    7,
    "w"
  );
});
it("closes conflicting edits and reopens with the refreshed revision", async () => {
  vi.mocked(notificationService.listChannels)
    .mockResolvedValueOnce([channel])
    .mockResolvedValue([{ ...channel, revision: 8 }]);
  vi.mocked(notificationService.updateChannel)
    .mockRejectedValueOnce({ response: { status: 409 } })
    .mockResolvedValueOnce({ ...channel, revision: 9 });
  render(<NotificationChannelsPanel />);
  await screen.findByText("Workspace alerts");
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Manage Workspace alerts" })
  );
  await user.click(screen.getByRole("menuitem", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  );
  await screen.findByText("Credentials encrypted; revision 8");
  await user.click(
    screen.getByRole("button", { name: "Manage Workspace alerts" })
  );
  await user.click(screen.getByRole("menuitem", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(notificationService.updateChannel).toHaveBeenLastCalledWith(
      "channel",
      { name: channel.name, type: "webhook", enabled: true },
      8,
      "w"
    )
  );
});
it("migrates only the original-owner source with replacement credentials and starts disabled", async () => {
  vi.mocked(notificationService.legacyChannels).mockResolvedValue([
    {
      ...channel,
      id: "legacy",
      workspaceId: undefined,
      name: "Old alerts",
      requiresCredentialReplacement: true,
      revision: 0,
    },
  ]);
  render(<NotificationChannelsPanel />);
  await screen.findByText("Old alerts");
  fireEvent.click(screen.getByRole("button", { name: "Migrate Old alerts" }));
  expect(screen.getByLabelText("Enabled")).not.toBeChecked();
  fireEvent.change(screen.getByLabelText("Webhook URL"), {
    target: { value: "https://approved.example/new" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(notificationService.migrateChannel).toHaveBeenCalledWith(
      "w",
      expect.objectContaining({ id: "legacy", revision: 0 }),
      {
        name: "Old alerts",
        type: "webhook",
        enabled: false,
        config: { url: "https://approved.example/new" },
      }
    )
  );
});
it("discards an old workspace response and closes forms on workspace change", async () => {
  let resolve!: (value: NotificationChannel[]) => void;
  vi.mocked(notificationService.listChannels)
    .mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        })
    )
    .mockResolvedValueOnce([
      { ...channel, id: "other", workspaceId: "other", name: "Other alerts" },
    ]);
  const view = render(<NotificationChannelsPanel />);
  identity.workspace = "other";
  view.rerender(<NotificationChannelsPanel />);
  await screen.findByText("Other alerts");
  resolve([channel]);
  await waitFor(() =>
    expect(screen.queryByText("Workspace alerts")).not.toBeInTheDocument()
  );
  expect(notificationService.listChannels).toHaveBeenCalledWith("other");
});
it("offers personal Community management only when runtime capabilities permit it", async () => {
  identity.legacyAvailable = true;
  render(<NotificationChannelsPanel />);
  await screen.findByText("Workspace alerts");
  fireEvent.click(
    screen.getByRole("button", { name: "Manage personal Community channels" })
  );
  await waitFor(() =>
    expect(notificationService.listChannels).toHaveBeenCalledWith(undefined)
  );
});
