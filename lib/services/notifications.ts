import api from "@/lib/api";
import type { NotificationChannelType } from "@/lib/types/notification";

export interface NotificationChannel {
  id: string;
  userId: string;
  workspaceId?: string;
  name: string;
  type: NotificationChannelType;
  revision: number;
  credentialsConfigured: boolean;
  requiresCredentialReplacement: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateChannelRequest {
  name: string;
  type: NotificationChannelType;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

class NotificationService {
  private path(workspaceId?: string) {
    return workspaceId
      ? `/workspaces/${encodeURIComponent(workspaceId)}/notification-channels`
      : "/notifications/channels";
  }
  async listChannels(workspaceId?: string): Promise<NotificationChannel[]> {
    const response = await api.get(this.path(workspaceId));
    return response.data.channels || [];
  }

  async createChannel(
    data: CreateChannelRequest,
    workspaceId?: string,
    key = crypto.randomUUID()
  ): Promise<NotificationChannel> {
    const response = await api.post(this.path(workspaceId), data, {
      headers: { "Idempotency-Key": key },
    });
    return response.data.channel;
  }

  async getChannel(
    id: string,
    workspaceId?: string
  ): Promise<NotificationChannel> {
    const response = await api.get(
      `${this.path(workspaceId)}/${encodeURIComponent(id)}`
    );
    return response.data;
  }

  async updateChannel(
    id: string,
    data: CreateChannelRequest,
    revision: number,
    workspaceId?: string
  ): Promise<NotificationChannel> {
    const response = await api.put(
      `${this.path(workspaceId)}/${encodeURIComponent(id)}`,
      data,
      {
        headers: { "If-Match": String(revision) },
      }
    );
    return response.data.channel;
  }

  async deleteChannel(
    id: string,
    revision: number,
    workspaceId?: string
  ): Promise<void> {
    await api.delete(`${this.path(workspaceId)}/${encodeURIComponent(id)}`, {
      headers: { "If-Match": String(revision) },
    });
  }

  async testChannel(
    id: string,
    revision: number,
    workspaceId?: string
  ): Promise<void> {
    await api.post(
      `${this.path(workspaceId)}/${encodeURIComponent(id)}/test`,
      undefined,
      {
        headers: {
          "If-Match": String(revision),
          "Idempotency-Key": crypto.randomUUID(),
        },
      }
    );
  }
  async legacyChannels(workspaceId: string): Promise<NotificationChannel[]> {
    const response = await api.get(`${this.path(workspaceId)}/legacy`);
    return response.data.channels || [];
  }
  async migrateChannel(
    workspaceId: string,
    channel: NotificationChannel,
    data: CreateChannelRequest
  ): Promise<NotificationChannel> {
    const response = await api.post(
      `${this.path(workspaceId)}/migrate`,
      { id: channel.id, ...data },
      {
        headers: { "If-Match": String(channel.revision) },
      }
    );
    return response.data.channel;
  }
}

export const notificationService = new NotificationService();
