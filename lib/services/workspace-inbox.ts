import api from "@/lib/api";
import type { PageInfo } from "@/lib/types/platform";
import type { AlertCondition, AlertSeverity } from "./workspace-alerts";

export interface InboxSelection {
  environmentId?: string;
  namespace?: string;
  cursor?: string;
}
export interface InboxItem {
  id: string;
  workspaceId: string;
  environmentId: string;
  registrationId: string;
  ruleId: string;
  namespace: string;
  condition: AlertCondition;
  severity: AlertSeverity;
  objectUid: string;
  objectName: string;
  groupVersion: string;
  resource: string;
  phase?: "Failed";
  failedCount?: number;
  observedAt: string;
  receivedAt: string;
  createdAt: string;
  read: boolean;
}
export interface InboxPage {
  workspaceId: string;
  recipientId: string;
  items: InboxItem[];
  pageInfo: PageInfo;
  stateRevision: number;
  total: number;
  unreadCount: number;
  markAllToken: string;
}
export interface InboxFollow {
  ruleId: string;
  environmentId: string;
  registrationId: string;
  namespace: string;
  condition: AlertCondition;
  enabled: boolean;
  startedAt: string;
}
export interface InboxFollows {
  workspaceId: string;
  recipientId: string;
  stateRevision: number;
  paused: boolean;
  follows: InboxFollow[];
  limits: {
    follows: number;
    readEvents: number;
    mutationReceipts: number;
    usedMutationReceipts: number;
  };
}
export interface InboxMutationSummary {
  workspaceId: string;
  recipientId: string;
  stateRevision: number;
  paused: boolean;
}
export interface LegacyInboxItem {
  id: string;
  createdAt: string;
  updatedAt: string;
  read: boolean;
  revision: number;
  archivedAt?: string;
}
export interface LegacyInboxPage {
  workspaceId: string;
  recipientId: string;
  items: LegacyInboxItem[];
  pageInfo: PageInfo;
}

const root = (workspace: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/inbox`;
const validId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;
const validRevision = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 512;
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const validNamespace = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 63 &&
  /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/.test(value);
const validCondition = (value: unknown): value is AlertCondition =>
  value === "pod_failed" || value === "job_failed";
const closedKeys = (value: object, keys: string[]) =>
  Object.keys(value).every(key => keys.includes(key));
function checkIdentity(
  value: { workspaceId: string; recipientId: string },
  workspace: string,
  recipient: string
) {
  if (
    !value ||
    value.workspaceId !== workspace ||
    value.recipientId !== recipient
  )
    throw new Error(
      "Inbox response does not match its workspace and recipient."
    );
}
function checkPageInfo(info: PageInfo) {
  if (
    !info ||
    typeof info.hasMore !== "boolean" ||
    (info.nextCursor !== null &&
      (typeof info.nextCursor !== "string" ||
        !info.nextCursor ||
        info.nextCursor.length > 1024)) ||
    info.hasMore !== Boolean(info.nextCursor)
  )
    throw new Error("Inbox pagination could not be verified.");
}
function checkSelection(
  item: { environmentId: string; namespace: string },
  selection: InboxSelection
) {
  if (
    (selection.environmentId &&
      item.environmentId !== selection.environmentId) ||
    (selection.namespace && item.namespace !== selection.namespace)
  )
    throw new Error("Inbox evidence does not match the selected scope.");
}
function checkItem(
  item: InboxItem,
  workspace: string,
  selection: InboxSelection
) {
  if (
    !item ||
    !closedKeys(item, [
      "id",
      "workspaceId",
      "environmentId",
      "registrationId",
      "ruleId",
      "namespace",
      "condition",
      "severity",
      "objectUid",
      "objectName",
      "groupVersion",
      "resource",
      "phase",
      "failedCount",
      "observedAt",
      "receivedAt",
      "createdAt",
      "read",
    ]) ||
    item.workspaceId !== workspace ||
    !validId(item.id) ||
    !validId(item.environmentId) ||
    !validId(item.registrationId) ||
    !validId(item.ruleId) ||
    !validNamespace(item.namespace) ||
    !validCondition(item.condition) ||
    !["critical", "warning", "info"].includes(item.severity) ||
    !validId(item.objectUid) ||
    typeof item.objectName !== "string" ||
    item.objectName.length > 253 ||
    !/^[a-z0-9](?:[-a-z0-9.]*[a-z0-9])?$/.test(item.objectName) ||
    !validDate(item.observedAt) ||
    !validDate(item.receivedAt) ||
    !validDate(item.createdAt) ||
    Date.parse(item.observedAt) > Date.parse(item.receivedAt) ||
    typeof item.read !== "boolean" ||
    (item.condition === "pod_failed" &&
      (item.groupVersion !== "v1" ||
        item.resource !== "pods" ||
        item.phase !== "Failed" ||
        item.failedCount !== undefined)) ||
    (item.condition === "job_failed" &&
      (item.groupVersion !== "batch/v1" ||
        item.resource !== "jobs" ||
        item.phase !== undefined ||
        !Number.isSafeInteger(item.failedCount) ||
        Number(item.failedCount) < 1 ||
        Number(item.failedCount) > 2147483647))
  )
    throw new Error("Inbox failure evidence could not be verified.");
  checkSelection(item, selection);
}
export async function listInbox(
  workspace: string,
  recipient: string,
  selection: InboxSelection,
  signal?: AbortSignal
): Promise<InboxPage> {
  const { data } = await api.get<InboxPage>(`${root(workspace)}/items`, {
    signal,
    params: { limit: 25, ...selection },
  });
  checkIdentity(data, workspace, recipient);
  checkPageInfo(data.pageInfo);
  if (
    !validRevision(data.stateRevision) ||
    !Array.isArray(data.items) ||
    data.items.length > 25 ||
    new Set(data.items.map(item => item?.id)).size !== data.items.length ||
    !Number.isSafeInteger(data.total) ||
    data.total < data.items.length ||
    data.total > 4096 ||
    !Number.isSafeInteger(data.unreadCount) ||
    data.unreadCount < 0 ||
    data.unreadCount > data.total ||
    data.items.filter(item => item?.read === false).length > data.unreadCount ||
    data.items.filter(item => item?.read === true).length >
      data.total - data.unreadCount ||
    typeof data.markAllToken !== "string" ||
    data.markAllToken.length > 1024 ||
    (data.unreadCount > 0 && !data.markAllToken)
  )
    throw new Error("Inbox count or snapshot could not be verified.");
  data.items.forEach(item => checkItem(item, workspace, selection));
  return data;
}
export async function listInboxFollows(
  workspace: string,
  recipient: string,
  signal?: AbortSignal
): Promise<InboxFollows> {
  const { data } = await api.get<InboxFollows>(`${root(workspace)}/follows`, {
    signal,
  });
  checkIdentity(data, workspace, recipient);
  if (
    !validRevision(data.stateRevision) ||
    typeof data.paused !== "boolean" ||
    !Array.isArray(data.follows) ||
    data.follows.length > 32 ||
    new Set(data.follows.map(follow => follow?.ruleId)).size !==
      data.follows.length ||
    !data.limits ||
    data.limits.follows !== 32 ||
    data.limits.readEvents !== 4096 ||
    data.limits.mutationReceipts !== 512 ||
    !validRevision(data.limits.usedMutationReceipts) ||
    data.limits.usedMutationReceipts !== data.stateRevision ||
    (data.paused && data.follows.some(follow => follow?.enabled)) ||
    data.follows.some(
      follow =>
        !follow ||
        !validId(follow.ruleId) ||
        !validId(follow.environmentId) ||
        !validId(follow.registrationId) ||
        !validNamespace(follow.namespace) ||
        !validCondition(follow.condition) ||
        typeof follow.enabled !== "boolean" ||
        !validDate(follow.startedAt)
    )
  )
    throw new Error("Personal inbox follows could not be verified.");
  return data;
}
function options(revision: number, key: string, signal?: AbortSignal) {
  return {
    signal,
    headers: { "If-Match": `"${revision}"`, "Idempotency-Key": key },
  };
}
function checkSummary(
  data: InboxMutationSummary,
  workspace: string,
  recipient: string,
  previousRevision: number
): InboxMutationSummary {
  checkIdentity(data, workspace, recipient);
  if (
    !validRevision(data.stateRevision) ||
    data.stateRevision <= previousRevision ||
    typeof data.paused !== "boolean"
  )
    throw new Error("Inbox operation response could not be verified.");
  return data;
}
export async function changeInboxFollow(
  workspace: string,
  recipient: string,
  ruleId: string,
  enabled: boolean,
  revision: number,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.put<InboxMutationSummary>(
    `${root(workspace)}/follows/${encodeURIComponent(ruleId)}`,
    { enabled },
    options(revision, key, signal)
  );
  return checkSummary(data, workspace, recipient, revision);
}
export async function readInboxItem(
  workspace: string,
  recipient: string,
  itemId: string,
  revision: number,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post<InboxMutationSummary>(
    `${root(workspace)}/items/${encodeURIComponent(itemId)}/read`,
    {},
    options(revision, key, signal)
  );
  return checkSummary(data, workspace, recipient, revision);
}
export async function readInboxSnapshot(
  workspace: string,
  recipient: string,
  snapshot: string,
  revision: number,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post<InboxMutationSummary>(
    `${root(workspace)}/mark-all-read`,
    { snapshot },
    options(revision, key, signal)
  );
  return checkSummary(data, workspace, recipient, revision);
}
export async function pauseInbox(
  workspace: string,
  recipient: string,
  revision: number,
  key: string,
  signal?: AbortSignal
) {
  const { data } = await api.post<InboxMutationSummary>(
    `${root(workspace)}/pause`,
    {},
    options(revision, key, signal)
  );
  const result = checkSummary(data, workspace, recipient, revision);
  if (!result.paused)
    throw new Error("Permanent inbox pause was not confirmed.");
  return result;
}
function checkLegacy(item: LegacyInboxItem) {
  if (
    !item ||
    !closedKeys(item, [
      "id",
      "createdAt",
      "updatedAt",
      "read",
      "revision",
      "archivedAt",
    ]) ||
    !validId(item.id) ||
    !validDate(item.createdAt) ||
    !validDate(item.updatedAt) ||
    typeof item.read !== "boolean" ||
    !Number.isSafeInteger(item.revision) ||
    item.revision < 0 ||
    item.revision > 1 ||
    (item.archivedAt !== undefined && !validDate(item.archivedAt))
  )
    throw new Error("Legacy inbox metadata could not be verified.");
}
export async function listLegacyInbox(
  workspace: string,
  recipient: string,
  cursor: string,
  signal?: AbortSignal
): Promise<LegacyInboxPage> {
  const { data } = await api.get<LegacyInboxPage>(`${root(workspace)}/legacy`, {
    signal,
    params: { limit: 25, ...(cursor ? { cursor } : {}) },
  });
  checkIdentity(data, workspace, recipient);
  checkPageInfo(data.pageInfo);
  if (!Array.isArray(data.items) || data.items.length > 25)
    throw new Error("Legacy inbox metadata exceeds its page limit.");
  data.items.forEach(checkLegacy);
  return data;
}
export async function archiveLegacyInbox(
  workspace: string,
  recipient: string,
  item: LegacyInboxItem,
  key: string,
  signal?: AbortSignal
): Promise<LegacyInboxItem> {
  const { data } = await api.post<{
    workspaceId: string;
    recipientId: string;
    legacy: LegacyInboxItem;
  }>(
    `${root(workspace)}/legacy/${encodeURIComponent(item.id)}/archive`,
    {},
    options(item.revision, key, signal)
  );
  checkIdentity(data, workspace, recipient);
  checkLegacy(data.legacy);
  if (
    data.legacy.id !== item.id ||
    data.legacy.revision !== 1 ||
    !data.legacy.archivedAt
  )
    throw new Error("Legacy inbox archive could not be confirmed.");
  return data.legacy;
}

export function inboxTitle(item: InboxItem) {
  return item.condition === "pod_failed"
    ? "Pod failure observed"
    : "Job failure observed";
}
export function inboxMessage(item: InboxItem) {
  return item.condition === "pod_failed"
    ? `Pod ${item.objectName} in namespace ${item.namespace} was observed in phase Failed.`
    : `Job ${item.objectName} in namespace ${item.namespace} was observed with ${item.failedCount} failed execution${item.failedCount === 1 ? "" : "s"}.`;
}
export function inboxHistoryLink(item: InboxItem) {
  const query = new URLSearchParams({
    workspaceId: item.workspaceId,
    environmentId: item.environmentId,
    namespace: item.namespace,
    view: "events",
  });
  return `/dashboard/monitoring/alerts?${query.toString()}`;
}
