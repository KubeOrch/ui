import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  workspaceExtensionService,
  type WorkspaceExtension,
  type LegacyExtension,
} from "../workspace-extensions";
import { getAvailableTemplates } from "../templates";
import { useAuthStore } from "@/stores/AuthStore";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
const extension = {
  id: "kubevirt",
  revision: 0,
  enabled: false,
} as WorkspaceExtension;
const legacy = {
  id: "original-record",
  pluginId: "kubevirt",
  userId: "owner",
  status: "enabled",
  revision: 0,
} as LegacyExtension;
const user = { id: "owner", name: "Owner", email: "owner@example.test" };
beforeEach(() => {
  vi.resetAllMocks();
  useAuthStore.getState().setAuthDetails("session", user);
});

describe("workspace Extension service contracts", () => {
  it("encodes explicit workspace and stable plugin IDs and sends exact CAS/idempotency metadata", async () => {
    vi.mocked(api.put).mockResolvedValue({
      data: {
        workspaceId: "tenant/a",
        extension: { ...extension, enabled: true, revision: 1 },
      },
    });
    const signal = new AbortController().signal;
    const result = await workspaceExtensionService.setEnabled(
      "tenant/a",
      extension,
      true,
      "replay-key",
      signal
    );
    expect(result.revision).toBe(1);
    expect(api.put).toHaveBeenCalledWith(
      "/workspaces/tenant%2Fa/extensions/kubevirt",
      { enabled: true },
      { signal, headers: { "If-Match": "0", "Idempotency-Key": "replay-key" } }
    );
  });
  it("rejects wrong workspace, wrong plugin and invalid revision mutation responses", async () => {
    for (const data of [
      { workspaceId: "other", extension },
      { workspaceId: "tenant", extension: { ...extension, id: "other" } },
      { workspaceId: "tenant", extension: { ...extension, revision: -1 } },
    ]) {
      vi.mocked(api.put).mockResolvedValueOnce({ data });
      await expect(
        workspaceExtensionService.setEnabled("tenant", extension, true, "key")
      ).rejects.toThrow();
    }
  });
  it("requires parent scope and valid revisions for catalogs", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { workspaceId: "other", extensions: [extension] },
    });
    await expect(workspaceExtensionService.list("tenant")).rejects.toThrow(
      "scope mismatch"
    );
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        workspaceId: "tenant",
        extensions: [{ ...extension, revision: undefined }],
      },
    });
    await expect(workspaceExtensionService.list("tenant")).rejects.toThrow(
      "Invalid extension catalog"
    );
  });
  it("lists only original-user legacy rows and migrates the original ID and revision", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { workspaceId: "tenant", extensions: [legacy] },
    });
    await expect(
      workspaceExtensionService.listLegacy("tenant", "owner")
    ).resolves.toEqual([legacy]);
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        workspaceId: "tenant",
        extensions: [{ ...legacy, userId: "other" }],
      },
    });
    await expect(
      workspaceExtensionService.listLegacy("tenant", "owner")
    ).rejects.toThrow("ownership mismatch");
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        workspaceId: "tenant",
        extension: { ...extension, enabled: true, revision: 1 },
      },
    });
    await workspaceExtensionService.migrate("tenant", legacy, "migration-key");
    expect(api.post).toHaveBeenCalledWith(
      "/workspaces/tenant/extensions/migrate",
      { legacyId: legacy.id, pluginId: legacy.pluginId },
      {
        signal: undefined,
        headers: { "If-Match": "0", "Idempotency-Key": "migration-key" },
      }
    );
  });
  it("rejects late responses across logout/login into the same account", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(api.get).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const pending = workspaceExtensionService.list("tenant");
    useAuthStore.getState().removeAuthDetails();
    useAuthStore.getState().setAuthDetails("new-login", user);
    finish({ data: { workspaceId: "tenant", extensions: [extension] } });
    await expect(pending).rejects.toThrow("Session changed");
  });
  it("accepts automatic same-account JWT refresh", async () => {
    vi.mocked(api.get).mockImplementationOnce(async () => {
      useAuthStore.getState().setAuthDetails("refreshed-token", user);
      return { data: { workspaceId: "tenant", extensions: [extension] } };
    });
    await expect(workspaceExtensionService.list("tenant")).resolves.toEqual([
      extension,
    ]);
  });
  it("uses explicit workspace template enrichment and requires matching scope", async () => {
    const signal = new AbortController().signal;
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        workspaceId: "tenant/a",
        templates: [{ id: "node", isPlugin: true }],
      },
    });
    await getAvailableTemplates("tenant/a", signal);
    expect(api.get).toHaveBeenCalledWith("/workspaces/tenant%2Fa/templates", {
      signal,
    });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { workspaceId: "other", templates: [] },
    });
    await expect(getAvailableTemplates("tenant/a")).rejects.toThrow(
      "scope mismatch"
    );
  });
  it("keeps the Community catalog builtin-only and never uses an auto-selected workspace", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { templates: [{ id: "deployment" }] },
    });
    await getAvailableTemplates();
    expect(api.get).toHaveBeenCalledWith("/templates", { signal: undefined });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { templates: [{ id: "personal-plugin", isPlugin: true }] },
    });
    await expect(getAvailableTemplates()).rejects.toThrow("explicit workspace");
  });
});
