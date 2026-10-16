import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import {
  workspaceRegistryService,
  listRegistryCredentialsForUse,
  registryMetadata,
} from "./workspace-registries";
import {
  notificationService,
  listNotificationDestinationsForUse,
  channelMetadata,
} from "./notifications";
import { CredentialRequestError } from "@/lib/credential-authority";
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
const timestamp = "2026-10-16T12:00:00Z";
const common = {
  id: "credential",
  workspaceId: "workspace",
  schemaVersion: 2,
  name: "Fixture",
  revision: 1,
  credentialsConfigured: true,
  requiresCredentialReplacement: false,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const registry = {
  ...common,
  registryType: "custom",
  registryUrl: "https://registry.example.test",
  status: "unknown",
  isDefault: false,
};
const channel = { ...common, type: "webhook", enabled: true };
const action = {
  revision: 0,
  key: "5111a111-2a22-4a33-8a44-55555a666666",
  signal: new AbortController().signal,
};
const registryInput = {
  name: "Fixture",
  registryType: "custom" as const,
  registryUrl: "https://registry.example.test",
  credentials: { username: "private-user", password: "private-password" },
};
const channelInput = {
  name: "Fixture",
  type: "webhook" as const,
  enabled: true,
  config: {
    url: "https://approved.example/private",
    headers: { Authorization: "private-header" },
  },
};
const envelope = (
  field: string,
  items: unknown[],
  cursor: string | null = null
) => ({
  data: { [field]: items, pageInfo: { hasMore: !!cursor, nextCursor: cursor } },
});
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(
    {},
    "",
    "/dashboard/integrations/registries?workspaceId=workspace"
  );
  useAuthStore.getState().setAuthDetails("session", {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
  });
});
describe.each(["registry", "channel"] as const)(
  "%s credential transport",
  kind => {
    const field = kind === "registry" ? "registries" : "channels";
    const key = kind === "registry" ? "registry" : "channel";
    const path =
      kind === "registry"
        ? "registry-credentials"
        : "notification-destinations";
    const row = kind === "registry" ? registry : channel;
    const list = (cursor = "") =>
      kind === "registry"
        ? workspaceRegistryService.list("workspace", cursor)
        : notificationService.listChannels("workspace", cursor);
    const create = () =>
      kind === "registry"
        ? workspaceRegistryService.create("workspace", registryInput, action)
        : notificationService.createChannel("workspace", channelInput, action);
    it("uses only new explicit workspace URLs and validates bounded pages", async () => {
      vi.mocked(api.get).mockResolvedValue(envelope(field, [row], "cursor"));
      const result = await list();
      expect(result.items).toHaveLength(1);
      expect(api.get).toHaveBeenCalledWith(`/workspaces/workspace/${path}`, {
        params: { limit: 50 },
        signal: undefined,
      });
      vi.mocked(api.get).mockResolvedValue(
        envelope(field, [{ ...row, workspaceId: "other" }])
      );
      await expect(list()).rejects.toThrow(/could not be verified/);
      vi.mocked(api.get).mockResolvedValue(
        envelope(
          field,
          Array.from({ length: 51 }, () => row)
        )
      );
      await expect(list()).rejects.toThrow(/could not be verified/);
    });
    it("sends exact CAS/UUID and drops raw credential request metadata", async () => {
      let sent: unknown;
      const config = {
        data: "private-body",
        headers: { Authorization: "private-token" },
      };
      vi.mocked(api.post).mockImplementation(async (_url, body) => {
        sent = structuredClone(body);
        return { data: { [key]: row }, config };
      });
      await create();
      expect(sent).toEqual(kind === "registry" ? registryInput : channelInput);
      expect(api.post).toHaveBeenCalledWith(
        `/workspaces/workspace/${path}`,
        expect.anything(),
        {
          signal: action.signal,
          headers: { "If-Match": "0", "Idempotency-Key": action.key },
        }
      );
      expect(config.data).toBeUndefined();
      expect(config.headers).toBeUndefined();
      const body = vi.mocked(api.post).mock.calls[0][1] as
        | typeof registryInput
        | typeof channelInput;
      expect(
        kind === "registry"
          ? (body as typeof registryInput).credentials.password
          : (body as typeof channelInput).config
      ).toEqual(kind === "registry" ? "" : {});
    });
    it("keeps only sanitized status/code from network failures", async () => {
      const failure = {
        response: {
          status: 409,
          data: {
            code: "credential_policy_busy",
            secret: "private-provider-value",
          },
        },
        config: {
          data: "private-body",
          headers: { Authorization: "private-session" },
        },
        request: { secret: "private-request" },
      };
      vi.mocked(api.post).mockRejectedValue(failure);
      let caught: unknown;
      try {
        await create();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(CredentialRequestError);
      expect(JSON.stringify(caught)).not.toMatch(/private-/);
      expect((caught as CredentialRequestError).response).toEqual({
        status: 409,
        data: { code: "credential_policy_busy" },
      });
      expect(failure.config.data).toBeUndefined();
    });
    it("rejects hidden config/credentials and unmarked legacy rows", async () => {
      for (const changed of [
        { ...row, config: { secret: "private" } },
        { ...row, userId: "old-owner" },
        { ...row, schemaVersion: undefined },
        { ...row, revision: 0 },
      ]) {
        vi.mocked(api.get).mockResolvedValue(envelope(field, [changed]));
        await expect(list()).rejects.toThrow(/could not be verified/);
      }
    });
    it("does not publish delayed account or URL responses", async () => {
      let finish!: (value: unknown) => void;
      vi.mocked(api.get).mockImplementation(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }) as never
      );
      const pending = list();
      useAuthStore.getState().removeAuthDetails();
      useAuthStore.getState().setAuthDetails("new-session", {
        id: "owner",
        name: "Owner",
        email: "owner@example.test",
      });
      finish(envelope(field, [row]));
      await expect(pending).rejects.toThrow(/could not be verified/);
      window.history.replaceState(
        {},
        "",
        "/dashboard/integrations/registries?workspaceId=other"
      );
      await expect(list()).rejects.toThrow(/Refresh current workspace/);
    });
    it("keeps legacy catalogs minimal and archives/replaces the explicit ID with exact revision", async () => {
      const old = {
        id: "legacy",
        revision: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        status: "needsReplacement",
      };
      vi.mocked(api.get).mockResolvedValue(envelope(field, [old]));
      const result =
        kind === "registry"
          ? await workspaceRegistryService.legacy("workspace")
          : await notificationService.legacyChannels("workspace");
      expect(result.items[0]).toEqual(old);
      vi.mocked(api.get).mockResolvedValue(
        envelope(field, [{ ...old, name: "old-private-name" }])
      );
      await expect(
        kind === "registry"
          ? workspaceRegistryService.legacy("workspace")
          : notificationService.legacyChannels("workspace")
      ).rejects.toThrow(/could not be verified/);
    });
    it("returns saved finite test status without exposing a provider diagnostic", async () => {
      vi.mocked(api.post).mockResolvedValue({
        data: {
          [key]: { ...row, revision: 2 },
          attempt: { status: "unknown", code: "credential_attempt_unknown" },
        },
      });
      const original = { ...action, revision: 1 };
      const result =
        kind === "registry"
          ? await workspaceRegistryService.test(
              "workspace",
              row as never,
              original
            )
          : await notificationService.testChannel(
              "workspace",
              row as never,
              original
            );
      expect(result.attempt.status).toBe("unknown");
      expect(api.post).toHaveBeenCalledWith(
        `/workspaces/workspace/${path}/credential/test`,
        undefined,
        {
          signal: action.signal,
          headers: { "If-Match": "1", "Idempotency-Key": action.key },
        }
      );
      vi.mocked(api.post).mockResolvedValue({
        data: {
          [key]: row,
          attempt: {
            status: "succeeded",
            code: "credential_attempt_succeeded",
          },
        },
      });
      await expect(
        kind === "registry"
          ? workspaceRegistryService.test("workspace", row as never, original)
          : notificationService.testChannel("workspace", row as never, original)
      ).rejects.toThrow(/could not be verified/);
    });
    it("accepts only the exact status-correlated finite receipt codes", async () => {
      const test = () =>
        kind === "registry"
          ? workspaceRegistryService.test("workspace", row as never, {
              ...action,
              revision: 1,
            })
          : notificationService.testChannel("workspace", row as never, {
              ...action,
              revision: 1,
            });
      vi.mocked(api.post).mockResolvedValue({
        data: {
          [key]: { ...row, revision: 2 },
          attempt: {
            status: "succeeded",
            code: "credential_attempt_succeeded",
          },
        },
      });
      expect((await test()).attempt).toEqual({
        status: "succeeded",
        code: "credential_attempt_succeeded",
      });
      vi.mocked(api.post).mockResolvedValue({
        data: {
          [key]: { ...row, revision: 2 },
          attempt: { status: "unknown", code: "" },
        },
      });
      await expect(test()).rejects.toThrow(/could not be verified/);
    });
    it("sequentially reads finite selector pages and rejects duplicate IDs/cursor cycles", async () => {
      vi.mocked(api.get)
        .mockResolvedValueOnce(envelope(field, [row], "next"))
        .mockResolvedValueOnce(envelope(field, [{ ...row, id: "second" }]));
      const result =
        kind === "registry"
          ? await listRegistryCredentialsForUse("workspace")
          : await listNotificationDestinationsForUse("workspace");
      expect(result).toHaveLength(2);
      expect(vi.mocked(api.get).mock.calls[1][1]).toMatchObject({
        params: { limit: 50, cursor: "next" },
      });
      vi.mocked(api.get).mockResolvedValue(envelope(field, [row], "cycle"));
      await expect(
        kind === "registry"
          ? listRegistryCredentialsForUse("workspace")
          : listNotificationDestinationsForUse("workspace")
      ).rejects.toThrow(/could not be verified/);
    });
  }
);
it("does not accept registry origins with credential-bearing URL parts", () => {
  for (const registryUrl of [
    "https://user:secret@registry.example.test",
    "https://registry.example.test/private",
    "https://registry.example.test?secret=x",
    "https://registry.example.test/#secret",
  ])
    expect(() =>
      registryMetadata({ ...registry, registryUrl }, "workspace")
    ).toThrow();
});
it("accepts terminal revoked metadata only with erased credentials and disabled destinations", () => {
  expect(
    channelMetadata(
      {
        ...channel,
        revokedAt: timestamp,
        enabled: false,
        credentialsConfigured: false,
      },
      "workspace"
    ).revokedAt
  ).toBe(timestamp);
  expect(() =>
    channelMetadata({ ...channel, revokedAt: timestamp }, "workspace")
  ).toThrow();
});
