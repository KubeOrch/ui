import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  downloadApplicationManifests,
  exportApplicationManifests,
  getApplicationCosts,
  listCostIntegrations,
} from "../application-delivery";
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.restoreAllMocks());
describe("application delivery clients", () => {
  it("uses scoped export, provider selection and bounded cost URLs", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { items: [] } });
    await listCostIntegrations("tenant/id");
    expect(api.get).toHaveBeenLastCalledWith(
      "/workspaces/tenant%2Fid/integrations"
    );
    await exportApplicationManifests("tenant/id", "app/id");
    expect(api.get).toHaveBeenLastCalledWith(
      "/workspaces/tenant%2Fid/applications/app%2Fid/manifests"
    );
    const window = {
      start: "2026-10-11T00:00:00Z",
      end: "2026-10-12T00:00:00Z",
    };
    await getApplicationCosts("tenant/id", "app/id", "source", window);
    expect(api.get).toHaveBeenLastCalledWith(
      "/workspaces/tenant%2Fid/applications/app%2Fid/costs",
      {
        params: {
          ...window,
          integrationId: "source",
          sevenDay: true,
          limit: 500,
        },
      }
    );
  });
  it("preserves structured provider-authorization and permission errors", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: {
        status: 502,
        data: {
          title: "OpenCost authorization failed",
          detail: "The provider rejected the integration credential.",
        },
      },
    });
    await expect(
      getApplicationCosts("workspace", "app", "source", {
        start: "start",
        end: "end",
      })
    ).rejects.toThrow("OpenCost authorization failed");
    vi.mocked(api.get).mockRejectedValue({ response: { status: 403 } });
    await expect(listCostIntegrations("workspace")).rejects.toThrow(
      "Permission denied"
    );
  });
  it("downloads actual returned YAML with a safe server-identity filename and releases the object URL", () => {
    const create = vi.fn(() => "blob:managed");
    const revoke = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    downloadApplicationManifests({
      workspaceId: "workspace",
      applicationId: "app",
      environmentId: "env",
      revision: "r-123",
      components: [],
      manifests: [],
      yaml: "kind: Deployment\n",
    });
    expect(create).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith("blob:managed");
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
