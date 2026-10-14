import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelImport,
  createImportDraft,
  getImport,
  listImports,
  listImportEnvironments,
  listLegacyImports,
  startImport,
  type WorkspaceImport,
} from "./import";
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
const hash = "a".repeat(64);
const job: WorkspaceImport = {
  id: "import",
  workspaceId: "workspace",
  environmentId: "environment",
  createdBy: "actor",
  namespace: "apps",
  fileName: "compose.yaml",
  sourceSHA256: hash,
  status: "queued",
  stage: "queued",
  revision: 1,
  cancelRequested: false,
  createdAt: "now",
  updatedAt: "now",
};
beforeEach(() => vi.clearAllMocks());
describe("scoped import response verification", () => {
  it.each([
    { hasMore: true, nextCursor: null },
    { hasMore: true, nextCursor: "" },
    { hasMore: false, nextCursor: "unexpected" },
    { hasMore: false },
    { hasMore: "true", nextCursor: "cursor" },
  ])(
    "rejects malformed bounded pagination for jobs and environments",
    async pageInfo => {
      api.get.mockResolvedValue({
        data: { workspaceId: "workspace", items: [], pageInfo },
      });
      await expect(listImports("workspace", "")).rejects.toThrow();
      await expect(listImportEnvironments("workspace", "")).rejects.toThrow();
    }
  );
  it.each([
    { workspaceId: "foreign", import: job },
    { workspaceId: "workspace", import: { ...job, workspaceId: "foreign" } },
    { workspaceId: "workspace", import: { ...job, id: "other" } },
    { workspaceId: "workspace", import: { ...job, sourceSHA256: "invalid" } },
  ])("rejects mismatched or malformed envelopes", async data => {
    api.get.mockResolvedValue({ data });
    await expect(getImport("workspace", "import")).rejects.toThrow();
  });
  it("rejects cross-workspace list items", async () => {
    api.get.mockResolvedValue({
      data: {
        workspaceId: "workspace",
        items: [{ ...job, workspaceId: "foreign" }],
        pageInfo: { hasMore: false, nextCursor: null },
      },
    });
    await expect(listImports("workspace", "")).rejects.toThrow();
  });
  it("rejects a response targeting a different environment or namespace", async () => {
    api.post.mockResolvedValue({
      data: { workspaceId: "workspace", import: job },
    });
    await expect(
      startImport(
        "workspace",
        {
          environmentId: "different",
          namespace: "apps",
          fileName: "compose.yaml",
          fileContent: "services: {}",
        },
        "key"
      )
    ).rejects.toThrow();
  });
  it("rejects an unverified draft join and forwards exact CAS and operation identity", async () => {
    api.post.mockResolvedValue({
      data: {
        workspaceId: "workspace",
        import: { ...job, draftApplicationId: "app" },
        application: {
          id: "app",
          workspaceId: "foreign",
          environmentId: "environment",
          status: "draft",
        },
      },
    });
    await expect(
      createImportDraft(
        "workspace",
        job,
        { name: "App", description: "", analysisDigest: hash },
        "key"
      )
    ).rejects.toThrow();
    expect(api.post.mock.calls[0][2].headers).toEqual({
      "Idempotency-Key": "key",
      "If-Match": "1",
    });
  });
  it("accepts the current archived Application on exact receipt replay without inventing a new draft", async () => {
    api.post.mockResolvedValue({
      data: {
        workspaceId: "workspace",
        import: { ...job, draftApplicationId: "app" },
        application: {
          id: "app",
          workspaceId: "workspace",
          environmentId: "environment",
          status: "archived",
        },
      },
    });
    const result = await createImportDraft(
      "workspace",
      job,
      { name: "App", description: "", analysisDigest: hash },
      "key"
    );
    expect(result.application.status).toBe("archived");
    expect(result.import.draftApplicationId).toBe("app");
  });
  it("cancels using only scoped ID, CAS revision and an idempotency key", async () => {
    api.post.mockResolvedValue({
      data: {
        workspaceId: "workspace",
        import: { ...job, status: "cancelled" },
      },
    });
    await cancelImport("workspace", job, "key");
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/workspace/imports/import/cancel",
      {},
      {
        signal: undefined,
        headers: { "Idempotency-Key": "key", "If-Match": "1" },
      }
    );
  });
  it("rejects malformed original-owner metadata", async () => {
    api.get.mockResolvedValue({
      data: {
        workspaceId: "workspace",
        items: [{ id: "legacy", revision: -1 }],
      },
    });
    await expect(listLegacyImports("workspace")).rejects.toThrow();
  });
  it("accepts original legacy records at revision zero without accepting scoped revision zero", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        workspaceId: "workspace",
        items: [{ id: "legacy", revision: 0, createdAt: "now" }],
      },
    });
    await expect(listLegacyImports("workspace")).resolves.toEqual([
      { id: "legacy", revision: 0, createdAt: "now" },
    ]);
    api.get.mockResolvedValueOnce({
      data: { workspaceId: "workspace", import: { ...job, revision: 0 } },
    });
    await expect(getImport("workspace", "import")).rejects.toThrow();
  });
  it.each(["namespace", "source", "warning", "array"])(
    "rejects unverified analysis %s before review rendering",
    async mismatch => {
      const analysis = {
        digest: hash,
        sourceSHA256: hash,
        namespace: "apps",
        detectedType: "bounded-compose-v1",
        services: [
          {
            name: "web",
            image: "nginx:stable",
            immutableImage: false,
            replicas: 1,
            ports: [],
            dependsOn: [],
          },
        ],
        warnings: ["DRAFT_ONLY_REVIEW_REQUIRED", "IMAGE_CONTENT_NOT_VERIFIED"],
        draftManifests: [
          {
            serviceName: "web",
            kind: "Deployment",
            manifest: { kind: "Deployment" },
          },
        ],
      };
      const invalid =
        mismatch === "namespace"
          ? { ...analysis, namespace: "foreign" }
          : mismatch === "source"
            ? { ...analysis, sourceSHA256: "b".repeat(64) }
            : mismatch === "warning"
              ? { ...analysis, warnings: [...analysis.warnings, "__proto__"] }
              : {
                  ...analysis,
                  services: [{ ...analysis.services[0], ports: null }],
                };
      api.get.mockResolvedValue({
        data: {
          workspaceId: "workspace",
          import: { ...job, status: "completed", analysis: invalid },
        },
      });
      await expect(getImport("workspace", "import")).rejects.toThrow(
        "Import analysis could not be verified."
      );
    }
  );
});
