import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  getAgentEvidence,
  parseAgentEvidence,
  type EvidenceSelection,
} from "./agent-evidence";
const auth = vi.hoisted(() => ({ account: "account-a", epoch: 0 }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: {
    getState: () => ({
      isAuthenticated: true,
      token: "private-test-session",
      user: { id: auth.account },
    }),
  },
}));
vi.mock("@/lib/workflow-identity", () => ({
  workflowSessionIdentity: () => `${auth.account}:${auth.epoch}`,
}));
const selection: EvidenceSelection = {
  workspaceId: "1".repeat(24),
  registrationId: "2".repeat(24),
  environmentId: "3".repeat(24),
  namespace: "apps",
  resourceId: "a".repeat(64),
  resource: {
    version: "v1",
    resource: "pods",
    name: "checkout",
    uid: "current-pod-uid",
  },
};
const source = { ...selection, sessionId: "4".repeat(24) };
function page(kind: "events" | "logs" = "events") {
  const now = new Date().toISOString();
  return {
    schemaVersion: `kubeorch.agent.${kind}-page.v1`,
    source: structuredClone(source),
    receivedAt: now,
    stale: false,
    ...(kind === "logs" ? { dataPolicy: "kubeorch.workload-log.v1" } : {}),
    items:
      kind === "events"
        ? [
            {
              schemaVersion: "kubeorch.agent.event.v1",
              eventId: "11111111-2222-4333-8444-555555555555",
              sequence: 1,
              occurredAt: now,
              source: structuredClone(source),
              kind: "STATUS",
              state: { phase: "Running", ready: true, reasonCode: "Ready" },
            },
          ]
        : [
            {
              sequence: 1,
              timestamp: now,
              level: "info",
              eventCode: "READY",
              count: 2,
              durationMs: 10,
              untrusted: true,
            },
          ],
    pageInfo: { nextCursor: null, hasMore: false },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  auth.account = "account-a";
  auth.epoch = 0;
  window.history.replaceState(
    {},
    "",
    `/dashboard/inventory?workspaceId=${selection.workspaceId}`
  );
});
describe("positive current Agent evidence admission", () => {
  it("accepts matching positive state and structured log facts", () => {
    expect(parseAgentEvidence(page(), "events", selection).items).toHaveLength(
      1
    );
    expect(
      parseAgentEvidence(page("logs"), "logs", selection).items
    ).toHaveLength(1);
  });
  it.each(["workspaceId", "environmentId", "namespace", "resourceId"])(
    "rejects a foreign %s without disclosing items",
    key => {
      const value = page();
      (value.source as unknown as Record<string, unknown>)[key] = "foreign";
      expect(() => parseAgentEvidence(value, "events", selection)).toThrow();
    }
  );
  it("rejects a recreated UID and an old item session", () => {
    const value = page();
    value.source.resource.uid = "replacement-pod-uid";
    expect(() => parseAgentEvidence(value, "events", selection)).toThrow();
    const old = page();
    (old.items[0] as { source: typeof source }).source.sessionId = "5".repeat(
      24
    );
    expect(() => parseAgentEvidence(old, "events", selection)).toThrow();
  });
  it("refuses raw text, unknown state, incorrect policy and untrusted=false", () => {
    const raw = page("logs");
    Object.assign(raw.items[0], { line: "PRIVATE_EVENT_PASSWORD" });
    expect(() => parseAgentEvidence(raw, "logs", selection)).toThrow();
    const state = page();
    Object.assign(state.items[0], { message: "PRIVATE_EVENT_PASSWORD" });
    expect(() => parseAgentEvidence(state, "events", selection)).toThrow();
    const policy = page("logs");
    policy.dataPolicy = "raw-text";
    expect(() => parseAgentEvidence(policy, "logs", selection)).toThrow();
    const trust = page("logs");
    Object.assign(trust.items[0], { untrusted: false });
    expect(() => parseAgentEvidence(trust, "logs", selection)).toThrow();
  });
  it("rejects stale timestamps, invalid dates, oversized pages and malformed cursors", () => {
    const stale = page();
    stale.receivedAt = new Date(Date.now() - 121000).toISOString();
    expect(() => parseAgentEvidence(stale, "events", selection)).toThrow();
    const invalid = page();
    invalid.receivedAt = "+010000-01-01T00:00:00Z";
    expect(() => parseAgentEvidence(invalid, "events", selection)).toThrow();
    const many = page();
    many.items = Array.from({ length: 51 }, () => many.items[0]);
    expect(() => parseAgentEvidence(many, "events", selection)).toThrow();
    const cursor = page();
    Object.assign(cursor.pageInfo, { hasMore: true, nextCursor: null });
    expect(() => parseAgentEvidence(cursor, "events", selection)).toThrow();
  });
  it("aborts actual transport and rejects a delayed reply after URL or auth epoch changes", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(api.get).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }) as ReturnType<typeof api.get>
    );
    const controller = new AbortController();
    const end = new Date().toISOString();
    const request = getAgentEvidence(
      selection,
      "events",
      { start: new Date(Date.now() - 300000).toISOString(), end },
      "",
      controller.signal
    );
    expect(api.get).toHaveBeenCalledWith(
      expect.stringContaining(selection.registrationId),
      expect.objectContaining({
        signal: controller.signal,
        params: expect.objectContaining({
          resourceId: selection.resourceId,
          limit: 20,
        }),
      })
    );
    auth.epoch++;
    finish({ data: page() });
    await expect(request).rejects.toThrow();
    vi.mocked(api.get).mockResolvedValueOnce({ data: page() });
    controller.abort();
    await expect(
      getAgentEvidence(
        selection,
        "events",
        { start: end, end },
        "",
        controller.signal
      )
    ).rejects.toThrow();
  });
  it("rejects impossible, stale, future and out-of-window item timestamps", () => {
    for (const timestamp of [
      "2026-02-31T00:00:00Z",
      new Date(Date.now() - 900001).toISOString(),
      new Date(Date.now() + 6000).toISOString(),
    ]) {
      const value = page();
      Object.assign(value.items[0], { occurredAt: timestamp });
      expect(() => parseAgentEvidence(value, "events", selection)).toThrow();
    }
    const value = page();
    expect(() =>
      parseAgentEvidence(value, "events", selection, Date.now(), {
        end: new Date(Date.now() - 10000).toISOString(),
      })
    ).toThrow();
  });
  it("rejects null Pod groups, Job logs, repeated sequences and over-limit pages", () => {
    const nullGroup = page();
    Object.assign(nullGroup.source.resource, { group: null });
    expect(() => parseAgentEvidence(nullGroup, "events", selection)).toThrow();
    const jobs = page("logs");
    Object.assign(jobs.source.resource, { group: "batch", resource: "jobs" });
    expect(() =>
      parseAgentEvidence(jobs, "logs", {
        ...selection,
        resource: jobs.source.resource,
      })
    ).toThrow();
    const duplicate = page();
    duplicate.items.push({
      ...duplicate.items[0],
      eventId: "22222222-2222-4333-8444-555555555555",
    });
    expect(() => parseAgentEvidence(duplicate, "events", selection)).toThrow();
    const large = page();
    Object.assign(large.items[0], { sequence: 9000000000000001 });
    expect(() => parseAgentEvidence(large, "events", selection)).toThrow();
    expect(() =>
      parseAgentEvidence(page(), "events", selection, Date.now(), { limit: 0 })
    ).toThrow();
  });
  it("checks raw byte bounds and duplicate keys before admitting an actual reply", async () => {
    const end = new Date(Date.now() + 1000).toISOString();
    const request = () =>
      getAgentEvidence(
        selection,
        "events",
        { start: new Date(Date.now() - 300000).toISOString(), end },
        "",
        new AbortController().signal
      );
    vi.mocked(api.get).mockResolvedValueOnce({ data: JSON.stringify(page()) });
    expect((await request()).items).toHaveLength(1);
    vi.mocked(api.get).mockResolvedValueOnce({
      data: JSON.stringify(page()).replace(
        '"stale":false',
        '"stale":true,"stale":false'
      ),
    });
    await expect(request()).rejects.toThrow();
    vi.mocked(api.get).mockResolvedValueOnce({ data: " ".repeat(65537) });
    await expect(request()).rejects.toThrow();
  });
});
