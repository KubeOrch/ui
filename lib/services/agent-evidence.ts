import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { workflowSessionIdentity } from "@/lib/workflow-identity";

export type EvidenceKind = "events" | "logs";
export interface EvidenceSelection {
  workspaceId: string;
  registrationId: string;
  environmentId: string;
  namespace: string;
  resourceId: string;
  resource: {
    group?: string;
    version: string;
    resource: string;
    name: string;
    uid: string;
  };
}
export interface EvidenceSource extends EvidenceSelection {
  sessionId: string;
}
export interface EvidenceEvent {
  schemaVersion: "kubeorch.agent.event.v1";
  eventId: string;
  sequence: number;
  occurredAt: string;
  source: EvidenceSource;
  kind: "ADDED" | "MODIFIED" | "DELETED" | "STATUS";
  state: {
    phase: string;
    ready?: boolean;
    reasonCode?: string;
    desiredReplicas?: number;
    availableReplicas?: number;
    observedGeneration?: number;
  };
}
export interface EvidenceLog {
  sequence: number;
  timestamp: string;
  level: "debug" | "info" | "warn" | "error";
  eventCode: "STARTED" | "READY" | "RETRY" | "SUCCEEDED" | "FAILED" | "STOPPED";
  count: number;
  durationMs: number;
  untrusted: true;
}
export interface EvidencePage {
  source: EvidenceSource;
  receivedAt: string;
  items: (EvidenceEvent | EvidenceLog)[];
  pageInfo: { nextCursor: string | null; hasMore: boolean };
}
const invalid = () =>
  new Error("Current resource evidence could not be verified.");
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, maximum = 253): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maximum &&
  !/[\u0000-\u001f\u007f]/.test(value);
const integer = (
  value: unknown,
  maximum: number,
  minimum = 0
): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= minimum &&
  value <= maximum;
const id = (value: unknown): value is string =>
  text(value, 24) && /^[0-9a-f]{24}$/.test(value) && !/^0+$/.test(value);
const date = (value: unknown): value is string =>
  text(value, 64) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(Date.parse(value)).toISOString().slice(0, 19) === value.slice(0, 19);
// Axios must leave this response as text so admission precedes JSON decoding.
export function decodeAgentEvidenceJSON(raw: unknown): unknown {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > 65536)
    throw invalid();
  let at = 0;
  const whitespace = () => {
    while (/\s/.test(raw[at] ?? "") && at < raw.length) at++;
  };
  const string = (): string => {
    const start = at++;
    while (at < raw.length) {
      const next = raw[at++];
      if (next === "\\") at++;
      else if (next === '"') return JSON.parse(raw.slice(start, at)) as string;
    }
    throw invalid();
  };
  const value = (depth: number): void => {
    if (depth > 16) throw invalid();
    whitespace();
    if (raw[at] === '"') {
      string();
      return;
    }
    if (raw[at] === "{" || raw[at] === "[") {
      const isObject = raw[at++] === "{";
      const end = isObject ? "}" : "]";
      const keys = new Set<string>();
      whitespace();
      if (raw[at] === end) {
        at++;
        return;
      }
      for (;;) {
        whitespace();
        if (isObject) {
          if (raw[at] !== '"') throw invalid();
          const key = string();
          if (keys.has(key)) throw invalid();
          keys.add(key);
          whitespace();
          if (raw[at++] !== ":") throw invalid();
        }
        value(depth + 1);
        whitespace();
        if (raw[at] === end) {
          at++;
          return;
        }
        if (raw[at++] !== ",") throw invalid();
      }
    }
    const match =
      /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
        raw.slice(at)
      );
    if (!match) throw invalid();
    at += match[0].length;
  };
  value(0);
  whitespace();
  if (at !== raw.length) throw invalid();
  return JSON.parse(raw) as unknown;
}
function closed(
  value: Record<string, unknown>,
  allowed: string[],
  required = allowed
) {
  if (
    Object.keys(value).some(key => !allowed.includes(key)) ||
    required.some(key => !(key in value)) ||
    Object.entries(value).some(
      ([key, item]) => item === null && key !== "nextCursor"
    )
  )
    throw invalid();
}
function source(value: unknown, expected: EvidenceSelection): EvidenceSource {
  if (!object(value) || !object(value.resource)) throw invalid();
  closed(value, [
    "workspaceId",
    "registrationId",
    "environmentId",
    "namespace",
    "resourceId",
    "sessionId",
    "resource",
  ]);
  closed(
    value.resource,
    ["group", "version", "resource", "name", "uid"],
    ["version", "resource", "name", "uid"]
  );
  if (
    !id(value.workspaceId) ||
    !id(value.registrationId) ||
    !id(value.environmentId) ||
    !text(value.namespace, 63) ||
    !text(value.resourceId, 64) ||
    !/^[0-9a-f]{64}$/.test(value.resourceId) ||
    !text(value.resource.name) ||
    !text(value.resource.uid, 128) ||
    value.resource.version !== "v1" ||
    !(
      (value.resource.resource === "pods" &&
        (value.resource.group === undefined || value.resource.group === "")) ||
      (value.resource.resource === "jobs" && value.resource.group === "batch")
    )
  )
    throw invalid();
  if (
    !id(value.sessionId) ||
    value.workspaceId !== expected.workspaceId ||
    value.registrationId !== expected.registrationId ||
    value.environmentId !== expected.environmentId ||
    value.namespace !== expected.namespace ||
    value.resourceId !== expected.resourceId ||
    (value.resource.group || "") !== (expected.resource.group || "") ||
    value.resource.version !== expected.resource.version ||
    value.resource.resource !== expected.resource.resource ||
    value.resource.name !== expected.resource.name ||
    value.resource.uid !== expected.resource.uid
  )
    throw invalid();
  return value as unknown as EvidenceSource;
}
export function parseAgentEvidence(
  value: unknown,
  kind: EvidenceKind,
  expected: EvidenceSelection,
  now = Date.now(),
  request: {
    start?: string;
    end?: string;
    limit?: number;
    cursor?: string;
  } = {}
): EvidencePage {
  if (
    !object(value) ||
    !Array.isArray(value.items) ||
    value.items.length > (request.limit ?? 20) ||
    !object(value.pageInfo)
  )
    throw invalid();
  closed(value, [
    "schemaVersion",
    "source",
    "receivedAt",
    "stale",
    "items",
    "pageInfo",
    ...(kind === "logs" ? ["dataPolicy"] : []),
  ]);
  if (
    value.schemaVersion !== `kubeorch.agent.${kind}-page.v1` ||
    value.stale !== false ||
    !date(value.receivedAt) ||
    Date.parse(value.receivedAt) < now - 120000 ||
    Date.parse(value.receivedAt) > now + 5000 ||
    (kind === "logs" && value.dataPolicy !== "kubeorch.workload-log.v1")
  )
    throw invalid();
  const selected = source(value.source, expected);
  if (kind === "logs" && selected.resource.resource !== "pods") throw invalid();
  closed(value.pageInfo, ["nextCursor", "hasMore"]);
  if (
    typeof value.pageInfo.hasMore !== "boolean" ||
    (value.pageInfo.hasMore
      ? !text(value.pageInfo.nextCursor, 4096) ||
        value.pageInfo.nextCursor.trim() !== value.pageInfo.nextCursor ||
        /\s/.test(value.pageInfo.nextCursor) ||
        !value.pageInfo.nextCursor.trim() ||
        value.pageInfo.nextCursor === request.cursor ||
        value.items.length === 0
      : value.pageInfo.nextCursor !== null)
  )
    throw invalid();
  const seen = new Set<string>();
  const sequences = new Set<number>();
  const admittedTime = (timestamp: unknown) =>
    date(timestamp) &&
    Date.parse(timestamp) >= now - 900000 &&
    Date.parse(timestamp) <= now + 5000 &&
    (!request.start || Date.parse(timestamp) >= Date.parse(request.start)) &&
    (!request.end || Date.parse(timestamp) <= Date.parse(request.end));
  const items = value.items.map(item => {
    if (
      !object(item) ||
      !integer(item.sequence, 9e15, 1) ||
      sequences.has(item.sequence)
    )
      throw invalid();
    sequences.add(item.sequence);
    if (kind === "events") {
      closed(item, [
        "schemaVersion",
        "eventId",
        "sequence",
        "occurredAt",
        "source",
        "kind",
        "state",
      ]);
      if (
        item.schemaVersion !== "kubeorch.agent.event.v1" ||
        !text(item.eventId, 36) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
          item.eventId
        ) ||
        item.eventId === "00000000-0000-0000-0000-000000000000" ||
        !admittedTime(item.occurredAt) ||
        !["ADDED", "MODIFIED", "DELETED", "STATUS"].includes(
          item.kind as string
        ) ||
        !object(item.state)
      )
        throw invalid();
      const itemSource = source(item.source, expected);
      if (itemSource.sessionId !== selected.sessionId) throw invalid();
      closed(
        item.state,
        [
          "phase",
          "ready",
          "reasonCode",
          "desiredReplicas",
          "availableReplicas",
          "observedGeneration",
        ],
        ["phase"]
      );
      if (
        ![
          "Pending",
          "Running",
          "Succeeded",
          "Failed",
          "Unknown",
          "Active",
          "Terminating",
        ].includes(item.state.phase as string) ||
        ("ready" in item.state && typeof item.state.ready !== "boolean") ||
        ("reasonCode" in item.state &&
          ![
            "Ready",
            "NotReady",
            "Completed",
            "Failed",
            "Active",
            "Unknown",
          ].includes(item.state.reasonCode as string))
      )
        throw invalid();
      for (const key of [
        "desiredReplicas",
        "availableReplicas",
        "observedGeneration",
      ])
        if (
          key in item.state &&
          !integer(item.state[key], key === "observedGeneration" ? 9e15 : 1e6)
        )
          throw invalid();
      if (seen.has(item.eventId)) throw invalid();
      seen.add(item.eventId);
    } else {
      closed(item, [
        "sequence",
        "timestamp",
        "level",
        "eventCode",
        "count",
        "durationMs",
        "untrusted",
      ]);
      if (
        !admittedTime(item.timestamp) ||
        !["debug", "info", "warn", "error"].includes(item.level as string) ||
        ![
          "STARTED",
          "READY",
          "RETRY",
          "SUCCEEDED",
          "FAILED",
          "STOPPED",
        ].includes(item.eventCode as string) ||
        !integer(item.count, 1e6) ||
        !integer(item.durationMs, 300000) ||
        item.untrusted !== true
      )
        throw invalid();
      const key = `${item.sequence}:${item.timestamp}`;
      if (seen.has(key)) throw invalid();
      seen.add(key);
    }
    return item as unknown as EvidenceEvent | EvidenceLog;
  });
  if (new TextEncoder().encode(JSON.stringify(value)).length > 64 * 1024)
    throw invalid();
  return {
    source: selected,
    receivedAt: value.receivedAt,
    items,
    pageInfo: value.pageInfo as unknown as EvidencePage["pageInfo"],
  };
}
function identity(workspace: string) {
  const auth = useAuthStore.getState();
  if (
    !auth.isAuthenticated ||
    !auth.token ||
    !auth.user?.id ||
    typeof window === "undefined" ||
    new URLSearchParams(window.location.search).get("workspaceId") !== workspace
  )
    throw invalid();
  return `${workflowSessionIdentity()}:${window.location.pathname}:${window.location.search}`;
}
export async function getAgentEvidence(
  selection: EvidenceSelection,
  kind: EvidenceKind,
  window: { start: string; end: string },
  cursor: string,
  signal: AbortSignal
): Promise<EvidencePage> {
  const captured = identity(selection.workspaceId);
  const response = await api.get(
    `/workspaces/${encodeURIComponent(selection.workspaceId)}/agent-registrations/${encodeURIComponent(selection.registrationId)}/${kind}`,
    {
      signal,
      transformResponse: [(data: unknown) => data],
      params: {
        environmentId: selection.environmentId,
        namespace: selection.namespace,
        resourceId: selection.resourceId,
        start: window.start,
        end: window.end,
        limit: 20,
        ...(cursor ? { cursor } : {}),
      },
    }
  );
  if (signal.aborted || captured !== identity(selection.workspaceId))
    throw invalid();
  return parseAgentEvidence(
    decodeAgentEvidenceJSON(response.data),
    kind,
    selection,
    Date.now(),
    { ...window, limit: 20, cursor }
  );
}
