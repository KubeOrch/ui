import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  listDirectClusters,
  readDirectInventory,
  createDirectCluster,
  rotateDirectCluster,
  archiveLegacyDirect,
  type DirectCluster,
} from "./direct-clusters";

const state = vi.hoisted(() => ({ identity: "account:1" }));
vi.mock("@/lib/workflow-identity", () => ({
  workflowSessionIdentity: () => state.identity,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
const workspace = "a".repeat(24);
const source: DirectCluster = {
  id: "b".repeat(24),
  workspaceId: workspace,
  environmentId: "c".repeat(24),
  namespace: "apps",
  name: "Local cluster",
  origin: "https://127.0.0.1:6443",
  revision: 2,
  status: "active",
  credentialsConfigured: true,
  createdAt: "2026-10-14T00:00:00Z",
  updatedAt: "2026-10-14T00:00:00Z",
};
const signal = () => new AbortController().signal;
const resource = {
  id: "r".repeat(64),
  uid: "pod-uid",
  name: "checkout",
  namespace: "apps",
  groupVersion: "v1",
  resource: "pods",
  observedAt: source.createdAt,
  fields: { phase: "Failed" },
};
const inventory = (changes = {}) => ({
  cluster: source,
  observedAt: source.createdAt,
  items: [resource],
  ...changes,
});
beforeEach(() => {
  vi.clearAllMocks();
  state.identity = "account:1";
  window.history.replaceState(
    {},
    "",
    `/dashboard/direct-clusters?workspaceId=${workspace}`
  );
});

describe("direct connection boundary", () => {
  it("returns only public metadata and rejects foreign workspace data", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        items: [{ ...source, credentials: { token: "must-never-render" } }],
        pageInfo: { hasMore: false },
      },
    });
    const value = await listDirectClusters(workspace, signal());
    expect(JSON.stringify(value)).not.toContain("must-never-render");
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        items: [{ ...source, workspaceId: "d".repeat(24) }],
        pageInfo: { hasMore: false },
      },
    });
    await expect(listDirectClusters(workspace, signal())).rejects.toThrow(
      /scope/
    );
  });
  it.each([
    { revision: 513 },
    { credentialsConfigured: false },
    { revokedAt: source.updatedAt },
    {
      status: "revoked",
      credentialsConfigured: true,
      revokedAt: source.updatedAt,
    },
    { status: "revoked", credentialsConfigured: false },
    { updatedAt: "2025-01-01T00:00:00Z" },
  ])(
    "rejects impossible active/revoked metadata and revision/date bounds",
    async changes => {
      vi.mocked(api.get).mockResolvedValueOnce({
        data: {
          items: [{ ...source, ...changes }],
          pageInfo: { hasMore: false },
        },
      });
      await expect(listDirectClusters(workspace, signal())).rejects.toThrow(
        /scope/
      );
    }
  );
  it.each([
    { items: [{ ...resource, namespace: "private" }] },
    { items: [{ ...resource, resource: "secrets" }] },
    { items: [{ ...resource, fields: { phase: "Anything" } }] },
    { items: [{ ...resource, fields: { token: "secret" } }] },
    {
      items: [
        {
          ...resource,
          resource: "services",
          fields: { clusterIP: "10.0.0.1" },
        },
      ],
    },
    { cluster: { ...source, revision: 3 } },
    {
      items: Array.from({ length: 129 }, (_, index) => ({
        ...resource,
        id: `r-${index}`,
      })),
    },
  ])(
    "rejects a whole inventory on wrong namespace/kind/facts/revision or overflow",
    async changes => {
      vi.mocked(api.get).mockResolvedValueOnce({ data: inventory(changes) });
      await expect(
        readDirectInventory(workspace, source, signal())
      ).rejects.toThrow();
    }
  );
  it("copies positive facts while omitting raw labels, annotations and specs", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: inventory({
        items: [
          {
            ...resource,
            labels: { credential: "secret" },
            annotations: { value: "secret" },
            spec: { command: "secret" },
          },
        ],
      }),
    });
    const value = await readDirectInventory(workspace, source, signal());
    expect(value.items[0].fields).toEqual({ phase: "Failed" });
    expect(JSON.stringify(value)).not.toContain("secret");
  });
  it("keeps the exact mutation key/revision and write-only credential shape", async () => {
    const credentials = { token: "fixture-token", caData: "fixture-CA" };
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { ...source, revision: 3 },
    });
    await rotateDirectCluster(
      workspace,
      source,
      credentials,
      "stable-key",
      signal()
    );
    expect(api.post).toHaveBeenCalledWith(
      `/workspaces/${workspace}/direct-clusters/${source.id}/rotate`,
      { credentials },
      expect.objectContaining({
        headers: { "Idempotency-Key": "stable-key", "If-Match": "2" },
      })
    );
    vi.mocked(api.post).mockResolvedValueOnce({ data: source });
    await createDirectCluster(
      workspace,
      {
        environmentId: source.environmentId,
        namespace: source.namespace,
        name: source.name,
        origin: source.origin,
        credentials,
      },
      "replacement-key",
      signal(),
      {
        id: source.id,
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
        revision: 0,
      }
    );
    expect(api.post).toHaveBeenLastCalledWith(
      `/workspaces/${workspace}/direct-clusters/legacy/clusters/${source.id}/migrate`,
      expect.anything(),
      expect.objectContaining({
        headers: { "Idempotency-Key": "replacement-key", "If-Match": "0" },
      })
    );
  });
  it("checks archive receipt identity and fences late results across same-account logout/login", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        id: "d".repeat(24),
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
        revision: 1,
        archivedAt: source.updatedAt,
      },
    });
    await expect(
      archiveLegacyDirect(
        workspace,
        "resources",
        {
          id: source.id,
          createdAt: source.createdAt,
          updatedAt: source.updatedAt,
          revision: 0,
        },
        "archive-key",
        signal()
      )
    ).rejects.toThrow(/receipt/);
    let finish!: (value: unknown) => void;
    vi.mocked(api.get).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const pending = listDirectClusters(workspace, signal());
    state.identity = "account:3";
    finish({ data: { items: [source], pageInfo: { hasMore: false } } });
    await expect(pending).rejects.toThrow(/context changed/);
  });
});
