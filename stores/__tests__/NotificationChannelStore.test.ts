import { describe, it, expect, beforeEach, vi } from "vitest";
import { useNotificationChannelStore } from "../NotificationChannelStore";
import { notificationService } from "@/lib/services/notifications";
import { toast } from "sonner";
import type { NotificationChannel } from "@/lib/services/notifications";

vi.mock("@/lib/services/notifications", () => ({
  notificationService: {
    listChannels: vi.fn(),
    createChannel: vi.fn(),
    updateChannel: vi.fn(),
    deleteChannel: vi.fn(),
    testChannel: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockedService = vi.mocked(notificationService);

function channel(
  overrides: Partial<NotificationChannel> = {}
): NotificationChannel {
  return {
    id: "ch-1",
    userId: "user-1",
    name: "Ops",
    type: "slack",
    config: {},
    configuredSecrets: ["webhook_url"],
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("NotificationChannelStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationChannelStore.setState({
      channels: [],
      isLoading: false,
      error: null,
    });
  });

  it("stores the fetched channels", async () => {
    mockedService.listChannels.mockResolvedValue([channel()]);

    await useNotificationChannelStore.getState().fetchChannels();

    expect(useNotificationChannelStore.getState().channels).toHaveLength(1);
    expect(useNotificationChannelStore.getState().error).toBeNull();
  });

  it("records an error when the fetch fails", async () => {
    mockedService.listChannels.mockRejectedValue(new Error("network"));

    await useNotificationChannelStore.getState().fetchChannels();

    expect(useNotificationChannelStore.getState().error).toBe(
      "Failed to fetch channels"
    );
    expect(useNotificationChannelStore.getState().isLoading).toBe(false);
  });

  it("replaces the channel with the response on update", async () => {
    useNotificationChannelStore.setState({ channels: [channel()] });
    mockedService.updateChannel.mockResolvedValue(
      channel({ name: "Renamed", configuredSecrets: [] })
    );

    await useNotificationChannelStore
      .getState()
      .updateChannel("ch-1", { name: "Renamed" });

    const [updated] = useNotificationChannelStore.getState().channels;
    expect(updated.name).toBe("Renamed");
    expect(updated.configuredSecrets).toEqual([]);
    expect(toast.success).toHaveBeenCalledWith("Channel updated");
  });

  it("does not report success when the update fails", async () => {
    useNotificationChannelStore.setState({ channels: [channel()] });
    mockedService.updateChannel.mockRejectedValue(new Error("boom"));

    await expect(
      useNotificationChannelStore
        .getState()
        .updateChannel("ch-1", { secrets: { webhook_url: "rotated" } })
    ).rejects.toThrow("boom");

    expect(toast.success).not.toHaveBeenCalled();
    expect(useNotificationChannelStore.getState().channels[0].name).toBe("Ops");
  });

  it("prepends a created channel", async () => {
    useNotificationChannelStore.setState({ channels: [channel()] });
    mockedService.createChannel.mockResolvedValue(
      channel({ id: "ch-2", name: "New" })
    );

    await useNotificationChannelStore.getState().createChannel({
      name: "New",
      type: "slack",
      config: {},
      secrets: { webhook_url: "https://hooks.slack.com/new" },
    });

    expect(
      useNotificationChannelStore.getState().channels.map(c => c.id)
    ).toEqual(["ch-2", "ch-1"]);
  });

  it("removes a deleted channel", async () => {
    useNotificationChannelStore.setState({ channels: [channel()] });
    mockedService.deleteChannel.mockResolvedValue(undefined);

    await useNotificationChannelStore.getState().deleteChannel("ch-1");

    expect(useNotificationChannelStore.getState().channels).toEqual([]);
  });
});
