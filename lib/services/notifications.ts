import api from "@/lib/api";
import type { NotificationChannelType } from "@/lib/types/notification";
import { isSecretKey } from "@/lib/types/notification";

/**
 * Non-secret metadata returned by Core for a channel. Stored webhook URLs,
 * tokens, routing keys and custom header values are never part of this
 * payload — only the indicators below describe them.
 */
export interface RedactedChannelConfig {
  [key: string]: unknown;
  /** Names of the custom headers stored for this channel. Values are secret. */
  headerNames?: string[];
}

export interface NotificationChannel {
  id: string;
  userId: string;
  name: string;
  type: NotificationChannelType;
  config: RedactedChannelConfig;
  /**
   * Keys of the secrets currently stored for this channel, e.g.
   * `["webhook_url"]` or `["headers.Authorization"]`. Presence means
   * "configured"; the value itself is never returned.
   */
  configuredSecrets: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * A custom header in a write request. Omitting `value` keeps whatever Core
 * already stores for that header name; including it replaces the value.
 * Headers absent from the array are removed.
 */
export interface ChannelHeaderInput {
  name: string;
  value?: string;
}

export interface CreateChannelRequest {
  name: string;
  type: NotificationChannelType;
  /** Non-secret fields only. */
  config: Record<string, unknown>;
  /** Write-only values. */
  secrets: Record<string, string>;
  headers?: ChannelHeaderInput[];
  enabled?: boolean;
}

export interface UpdateChannelRequest {
  name?: string;
  config?: Record<string, unknown>;
  /** Only the secrets the user actually retyped. Omitted when none changed. */
  secrets?: Record<string, string>;
  /** Secret keys the user explicitly cleared. Omitted when none were. */
  removeSecrets?: string[];
  headers?: ChannelHeaderInput[];
  enabled?: boolean;
}

/**
 * Defensive guard against a server that still echoes secrets back: anything
 * registered as a secret for the channel type is dropped before the channel
 * reaches the store, so a stored value can never land in component state.
 */
export function redactChannel(
  channel: NotificationChannel
): NotificationChannel {
  const rawConfig = (channel.config ?? {}) as RedactedChannelConfig;
  const config: RedactedChannelConfig = {};

  for (const [key, value] of Object.entries(rawConfig)) {
    if (!isSecretKey(channel.type, key)) {
      config[key] = value;
    }
  }

  if (!config.headerNames && rawConfig.headers) {
    config.headerNames = Object.keys(
      rawConfig.headers as Record<string, unknown>
    );
  }

  return {
    ...channel,
    config,
    configuredSecrets: channel.configuredSecrets ?? [],
  };
}

class NotificationService {
  async listChannels(): Promise<NotificationChannel[]> {
    const response = await api.get("/notifications/channels");
    const channels: NotificationChannel[] = response.data.channels || [];
    return channels.map(redactChannel);
  }

  async createChannel(
    data: CreateChannelRequest
  ): Promise<NotificationChannel> {
    const response = await api.post("/notifications/channels", data);
    return redactChannel(response.data.channel);
  }

  async getChannel(id: string): Promise<NotificationChannel> {
    const response = await api.get(`/notifications/channels/${id}`);
    return redactChannel(response.data.channel ?? response.data);
  }

  async updateChannel(
    id: string,
    data: UpdateChannelRequest
  ): Promise<NotificationChannel> {
    const response = await api.put(`/notifications/channels/${id}`, data);
    return redactChannel(response.data.channel);
  }

  async deleteChannel(id: string): Promise<void> {
    await api.delete(`/notifications/channels/${id}`);
  }

  async testChannel(id: string): Promise<void> {
    await api.post(`/notifications/channels/${id}/test`);
  }
}

export const notificationService = new NotificationService();
