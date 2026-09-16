import { describe, it, expect } from "vitest";
import {
  buildCreateFormState,
  buildCreatePayload,
  buildEditFormState,
  buildUpdatePayload,
  createHeaderRow,
  describeSecretState,
  validateChannelForm,
} from "../channel-form";
import type { NotificationChannel } from "@/lib/services/notifications";
import { getNotificationTypeInfo } from "@/lib/types/notification";

const slack = getNotificationTypeInfo("slack")!;
const telegram = getNotificationTypeInfo("telegram")!;
const webhook = getNotificationTypeInfo("webhook")!;

function channel(
  overrides: Partial<NotificationChannel> = {}
): NotificationChannel {
  return {
    id: "ch-1",
    userId: "user-1",
    name: "Ops Slack",
    type: "slack",
    config: {},
    configuredSecrets: ["webhook_url"],
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("buildEditFormState", () => {
  it("leaves secret inputs empty and flags them as configured", () => {
    const state = buildEditFormState(channel(), slack);

    expect(state.name).toBe("Ops Slack");
    expect(state.secrets.webhook_url).toEqual({
      value: "",
      configured: true,
      markedForRemoval: false,
    });
  });

  it("prefills non-secret metadata only", () => {
    const state = buildEditFormState(
      channel({
        type: "telegram",
        config: { chat_id: "-1001234567890", bot_token: "leaked-token" },
        configuredSecrets: ["bot_token"],
      }),
      telegram
    );

    expect(state.values.chat_id).toBe("-1001234567890");
    expect(state.values.bot_token).toBeUndefined();
    expect(state.secrets.bot_token.value).toBe("");
    expect(JSON.stringify(state)).not.toContain("leaked-token");
  });

  it("rebuilds header rows from names without values", () => {
    const state = buildEditFormState(
      channel({
        type: "webhook",
        config: { url: "https://example.com/hook", headerNames: ["X-Api-Key"] },
        configuredSecrets: ["headers.X-Api-Key"],
      }),
      webhook
    );

    expect(state.headers).toHaveLength(1);
    expect(state.headers[0]).toMatchObject({
      name: "X-Api-Key",
      originalName: "X-Api-Key",
      value: "",
      configured: true,
    });
  });
});

describe("validateChannelForm", () => {
  it("requires a secret on create", () => {
    const state = buildCreateFormState(slack);
    state.name = "New channel";

    expect(validateChannelForm(state, slack)).toBe("Webhook URL is required");
  });

  it("accepts an untouched secret that is already configured", () => {
    const state = buildEditFormState(channel(), slack);

    expect(validateChannelForm(state, slack)).toBeNull();
  });

  it("rejects removing a required secret", () => {
    const state = buildEditFormState(channel(), slack);
    state.secrets.webhook_url.markedForRemoval = true;

    expect(validateChannelForm(state, slack)).toBe("Webhook URL is required");
  });

  it("requires a value for a renamed header", () => {
    const state = buildEditFormState(
      channel({
        type: "webhook",
        config: { url: "https://example.com/hook", headerNames: ["X-Api-Key"] },
        configuredSecrets: ["headers.X-Api-Key"],
      }),
      webhook
    );
    state.headers[0].name = "X-Token";

    expect(validateChannelForm(state, webhook)).toBe(
      'Value for header "X-Token" is required'
    );
  });

  it("rejects duplicate header names", () => {
    const state = buildCreateFormState(webhook);
    state.name = "Hook";
    state.values.url = "https://example.com/hook";
    state.headers = [
      { ...createHeaderRow(), name: "X-Api-Key", value: "a" },
      { ...createHeaderRow(), name: "x-api-key", value: "b" },
    ];

    expect(validateChannelForm(state, webhook)).toBe(
      'Duplicate header "x-api-key"'
    );
  });
});

describe("buildCreatePayload", () => {
  it("separates secrets from config", () => {
    const state = buildCreateFormState(telegram);
    state.name = "Telegram";
    state.values.chat_id = "-100";
    state.secrets.bot_token.value = "123:abc";

    expect(buildCreatePayload(state, telegram)).toEqual({
      name: "Telegram",
      type: "telegram",
      config: { chat_id: "-100" },
      secrets: { bot_token: "123:abc" },
    });
  });

  it("sends header values as entered", () => {
    const state = buildCreateFormState(webhook);
    state.name = "Hook";
    state.values.url = "https://example.com/hook";
    state.headers = [{ ...createHeaderRow(), name: "X-Api-Key", value: "abc" }];

    expect(buildCreatePayload(state, webhook).headers).toEqual([
      { name: "X-Api-Key", value: "abc" },
    ]);
  });
});

describe("buildUpdatePayload", () => {
  it("omits secrets entirely for a metadata-only edit", () => {
    const state = buildEditFormState(
      channel({
        type: "telegram",
        config: { chat_id: "-100" },
        configuredSecrets: ["bot_token"],
      }),
      telegram
    );
    state.name = "Renamed";

    const payload = buildUpdatePayload(state, telegram);

    expect(payload).toEqual({
      name: "Renamed",
      config: { chat_id: "-100" },
    });
    expect("secrets" in payload).toBe(false);
    expect("removeSecrets" in payload).toBe(false);
  });

  it("sends a replacement only for the retyped secret", () => {
    const state = buildEditFormState(
      channel({
        type: "telegram",
        config: { chat_id: "-100" },
        configuredSecrets: ["bot_token"],
      }),
      telegram
    );
    state.secrets.bot_token.value = "999:new";

    expect(buildUpdatePayload(state, telegram).secrets).toEqual({
      bot_token: "999:new",
    });
  });

  it("requests explicit removal for a cleared secret", () => {
    const state = buildEditFormState(channel(), slack);
    state.secrets.webhook_url.markedForRemoval = true;

    const payload = buildUpdatePayload(state, slack);

    expect(payload.removeSecrets).toEqual(["webhook_url"]);
    expect(payload.secrets).toBeUndefined();
  });

  it("prefers a typed value over a pending removal", () => {
    const state = buildEditFormState(channel(), slack);
    state.secrets.webhook_url.markedForRemoval = true;
    state.secrets.webhook_url.value = "https://hooks.slack.com/new";

    const payload = buildUpdatePayload(state, slack);

    expect(payload.secrets).toEqual({
      webhook_url: "https://hooks.slack.com/new",
    });
    expect(payload.removeSecrets).toBeUndefined();
  });

  it("keeps an untouched header by name and drops deleted ones", () => {
    const state = buildEditFormState(
      channel({
        type: "webhook",
        config: {
          url: "https://example.com/hook",
          headerNames: ["X-Api-Key", "X-Trace"],
        },
        configuredSecrets: ["headers.X-Api-Key", "headers.X-Trace"],
      }),
      webhook
    );
    state.headers = state.headers.filter(h => h.name !== "X-Trace");

    expect(buildUpdatePayload(state, webhook).headers).toEqual([
      { name: "X-Api-Key" },
    ]);
  });

  it("sends a header value when the user rotates it", () => {
    const state = buildEditFormState(
      channel({
        type: "webhook",
        config: { url: "https://example.com/hook", headerNames: ["X-Api-Key"] },
        configuredSecrets: ["headers.X-Api-Key"],
      }),
      webhook
    );
    state.headers[0].value = "rotated";

    expect(buildUpdatePayload(state, webhook).headers).toEqual([
      { name: "X-Api-Key", value: "rotated" },
    ]);
  });
});

describe("describeSecretState", () => {
  it("reports each state", () => {
    expect(
      describeSecretState({
        value: "",
        configured: false,
        markedForRemoval: false,
      })
    ).toBe("empty");
    expect(
      describeSecretState({
        value: "",
        configured: true,
        markedForRemoval: false,
      })
    ).toBe("configured");
    expect(
      describeSecretState({
        value: "x",
        configured: true,
        markedForRemoval: false,
      })
    ).toBe("replacing");
    expect(
      describeSecretState({
        value: "",
        configured: true,
        markedForRemoval: true,
      })
    ).toBe("removing");
  });
});
