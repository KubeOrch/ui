import api from "@/lib/api";
import type { Environment, PageInfo } from "@/lib/types/platform";
import type { ObservedCluster } from "@/lib/services/cluster-inventory";
import type { NotificationChannel } from "@/lib/services/notifications";

export type AlertSeverity = "critical" | "warning" | "info";
export type AlertCondition = "pod_failed" | "job_failed";
export type AlertEventStatus = "firing" | "acknowledged" | "resolved";
export type EvaluationStatus =
  | "disabled"
  | "pending"
  | "not_firing"
  | "firing"
  | "unavailable";
export interface AlertChannelRef {
  id: string;
  revision: number;
}
export interface AlertDefinition {
  environmentId: string;
  registrationId: string;
  namespace: string;
  condition: AlertCondition;
  name: string;
  description: string;
  severity: AlertSeverity;
  enabled: boolean;
  channels: AlertChannelRef[];
}
export type AlertMetadata = Pick<
  AlertDefinition,
  "name" | "description" | "severity" | "enabled" | "channels"
>;
export interface WorkspaceAlertRule extends AlertDefinition {
  id: string;
  workspaceId: string;
  createdBy: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  evaluationStatus: EvaluationStatus;
  evaluationReason?: string;
  lastEvaluatedAt?: string;
}
export interface WorkspaceAlertEvent {
  id: string;
  workspaceId: string;
  environmentId: string;
  registrationId: string;
  ruleId: string;
  ruleRevision: number;
  createdBy: string;
  namespace: string;
  condition: AlertCondition;
  ruleName: string;
  severity: AlertSeverity;
  objectUid: string;
  objectName: string;
  groupVersion: string;
  resource: string;
  phase?: string;
  failedCount?: number;
  observedAt: string;
  receivedAt: string;
  firedAt: string;
  status: AlertEventStatus;
  revision: number;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  deliveries: {
    channelId: string;
    channelRevision: number;
    status: "pending" | "unknown" | "succeeded" | "failed" | "unavailable";
    reason?: string;
    attemptedAt?: string;
  }[];
}
export interface LegacyAlertRule {
  id: string;
  createdBy: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface AlertPage<T> {
  items: T[];
  pageInfo: PageInfo;
}
export interface AlertSelection {
  environmentId?: string;
  namespace?: string;
  cursor?: string;
}
const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/alerts`;
const id = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;
const revision = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 1;
const date = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const conditions: AlertCondition[] = ["pod_failed", "job_failed"];
const severities: AlertSeverity[] = ["critical", "warning", "info"];
function checkRule(
  item: WorkspaceAlertRule,
  workspace: string
): WorkspaceAlertRule {
  if (
    !item ||
    item.workspaceId !== workspace ||
    !id(item.id) ||
    !id(item.environmentId) ||
    !id(item.registrationId) ||
    !id(item.createdBy) ||
    !id(item.namespace) ||
    !conditions.includes(item.condition) ||
    typeof item.name !== "string" ||
    typeof item.description !== "string" ||
    !severities.includes(item.severity) ||
    typeof item.enabled !== "boolean" ||
    !revision(item.revision) ||
    !date(item.createdAt) ||
    !date(item.updatedAt) ||
    !["disabled", "pending", "not_firing", "firing", "unavailable"].includes(
      item.evaluationStatus
    ) ||
    (item.archivedAt !== undefined && !date(item.archivedAt)) ||
    (item.lastEvaluatedAt !== undefined && !date(item.lastEvaluatedAt)) ||
    (item.evaluationReason !== undefined &&
      typeof item.evaluationReason !== "string") ||
    !Array.isArray(item.channels) ||
    item.channels.length > 2 ||
    new Set(item.channels.map(channel => channel?.id)).size !==
      item.channels.length ||
    item.channels.some(
      channel => !channel || !id(channel.id) || !revision(channel.revision)
    )
  )
    throw new Error("Alert rule does not match the current workspace.");
  return item;
}
function checkEvent(
  item: WorkspaceAlertEvent,
  workspace: string
): WorkspaceAlertEvent {
  if (
    !item ||
    item.workspaceId !== workspace ||
    !id(item.id) ||
    !id(item.environmentId) ||
    !id(item.registrationId) ||
    !id(item.ruleId) ||
    !id(item.namespace) ||
    !conditions.includes(item.condition) ||
    !severities.includes(item.severity) ||
    !revision(item.revision) ||
    !revision(item.ruleRevision) ||
    !id(item.objectUid) ||
    typeof item.objectName !== "string" ||
    item.objectName.length === 0 ||
    item.objectName.length > 253 ||
    typeof item.ruleName !== "string" ||
    !["firing", "acknowledged", "resolved"].includes(item.status) ||
    !date(item.observedAt) ||
    !date(item.receivedAt) ||
    !date(item.firedAt) ||
    (item.acknowledgedAt !== undefined && !date(item.acknowledgedAt)) ||
    (item.resolvedAt !== undefined && !date(item.resolvedAt)) ||
    (item.condition === "pod_failed" &&
      (item.groupVersion !== "v1" ||
        item.resource !== "pods" ||
        item.phase !== "Failed")) ||
    (item.condition === "job_failed" &&
      (item.groupVersion !== "batch/v1" ||
        item.resource !== "jobs" ||
        !Number.isSafeInteger(item.failedCount) ||
        Number(item.failedCount) < 1)) ||
    !Array.isArray(item.deliveries) ||
    item.deliveries.length > 2 ||
    item.deliveries.some(
      delivery =>
        !delivery ||
        !id(delivery.channelId) ||
        !revision(delivery.channelRevision) ||
        !["pending", "unknown", "succeeded", "failed", "unavailable"].includes(
          delivery.status
        ) ||
        (delivery.reason !== undefined &&
          typeof delivery.reason !== "string") ||
        (delivery.attemptedAt !== undefined && !date(delivery.attemptedAt))
    )
  )
    throw new Error("Alert event evidence could not be verified.");
  return item;
}
function checkPage<T>(
  data: AlertPage<T> & { workspaceId: string },
  workspace: string,
  check: (value: T) => T
): AlertPage<T> {
  if (
    !data ||
    data.workspaceId !== workspace ||
    !Array.isArray(data.items) ||
    data.items.length > 25 ||
    !data.pageInfo ||
    typeof data.pageInfo.hasMore !== "boolean" ||
    (data.pageInfo.hasMore
      ? typeof data.pageInfo.nextCursor !== "string" ||
        data.pageInfo.nextCursor.length === 0 ||
        data.pageInfo.nextCursor.length > 4096
      : data.pageInfo.nextCursor !== null)
  )
    throw new Error("Alert list could not be verified.");
  data.items.forEach(check);
  return data;
}
function options(key: string, signal?: AbortSignal, version?: number) {
  return {
    signal,
    headers: {
      "Idempotency-Key": key,
      ...(version === undefined ? {} : { "If-Match": String(version) }),
    },
  };
}
function checkSelection<T extends { environmentId: string; namespace: string }>(
  item: T,
  selection: AlertSelection
) {
  if (
    (selection.environmentId &&
      item.environmentId !== selection.environmentId) ||
    (selection.namespace && item.namespace !== selection.namespace)
  )
    throw new Error(
      "Alert response does not match the selected environment and namespace."
    );
  return item;
}
function checkRuleSource(rule: WorkspaceAlertRule, source: AlertDefinition) {
  if (
    rule.registrationId !== source.registrationId ||
    rule.condition !== source.condition
  )
    throw new Error("The immutable alert source changed.");
  return checkSelection(rule, source);
}
export async function listAlertRules(
  workspace: string,
  selection: AlertSelection,
  signal?: AbortSignal
) {
  const { data } = await api.get(`${root(workspace)}/rules`, {
    signal,
    params: { ...selection, limit: 25 },
  });
  return checkPage<WorkspaceAlertRule>(data, workspace, value =>
    checkSelection(checkRule(value, workspace), selection)
  );
}
export async function listAlertEvents(
  workspace: string,
  selection: AlertSelection,
  signal?: AbortSignal
) {
  const { data } = await api.get(`${root(workspace)}/events`, {
    signal,
    params: { ...selection, limit: 25 },
  });
  return checkPage<WorkspaceAlertEvent>(data, workspace, value =>
    checkSelection(checkEvent(value, workspace), selection)
  );
}
export async function listLegacyAlertRules(
  workspace: string,
  actor: string,
  cursor: string,
  signal?: AbortSignal
) {
  const { data } = await api.get(`${root(workspace)}/rules/legacy`, {
    signal,
    params: { limit: 25, ...(cursor ? { cursor } : {}) },
  });
  return checkPage<LegacyAlertRule>(data, workspace, item => {
    if (
      !item ||
      !id(item.id) ||
      item.createdBy !== actor ||
      !Number.isSafeInteger(item.revision) ||
      item.revision < 0 ||
      !date(item.createdAt) ||
      !date(item.updatedAt)
    )
      throw new Error("Personal alert ownership could not be verified.");
    return item;
  });
}
function ruleEnvelope(
  data: { workspaceId: string; rule: WorkspaceAlertRule },
  workspace: string,
  expectedId?: string
) {
  if (
    !data ||
    data.workspaceId !== workspace ||
    (expectedId && data.rule?.id !== expectedId)
  )
    throw new Error(
      "Alert mutation response does not match its workspace and rule."
    );
  return checkRule(data.rule, workspace);
}
export async function createAlertRule(
  workspace: string,
  request: AlertDefinition,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post(
    `${root(workspace)}/rules`,
    request,
    options(key, signal)
  );
  return checkRuleSource(ruleEnvelope(data, workspace), request);
}
export async function migrateAlertRule(
  workspace: string,
  legacy: LegacyAlertRule,
  request: AlertDefinition,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post(
    `${root(workspace)}/rules/migrate`,
    { legacyId: legacy.id, ...request },
    options(key, signal, legacy.revision)
  );
  return checkRuleSource(ruleEnvelope(data, workspace, legacy.id), request);
}
export async function updateAlertRule(
  workspace: string,
  current: WorkspaceAlertRule,
  request: AlertMetadata,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.put(
    `${root(workspace)}/rules/${encodeURIComponent(current.id)}`,
    request,
    options(key, signal, current.revision)
  );
  return checkRuleSource(ruleEnvelope(data, workspace, current.id), current);
}
export async function archiveAlertRule(
  workspace: string,
  current: WorkspaceAlertRule,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.delete(
    `${root(workspace)}/rules/${encodeURIComponent(current.id)}`,
    options(key, signal, current.revision)
  );
  return checkRuleSource(ruleEnvelope(data, workspace, current.id), current);
}
export async function changeAlertEvent(
  workspace: string,
  current: WorkspaceAlertEvent,
  action: "acknowledge" | "resolve",
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post(
    `${root(workspace)}/events/${encodeURIComponent(current.id)}/${action}`,
    undefined,
    options(key, signal, current.revision)
  );
  if (!data || data.workspaceId !== workspace || data.event?.id !== current.id)
    throw new Error("Alert event mutation response could not be verified.");
  const result = checkEvent(data.event, workspace);
  if (
    result.ruleId !== current.ruleId ||
    result.registrationId !== current.registrationId ||
    result.objectUid !== current.objectUid ||
    result.condition !== current.condition
  )
    throw new Error("Alert event source evidence changed.");
  return checkSelection(result, current);
}
export async function listAlertEnvironments(
  workspace: string,
  cursor: string,
  signal?: AbortSignal
): Promise<AlertPage<Environment>> {
  const { data } = await api.get(
    `/workspaces/${encodeURIComponent(workspace)}/environments`,
    { signal, params: { limit: 25, ...(cursor ? { cursor } : {}) } }
  );
  return checkPage<Environment>(
    { ...data, workspaceId: workspace },
    workspace,
    item => {
      if (
        !item ||
        item.workspaceId !== workspace ||
        !id(item.id) ||
        typeof item.name !== "string"
      )
        throw new Error("Environment does not match the selected workspace.");
      return item;
    }
  );
}
export async function listAlertSources(
  workspace: string,
  environment: string,
  cursor: string,
  signal?: AbortSignal
): Promise<AlertPage<ObservedCluster>> {
  const { data } = await api.get(
    `/workspaces/${encodeURIComponent(workspace)}/clusters`,
    {
      signal,
      params: {
        limit: 25,
        environmentId: environment,
        ...(cursor ? { cursor } : {}),
      },
    }
  );
  return checkPage<ObservedCluster>(
    { ...data, workspaceId: workspace },
    workspace,
    item => {
      if (
        !item ||
        item.workspaceId !== workspace ||
        item.environmentId !== environment ||
        !id(item.id) ||
        !id(item.namespace) ||
        item.transport !== "agent" ||
        typeof item.name !== "string" ||
        typeof item.stale !== "boolean" ||
        !["pending", "active", "connected", "disconnected", "revoked"].includes(
          item.status
        )
      )
        throw new Error(
          "Observe source does not match the selected workspace and environment."
        );
      return item;
    }
  );
}
export async function listAlertChannels(
  workspace: string,
  signal?: AbortSignal
): Promise<NotificationChannel[]> {
  const { data } = await api.get(
    `/workspaces/${encodeURIComponent(workspace)}/notification-channels`,
    { signal }
  );
  if (
    !data ||
    !Array.isArray(data.channels) ||
    data.channels.length > 200 ||
    data.channels.some(
      (item: NotificationChannel) =>
        !item ||
        item.workspaceId !== workspace ||
        !id(item.id) ||
        !revision(item.revision) ||
        typeof item.name !== "string" ||
        typeof item.enabled !== "boolean" ||
        typeof item.credentialsConfigured !== "boolean" ||
        typeof item.requiresCredentialReplacement !== "boolean"
    )
  )
    throw new Error("Workspace notification channels could not be verified.");
  return data.channels;
}
