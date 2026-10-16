import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/AuthStore";
import {
  listAlertRules,
  listAlertEvents,
  createAlertRule,
  updateAlertRule,
  archiveAlertRule,
  changeAlertEvent,
  listAlertChannels,
  type WorkspaceAlertRule,
  type WorkspaceAlertEvent,
} from "./workspace-alerts";

const transport = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  default: { ...transport, delete: transport.remove },
}));
const timestamp = "2026-10-14T12:00:00Z";
const rule: WorkspaceAlertRule = {
  id: "rule-1",
  workspaceId: "workspace-1",
  environmentId: "env-1",
  registrationId: "registration-1",
  namespace: "apps",
  condition: "pod_failed",
  name: "Failed pods",
  description: "",
  severity: "warning",
  enabled: true,
  channels: [],
  revision: 2,
  createdBy: "creator-1",
  createdAt: timestamp,
  updatedAt: timestamp,
  evaluationStatus: "not_firing",
};
const event: WorkspaceAlertEvent = {
  id: "event-1",
  workspaceId: "workspace-1",
  environmentId: "env-1",
  registrationId: "registration-1",
  namespace: "apps",
  condition: "job_failed",
  ruleId: "rule-1",
  ruleRevision: 2,
  createdBy: "creator-1",
  ruleName: "Failed jobs",
  severity: "warning",
  objectUid: "job-uid",
  objectName: "failed-job",
  groupVersion: "batch/v1",
  resource: "jobs",
  failedCount: 1,
  observedAt: timestamp,
  receivedAt: timestamp,
  firedAt: timestamp,
  status: "firing",
  revision: 1,
  deliveries: [],
};
const envelope = (items: unknown[]) => ({
  data: {
    workspaceId: "workspace-1",
    items,
    pageInfo: { hasMore: false, nextCursor: null },
  },
});
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(
    {},
    "",
    "/dashboard/monitoring/alerts?workspaceId=workspace-1"
  );
  useAuthStore.getState().setAuthDetails("session", {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
  });
});
describe("workspace alert transport boundary", () => {
  it("accepts only the evaluator's finite observation status and rejects overall-health claims", async () => {
    transport.get.mockResolvedValueOnce(envelope([rule]));
    expect(
      (await listAlertRules("workspace-1", {})).items[0].evaluationStatus
    ).toBe("not_firing");
    transport.get.mockResolvedValueOnce(
      envelope([{ ...rule, evaluationStatus: "healthy" }])
    );
    await expect(listAlertRules("workspace-1", {})).rejects.toThrow(
      /current workspace/
    );
  });
  it("requires source evidence for job and pod occurrences", async () => {
    transport.get.mockResolvedValueOnce(envelope([event]));
    expect(
      (await listAlertEvents("workspace-1", {})).items[0].failedCount
    ).toBe(1);
    for (const invalid of [
      { ...event, failedCount: 0 },
      { ...event, resource: "pods" },
      { ...event, objectUid: "" },
      {
        ...event,
        condition: "pod_failed",
        groupVersion: "v1",
        resource: "pods",
        phase: "Running",
      },
    ]) {
      transport.get.mockResolvedValueOnce(envelope([invalid]));
      await expect(listAlertEvents("workspace-1", {})).rejects.toThrow(
        /evidence/
      );
    }
  });
  it("accepts Kubernetes DNS subdomain object names beyond generic identifier lengths", async () => {
    const objectName = Array.from({ length: 3 }, () => "a".repeat(63)).join(
      "."
    );
    transport.get.mockResolvedValueOnce(envelope([{ ...event, objectName }]));
    expect((await listAlertEvents("workspace-1", {})).items[0].objectName).toBe(
      objectName
    );
    transport.get.mockResolvedValueOnce(
      envelope([{ ...event, objectName: "a".repeat(254) }])
    );
    await expect(listAlertEvents("workspace-1", {})).rejects.toThrow(
      /evidence/
    );
  });
  it("rejects cross-workspace envelopes and source filters independently", async () => {
    transport.get.mockResolvedValueOnce({
      data: { ...envelope([rule]).data, workspaceId: "workspace-2" },
    });
    await expect(listAlertRules("workspace-1", {})).rejects.toThrow(/verified/);
    transport.get.mockResolvedValueOnce(envelope([rule]));
    await expect(
      listAlertRules("workspace-1", { environmentId: "env-2" })
    ).rejects.toThrow(/selected environment/);
  });
  it("passes exact source filters and cancellation to the scoped collection", async () => {
    transport.get.mockResolvedValue(envelope([]));
    const controller = new AbortController();
    await listAlertEvents(
      "workspace-1",
      { environmentId: "env-1", namespace: "apps", cursor: "opaque-next" },
      controller.signal
    );
    expect(transport.get).toHaveBeenCalledWith(
      "/workspaces/workspace-1/alerts/events",
      {
        signal: controller.signal,
        params: {
          limit: 25,
          environmentId: "env-1",
          namespace: "apps",
          cursor: "opaque-next",
        },
      }
    );
  });
  it("keeps mutation idempotency and If-Match headers bound to the reviewed version", async () => {
    transport.put.mockResolvedValue({
      data: { workspaceId: "workspace-1", rule: { ...rule, revision: 3 } },
    });
    const metadata = {
      name: rule.name,
      description: rule.description,
      severity: rule.severity,
      enabled: rule.enabled,
      channels: rule.channels,
    };
    const controller = new AbortController();
    await updateAlertRule(
      "workspace-1",
      rule,
      metadata,
      "stable-operation",
      controller.signal
    );
    expect(transport.put).toHaveBeenCalledWith(
      "/workspaces/workspace-1/alerts/rules/rule-1",
      metadata,
      {
        signal: controller.signal,
        headers: { "Idempotency-Key": "stable-operation", "If-Match": "2" },
      }
    );
  });
  it("rejects a mutated immutable source even when the rule ID matches", async () => {
    transport.put.mockResolvedValue({
      data: {
        workspaceId: "workspace-1",
        rule: { ...rule, registrationId: "other-source" },
      },
    });
    await expect(
      updateAlertRule("workspace-1", rule, rule, "stable-operation")
    ).rejects.toThrow(/immutable alert source/);
  });
  it("rejects mutation responses attributed to an unrelated row", async () => {
    transport.remove.mockResolvedValue({
      data: { workspaceId: "workspace-1", rule: { ...rule, id: "rule-2" } },
    });
    await expect(
      archiveAlertRule("workspace-1", rule, "stable-operation")
    ).rejects.toThrow(/workspace and rule/);
    transport.post.mockResolvedValue({
      data: { workspaceId: "workspace-1", event: { ...event, id: "event-2" } },
    });
    await expect(
      changeAlertEvent("workspace-1", event, "acknowledge", "stable-operation")
    ).rejects.toThrow(/verified/);
  });
  it("reads the new bounded destination collection and refuses an oversized page", async () => {
    const channels = Array.from({ length: 50 }, (_, index) => ({
      id: `channel-${index}`,
      workspaceId: "workspace-1",
      schemaVersion: 2,
      name: `Channel ${index}`,
      type: "webhook",
      revision: 1,
      enabled: true,
      credentialsConfigured: true,
      requiresCredentialReplacement: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    transport.get.mockResolvedValueOnce({
      data: { channels, pageInfo: { hasMore: false, nextCursor: null } },
    });
    expect(await listAlertChannels("workspace-1")).toHaveLength(50);
    expect(transport.get).toHaveBeenCalledWith(
      "/workspaces/workspace-1/notification-destinations",
      expect.anything()
    );
    transport.get.mockResolvedValueOnce({
      data: {
        channels: [...channels, { ...channels[0], id: "channel-51" }],
        pageInfo: { hasMore: false, nextCursor: null },
      },
    });
    await expect(listAlertChannels("workspace-1")).rejects.toThrow(/verified/);
  });
  it("refuses a create reply assigned to a different namespace", async () => {
    transport.post.mockResolvedValue({
      data: {
        workspaceId: "workspace-1",
        rule: { ...rule, namespace: "other" },
      },
    });
    await expect(
      createAlertRule("workspace-1", rule, "stable-operation")
    ).rejects.toThrow(/selected environment/);
  });
});
