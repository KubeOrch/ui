import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  archiveLegacyInbox,
  changeInboxFollow,
  inboxHistoryLink,
  inboxMessage,
  listInbox,
  listInboxFollows,
  listLegacyInbox,
  pauseInbox,
  readInboxItem,
  readInboxSnapshot,
  type InboxItem,
} from "./workspace-inbox";

const transport = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: transport }));
const date = "2026-10-14T12:00:00Z";
const item: InboxItem = {
  id: "event-1",
  workspaceId: "workspace-1",
  environmentId: "env-1",
  registrationId: "source-1",
  ruleId: "rule-1",
  namespace: "apps",
  condition: "pod_failed",
  severity: "warning",
  objectUid: "pod-uid",
  objectName: "failed-pod",
  groupVersion: "v1",
  resource: "pods",
  phase: "Failed",
  observedAt: date,
  receivedAt: date,
  createdAt: date,
  read: false,
};
const envelope = (items: unknown[] = [item]) => ({
  data: {
    workspaceId: "workspace-1",
    recipientId: "user-1",
    stateRevision: 3,
    items,
    pageInfo: { hasMore: false, nextCursor: null },
    total: items.length,
    unreadCount: items.length,
    markAllToken: "signed-snapshot",
  },
});
const summary = (extra: object = {}) => ({
  data: {
    workspaceId: "workspace-1",
    recipientId: "user-1",
    stateRevision: 4,
    paused: false,
    ...extra,
  },
});
beforeEach(() => vi.resetAllMocks());

describe("personal workspace inbox transport boundary", () => {
  it("requires the exact workspace, recipient and selected environment/namespace", async () => {
    transport.get.mockResolvedValueOnce(envelope());
    await expect(
      listInbox("workspace-1", "user-1", {
        environmentId: "env-1",
        namespace: "apps",
      })
    ).resolves.toMatchObject({ unreadCount: 1 });
    expect(transport.get.mock.calls[0][0]).toBe(
      "/workspaces/workspace-1/inbox/items"
    );
    expect(transport.get.mock.calls[0][1].params).toEqual({
      limit: 25,
      environmentId: "env-1",
      namespace: "apps",
    });
    for (const changed of [
      { workspaceId: "workspace-2" },
      { recipientId: "user-2" },
    ]) {
      transport.get.mockResolvedValueOnce({
        data: { ...envelope().data, ...changed },
      });
      await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
        /workspace and recipient/
      );
    }
    transport.get.mockResolvedValueOnce(envelope());
    await expect(
      listInbox("workspace-1", "user-1", { namespace: "other" })
    ).rejects.toThrow(/selected scope/);
    transport.get.mockResolvedValueOnce(
      envelope([{ ...item, workspaceId: "workspace-2" }])
    );
    await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
      /evidence/
    );
  });
  it.each([
    { phase: "Running" },
    { objectUid: "" },
    { objectName: "unsafe\nname" },
    { objectName: "a".repeat(254) },
    { namespace: "apps/other" },
    { condition: "workflow_deployed" },
    { groupVersion: "batch/v1" },
    { failedCount: 1 },
    { link: "https://untrusted.example" },
    { message: "raw log secret" },
    { title: "custom title" },
    { createdAt: "invalid" },
    { observedAt: "2026-10-14T12:00:01Z" },
    { read: "false" },
  ])("rejects unsupported or raw failure evidence %j", async change => {
    transport.get.mockResolvedValueOnce(envelope([{ ...item, ...change }]));
    await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
      /evidence|count/
    );
  });
  it("renders only finite Job failed-count evidence and supports long Kubernetes names", async () => {
    const job = {
      ...item,
      condition: "job_failed",
      phase: undefined,
      groupVersion: "batch/v1",
      resource: "jobs",
      failedCount: 2,
      objectName: Array.from({ length: 3 }, () => "a".repeat(63)).join("."),
    };
    transport.get.mockResolvedValueOnce(envelope([job]));
    const data = await listInbox("workspace-1", "user-1", {});
    expect(inboxMessage(data.items[0])).toContain("2 failed executions");
    for (const failedCount of [
      0,
      -1,
      0.5,
      2147483648,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      transport.get.mockResolvedValueOnce(envelope([{ ...job, failedCount }]));
      await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
        /evidence/
      );
    }
  });
  it.each([
    {
      items: Array.from({ length: 26 }, (_, i) => ({
        ...item,
        id: `event-${i}`,
      })),
      total: 26,
      unreadCount: 26,
    },
    { items: [item, item], total: 2, unreadCount: 2 },
    { total: 4097 },
    { unreadCount: -1 },
    { unreadCount: 0 },
    { stateRevision: 513 },
    { markAllToken: "x".repeat(1025) },
    { pageInfo: { hasMore: true, nextCursor: null } },
  ])("refuses unbounded or inconsistent snapshots %j", async changed => {
    transport.get.mockResolvedValueOnce({
      data: { ...envelope().data, ...changed },
    });
    await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
      /snapshot|pagination/
    );
  });
  it("keeps following preferences and their limits finite and recipient scoped", async () => {
    const data = {
      workspaceId: "workspace-1",
      recipientId: "user-1",
      stateRevision: 3,
      paused: false,
      follows: [
        {
          ruleId: "rule-1",
          environmentId: "env-1",
          registrationId: "source-1",
          namespace: "apps",
          condition: "pod_failed",
          enabled: true,
          startedAt: date,
        },
      ],
      limits: {
        follows: 32,
        readEvents: 4096,
        mutationReceipts: 512,
        usedMutationReceipts: 3,
      },
    };
    transport.get.mockResolvedValueOnce({ data });
    expect(
      (await listInboxFollows("workspace-1", "user-1")).follows[0].startedAt
    ).toBe(date);
    transport.get.mockResolvedValueOnce({
      data: { ...data, recipientId: "user-2" },
    });
    await expect(listInboxFollows("workspace-1", "user-1")).rejects.toThrow(
      /recipient/
    );
    transport.get.mockResolvedValueOnce({
      data: { ...data, limits: { ...data.limits, usedMutationReceipts: 513 } },
    });
    await expect(listInboxFollows("workspace-1", "user-1")).rejects.toThrow(
      /follows/
    );
  });
  it("uses exact personal revision, immutable operation key and server snapshot without legacy routes", async () => {
    const controller = new AbortController();
    transport.put.mockResolvedValueOnce(summary());
    await changeInboxFollow(
      "workspace-1",
      "user-1",
      "rule-1",
      true,
      3,
      "operation-key",
      controller.signal
    );
    expect(transport.put).toHaveBeenCalledWith(
      "/workspaces/workspace-1/inbox/follows/rule-1",
      { enabled: true },
      {
        signal: controller.signal,
        headers: { "If-Match": '"3"', "Idempotency-Key": "operation-key" },
      }
    );
    transport.post.mockResolvedValueOnce(summary());
    await readInboxSnapshot(
      "workspace-1",
      "user-1",
      "signed-snapshot",
      3,
      "read-key"
    );
    expect(transport.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-1/inbox/mark-all-read"
    );
    expect(transport.post.mock.calls[0][1]).toEqual({
      snapshot: "signed-snapshot",
    });
    transport.post.mockResolvedValueOnce(summary({ recipientId: "user-2" }));
    await expect(
      readInboxItem("workspace-1", "user-1", "event-1", 3, "key")
    ).rejects.toThrow(/recipient/);
    transport.post.mockResolvedValueOnce(summary({ stateRevision: 3 }));
    await expect(
      readInboxItem("workspace-1", "user-1", "event-1", 3, "key")
    ).rejects.toThrow(/operation/);
    transport.post.mockResolvedValueOnce(summary());
    await expect(pauseInbox("workspace-1", "user-1", 3, "key")).rejects.toThrow(
      /pause/
    );
  });
  it("accepts original-owner legacy metadata only and never follows an arbitrary legacy link", async () => {
    const legacy = {
      id: "legacy-1",
      createdAt: date,
      updatedAt: date,
      read: false,
      revision: 0,
    };
    const page = {
      workspaceId: "workspace-1",
      recipientId: "user-1",
      items: [legacy],
      pageInfo: { hasMore: false, nextCursor: null },
    };
    transport.get.mockResolvedValueOnce({ data: page });
    expect(
      (await listLegacyInbox("workspace-1", "user-1", "")).items[0].id
    ).toBe("legacy-1");
    for (const raw of [
      { title: "old title" },
      { message: "secret" },
      { link: "/dashboard/workflow/foreign" },
      { refId: "foreign" },
    ]) {
      transport.get.mockResolvedValueOnce({
        data: { ...page, items: [{ ...legacy, ...raw }] },
      });
      await expect(
        listLegacyInbox("workspace-1", "user-1", "")
      ).rejects.toThrow(/metadata/);
    }
    transport.post.mockResolvedValueOnce({
      data: {
        workspaceId: "workspace-1",
        recipientId: "user-1",
        legacy: { ...legacy, revision: 1, archivedAt: date },
      },
    });
    expect(
      (await archiveLegacyInbox("workspace-1", "user-1", legacy, "archive-key"))
        .archivedAt
    ).toBe(date);
    expect(inboxHistoryLink(item)).toBe(
      "/dashboard/monitoring/alerts?workspaceId=workspace-1&environmentId=env-1&namespace=apps&view=events"
    );
  });
  it("requires a bounded cursor and exact legacy archive completion evidence", async () => {
    transport.get.mockResolvedValueOnce({
      data: {
        ...envelope().data,
        pageInfo: { hasMore: true, nextCursor: "x".repeat(1025) },
      },
    });
    await expect(listInbox("workspace-1", "user-1", {})).rejects.toThrow(
      /pagination/
    );
    const legacy = {
      id: "legacy-1",
      createdAt: date,
      updatedAt: date,
      read: false,
      revision: 0,
    };
    transport.get.mockResolvedValueOnce({
      data: {
        workspaceId: "workspace-1",
        recipientId: "user-1",
        items: [{ ...legacy, revision: 2 }],
        pageInfo: { hasMore: false, nextCursor: null },
      },
    });
    await expect(listLegacyInbox("workspace-1", "user-1", "")).rejects.toThrow(
      /metadata/
    );
    for (const changed of [
      { revision: 0, archivedAt: date },
      { revision: 1 },
      { id: "legacy-2", revision: 1, archivedAt: date },
    ]) {
      transport.post.mockResolvedValueOnce({
        data: {
          workspaceId: "workspace-1",
          recipientId: "user-1",
          legacy: { ...legacy, ...changed },
        },
      });
      await expect(
        archiveLegacyInbox("workspace-1", "user-1", legacy, "archive-key")
      ).rejects.toThrow(/archive/);
    }
  });
});
