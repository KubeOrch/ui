import { beforeEach, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  integrationConnectionsApi,
  type IntegrationConnection,
} from "./integration-connections";
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
beforeEach(() => vi.clearAllMocks());
it("scopes and encodes paths and carries durable keys plus the original revision", async () => {
  const connection = {
    id: "id/slash",
    workspaceId: "tenant",
    name: "Costs",
    provider: "opencost",
    status: "healthy",
    transport: "direct",
    credentialConfigured: true,
    revision: 4,
  } as IntegrationConnection;
  vi.mocked(api.get).mockResolvedValue({ data: { items: [connection] } });
  vi.mocked(api.post).mockResolvedValue({ data: connection });
  vi.mocked(api.patch).mockResolvedValue({ data: connection });
  vi.mocked(api.delete).mockResolvedValue({
    data: { ...connection, revokedAt: "now" },
  });
  await integrationConnectionsApi.list("tenant/slash");
  expect(api.get).toHaveBeenCalledWith(
    "/workspaces/tenant%2Fslash/integrations"
  );
  await integrationConnectionsApi.update(
    "tenant/slash",
    connection,
    { name: "new" },
    "request-key"
  );
  expect(api.patch).toHaveBeenCalledWith(
    "/workspaces/tenant%2Fslash/integrations/id%2Fslash",
    { name: "new" },
    { headers: { "Idempotency-Key": "request-key", "If-Match": "4" } }
  );
  await integrationConnectionsApi.test("tenant", connection, "check-key");
  expect(api.post).toHaveBeenCalledWith(
    "/workspaces/tenant/integrations/id%2Fslash/test",
    undefined,
    { headers: { "Idempotency-Key": "check-key", "If-Match": "4" } }
  );
  await integrationConnectionsApi.remove("tenant", connection, "remove-key");
  expect(api.delete).toHaveBeenCalledWith(
    "/workspaces/tenant/integrations/id%2Fslash",
    { headers: { "Idempotency-Key": "remove-key", "If-Match": "4" } }
  );
});
