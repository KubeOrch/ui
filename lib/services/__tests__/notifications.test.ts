import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  notificationService,
  redactChannel,
  type NotificationChannel,
} from "../notifications";
import api from "@/lib/api";

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

const mockedApi = vi.mocked(api);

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

describe("redactChannel", () => {
  it("drops secret keys a server may still echo back", () => {
    const result = redactChannel(
      channel({
        config: { webhook_url: "https://hooks.slack.com/secret" },
      })
    );

    expect(result.config.webhook_url).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("keeps non-secret metadata", () => {
    const result = redactChannel(
      channel({ type: "telegram", config: { chat_id: "-100" } })
    );

    expect(result.config.chat_id).toBe("-100");
  });

  it("reduces echoed header values to names", () => {
    const result = redactChannel(
      channel({
        type: "webhook",
        config: {
          url: "https://example.com/hook",
          headers: { "X-Api-Key": "abc123" },
        },
      })
    );

    expect(result.config.headers).toBeUndefined();
    expect(result.config.headerNames).toEqual(["X-Api-Key"]);
    expect(JSON.stringify(result)).not.toContain("abc123");
  });

  it("defaults configuredSecrets to an empty list", () => {
    const result = redactChannel(
      channel({ configuredSecrets: undefined as unknown as string[] })
    );

    expect(result.configuredSecrets).toEqual([]);
  });
});

describe("notificationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redacts every channel it lists", async () => {
    mockedApi.get.mockResolvedValue({
      data: {
        channels: [channel({ config: { webhook_url: "https://leak" } })],
      },
    });

    const channels = await notificationService.listChannels();

    expect(channels[0].config.webhook_url).toBeUndefined();
  });

  it("returns an empty list when the payload has none", async () => {
    mockedApi.get.mockResolvedValue({ data: {} });

    await expect(notificationService.listChannels()).resolves.toEqual([]);
  });

  it("posts the create request unchanged", async () => {
    mockedApi.post.mockResolvedValue({ data: { channel: channel() } });

    await notificationService.createChannel({
      name: "Ops",
      type: "slack",
      config: {},
      secrets: { webhook_url: "https://hooks.slack.com/new" },
    });

    expect(mockedApi.post).toHaveBeenCalledWith("/notifications/channels", {
      name: "Ops",
      type: "slack",
      config: {},
      secrets: { webhook_url: "https://hooks.slack.com/new" },
    });
  });

  it("sends an update without secret keys when none changed", async () => {
    mockedApi.put.mockResolvedValue({ data: { channel: channel() } });

    await notificationService.updateChannel("ch-1", {
      name: "Renamed",
      config: {},
    });

    expect(mockedApi.put).toHaveBeenCalledWith("/notifications/channels/ch-1", {
      name: "Renamed",
      config: {},
    });
  });

  it("propagates update failures", async () => {
    mockedApi.put.mockRejectedValue(new Error("boom"));

    await expect(
      notificationService.updateChannel("ch-1", { name: "Renamed" })
    ).rejects.toThrow("boom");
  });
});
