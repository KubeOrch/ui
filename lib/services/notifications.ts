import api from "@/lib/api";
import type { NotificationChannelType } from "@/lib/types/notification";
import {
  credentialHeaders,
  credentialRequest,
  type CredentialAction,
} from "@/lib/credential-authority";
import {
  credentialAttempt,
  credentialPage,
  date,
  invalidCredential,
  keys,
  legacyCredential,
  record,
  revision,
  text,
  type CredentialPage,
  type LegacyCredential,
  type CredentialAttempt,
} from "@/lib/credential-response";

export interface NotificationChannel {
  id: string;
  workspaceId: string;
  schemaVersion: 2;
  name: string;
  type: NotificationChannelType;
  revision: number;
  credentialsConfigured: boolean;
  requiresCredentialReplacement: false;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
}
export interface CreateChannelRequest {
  name: string;
  type: NotificationChannelType;
  config: Record<string, unknown>;
  enabled: boolean;
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/notification-destinations`;
const item = (workspace: string, id: string) =>
  `${root(workspace)}/${encodeURIComponent(id)}`;
export function channelMetadata(
  value: unknown,
  workspace: string,
  id?: string
): NotificationChannel {
  if (
    !record(value) ||
    !text(value.id) ||
    (id && value.id !== id) ||
    value.workspaceId !== workspace ||
    value.schemaVersion !== 2 ||
    !text(value.name, 120) ||
    !["slack", "discord", "telegram", "pagerduty", "teams", "webhook"].includes(
      value.type as string
    ) ||
    !revision(value.revision) ||
    value.revision < 1 ||
    typeof value.credentialsConfigured !== "boolean" ||
    value.requiresCredentialReplacement !== false ||
    typeof value.enabled !== "boolean" ||
    !date(value.createdAt) ||
    !date(value.updatedAt) ||
    (value.revokedAt !== undefined && !date(value.revokedAt)) ||
    (value.revokedAt !== undefined &&
      (value.credentialsConfigured || value.enabled))
  )
    throw invalidCredential();
  keys(value, [
    "id",
    "workspaceId",
    "schemaVersion",
    "name",
    "type",
    "revision",
    "credentialsConfigured",
    "requiresCredentialReplacement",
    "enabled",
    "createdAt",
    "updatedAt",
    "revokedAt",
  ]);
  return { ...value } as unknown as NotificationChannel;
}
async function current(
  workspace: string,
  url: string,
  method: "post" | "put" | "delete",
  action: CredentialAction,
  input?: CreateChannelRequest,
  id?: string
) {
  const body = input
    ? (JSON.parse(JSON.stringify(input)) as CreateChannelRequest)
    : undefined;
  try {
    const data = await credentialRequest(
      workspace,
      () =>
        method === "delete"
          ? api.delete(url, credentialHeaders(action))
          : api[method](url, body, credentialHeaders(action)),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["channel"]);
    const result = channelMetadata(data.channel, workspace, id);
    if (result.revision <= action.revision) throw invalidCredential();
    return result;
  } finally {
    if (body) body.config = {};
  }
}
export const notificationService = {
  async listChannels(
    workspace: string,
    cursor = "",
    signal?: AbortSignal
  ): Promise<CredentialPage<NotificationChannel>> {
    return credentialPage(
      await credentialRequest(
        workspace,
        () =>
          api.get(root(workspace), {
            params: { limit: 50, ...(cursor ? { cursor } : {}) },
            signal,
          }),
        signal
      ),
      "channels",
      row => channelMetadata(row, workspace)
    );
  },
  async legacyChannels(
    workspace: string,
    cursor = "",
    signal?: AbortSignal
  ): Promise<CredentialPage<LegacyCredential>> {
    return credentialPage(
      await credentialRequest(
        workspace,
        () =>
          api.get(`${root(workspace)}/legacy`, {
            params: { limit: 50, ...(cursor ? { cursor } : {}) },
            signal,
          }),
        signal
      ),
      "channels",
      row => legacyCredential(row)
    );
  },
  createChannel(
    workspace: string,
    input: CreateChannelRequest,
    action: CredentialAction
  ) {
    return current(workspace, root(workspace), "post", action, input);
  },
  updateChannel(
    workspace: string,
    channel: NotificationChannel,
    input: CreateChannelRequest,
    action: CredentialAction
  ) {
    return current(
      workspace,
      item(workspace, channel.id),
      "put",
      action,
      input,
      channel.id
    );
  },
  replaceLegacy(
    workspace: string,
    channel: LegacyCredential,
    input: CreateChannelRequest,
    action: CredentialAction
  ) {
    return current(
      workspace,
      `${root(workspace)}/legacy/${encodeURIComponent(channel.id)}/replace`,
      "post",
      action,
      input,
      channel.id
    );
  },
  deleteChannel(
    workspace: string,
    channel: NotificationChannel,
    action: CredentialAction
  ) {
    return current(
      workspace,
      item(workspace, channel.id),
      "delete",
      action,
      undefined,
      channel.id
    );
  },
  async archiveLegacy(
    workspace: string,
    channel: LegacyCredential,
    action: CredentialAction
  ) {
    const data = await credentialRequest(
      workspace,
      () =>
        api.post(
          `${root(workspace)}/legacy/${encodeURIComponent(channel.id)}/archive`,
          undefined,
          credentialHeaders(action)
        ),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["channel"]);
    const result = legacyCredential(data.channel, channel.id);
    if (result.status !== "archived" || result.revision <= action.revision)
      throw invalidCredential();
    return result;
  },
  async testChannel(
    workspace: string,
    channel: NotificationChannel,
    action: CredentialAction
  ): Promise<{ channel: NotificationChannel; attempt: CredentialAttempt }> {
    const data = await credentialRequest(
      workspace,
      () =>
        api.post(
          `${item(workspace, channel.id)}/test`,
          undefined,
          credentialHeaders(action)
        ),
      action.signal
    );
    if (!record(data)) throw invalidCredential();
    keys(data, ["channel", "attempt"]);
    const result = channelMetadata(data.channel, workspace, channel.id);
    if (result.revision <= action.revision) throw invalidCredential();
    return { channel: result, attempt: credentialAttempt(data.attempt) };
  },
};
export async function listNotificationDestinationsForUse(
  workspace: string,
  signal?: AbortSignal
): Promise<NotificationChannel[]> {
  const rows: NotificationChannel[] = [];
  let cursor = "";
  const seen = new Set<string>();
  for (let page = 0; page < 3; page++) {
    const result = await notificationService.listChannels(
      workspace,
      cursor,
      signal
    );
    rows.push(...result.items);
    if (
      rows.length > 128 ||
      new Set(rows.map(row => row.id)).size !== rows.length
    )
      throw invalidCredential();
    if (!result.pageInfo.hasMore) return rows;
    const next = result.pageInfo.nextCursor!;
    if (seen.has(next)) throw invalidCredential();
    seen.add(next);
    cursor = next;
  }
  throw invalidCredential();
}
