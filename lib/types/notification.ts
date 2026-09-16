export type NotificationChannelType =
  | "slack"
  | "discord"
  | "telegram"
  | "pagerduty"
  | "teams"
  | "webhook";

export interface NotificationChannelTypeInfo {
  type: NotificationChannelType;
  name: string;
  description: string;
  fields: NotificationFormField[];
  /** Whether the type accepts user-defined HTTP headers. */
  supportsCustomHeaders?: boolean;
  helpLink?: { prefix: string; linkText: string; url: string };
}

export interface NotificationFormField {
  key: string;
  label: string;
  type: "text" | "password";
  placeholder: string;
  required: boolean;
  helpText?: string;
  /**
   * Write-only value. The stored value is never returned by Core, so the
   * field starts empty on edit and is only sent when the user types a new
   * value.
   */
  secret: boolean;
}

/** Prefix used to address a custom header value as a secret key. */
export const HEADER_SECRET_PREFIX = "headers.";

export function headerSecretKey(headerName: string): string {
  return `${HEADER_SECRET_PREFIX}${headerName}`;
}

export const NOTIFICATION_CHANNEL_TYPES: NotificationChannelTypeInfo[] = [
  {
    type: "slack",
    name: "Slack",
    description: "Send alerts to a Slack channel via incoming webhook",
    fields: [
      {
        key: "webhook_url",
        label: "Webhook URL",
        type: "password",
        placeholder: "https://hooks.slack.com/services/T.../B.../...",
        required: true,
        secret: true,
      },
    ],
    helpLink: {
      prefix: "Create an incoming webhook at",
      linkText: "api.slack.com/apps",
      url: "https://api.slack.com/apps",
    },
  },
  {
    type: "discord",
    name: "Discord",
    description: "Send alerts to a Discord channel via webhook",
    fields: [
      {
        key: "webhook_url",
        label: "Webhook URL",
        type: "password",
        placeholder: "https://discord.com/api/webhooks/...",
        required: true,
        secret: true,
      },
    ],
    helpLink: {
      prefix: "Create a webhook in",
      linkText: "Discord channel settings",
      url: "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks",
    },
  },
  {
    type: "telegram",
    name: "Telegram",
    description: "Send alerts to a Telegram chat via bot",
    fields: [
      {
        key: "bot_token",
        label: "Bot Token",
        type: "password",
        placeholder: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
        required: true,
        secret: true,
      },
      {
        key: "chat_id",
        label: "Chat ID",
        type: "text",
        placeholder: "-1001234567890",
        required: true,
        secret: false,
        helpText: "Use @userinfobot or @RawDataBot to find your chat ID",
      },
    ],
    helpLink: {
      prefix: "Create a bot with",
      linkText: "@BotFather on Telegram",
      url: "https://t.me/BotFather",
    },
  },
  {
    type: "pagerduty",
    name: "PagerDuty",
    description: "Trigger PagerDuty incidents via Events API v2",
    fields: [
      {
        key: "routing_key",
        label: "Integration / Routing Key",
        type: "password",
        placeholder: "R0XXXXXXXXXXXXXXXXXXXXXXXXXX",
        required: true,
        secret: true,
        helpText:
          "The 32-character integration key from your PagerDuty service",
      },
    ],
    helpLink: {
      prefix: "Create an Events API v2 integration in",
      linkText: "PagerDuty service settings",
      url: "https://support.pagerduty.com/docs/services-and-integrations",
    },
  },
  {
    type: "teams",
    name: "Microsoft Teams",
    description: "Send alerts to a Teams channel via webhook",
    fields: [
      {
        key: "webhook_url",
        label: "Webhook URL",
        type: "password",
        placeholder: "https://outlook.office.com/webhook/...",
        required: true,
        secret: true,
      },
    ],
    helpLink: {
      prefix: "Create a webhook in",
      linkText: "Teams channel connectors",
      url: "https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook",
    },
  },
  {
    type: "webhook",
    name: "Generic Webhook",
    description: "Send raw JSON alerts to any HTTP endpoint",
    supportsCustomHeaders: true,
    fields: [
      {
        key: "url",
        label: "Webhook URL",
        type: "text",
        placeholder: "https://example.com/webhook",
        required: true,
        secret: false,
      },
    ],
  },
];

export function getNotificationTypeInfo(
  type: NotificationChannelType
): NotificationChannelTypeInfo | undefined {
  return NOTIFICATION_CHANNEL_TYPES.find(t => t.type === type);
}

/** Secret field keys declared for a channel type. */
export function getSecretFieldKeys(type: NotificationChannelType): string[] {
  return (getNotificationTypeInfo(type)?.fields ?? [])
    .filter(field => field.secret)
    .map(field => field.key);
}

/** Every key whose value must never be read back from the API. */
export function isSecretKey(
  type: NotificationChannelType,
  key: string
): boolean {
  if (key === "headers") return true;
  if (key.startsWith(HEADER_SECRET_PREFIX)) return true;
  return getSecretFieldKeys(type).includes(key);
}
