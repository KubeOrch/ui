import { beforeEach, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  getWorkspaceUsage,
  parseWorkspaceUsage,
  USAGE_FAMILIES,
} from "./workspace-usage";
const session = vi.hoisted(() => ({ epoch: 0, workspace: "1".repeat(24) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: {
    getState: () => ({
      isAuthenticated: true,
      token: "private-test-session",
      user: { id: "account" },
    }),
  },
}));
vi.mock("@/stores/WorkspaceStore", () => ({
  useWorkspaceStore: {
    getState: () => ({
      userId: "account",
      activeWorkspaceId: session.workspace,
    }),
  },
}));
vi.mock("@/lib/workflow-identity", () => ({
  workflowSessionIdentity: () => `account:${session.epoch}`,
}));
function fixture() {
  const now = new Date().toISOString();
  return {
    schemaVersion: "kubeorch.workspace-usage.v1",
    workspaceId: "1".repeat(24),
    profile: "kubeorch.metadata-admission.v1",
    profileHash: "a".repeat(64),
    revision: 1,
    capturedAt: now,
    activatedAt: now,
    families: USAGE_FAMILIES.map(family => ({
      family,
      limit: 32,
      committed: 2,
      pending: 1,
      remaining: 29,
      overLimit: false,
    })),
    boundaries: [
      "metadata_admission_only",
      "activation_baseline_excludes_previously_deleted_history",
      "no_eviction_or_pending_expiry",
      "execution_rate_audit_storage_budgets_remaining",
    ],
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  session.epoch = 0;
  session.workspace = "1".repeat(24);
  window.history.replaceState(
    {},
    "",
    `/dashboard/settings?workspaceId=${session.workspace}`
  );
});
it("admits the complete aggregate family catalog and consistent pending capacity", () => {
  const value = fixture();
  expect(parseWorkspaceUsage(value, session.workspace).families).toHaveLength(
    14
  );
  value.families[0] = {
    ...value.families[0],
    committed: 32,
    pending: 1,
    remaining: 0,
    overLimit: true,
  };
  expect(
    parseWorkspaceUsage(value, session.workspace).families[0].overLimit
  ).toBe(true);
});
it.each([
  [
    "foreign workspace",
    (v: ReturnType<typeof fixture>) => {
      v.workspaceId = "2".repeat(24);
    },
  ],
  [
    "stale capture",
    (v: ReturnType<typeof fixture>) => {
      v.capturedAt = new Date(Date.now() - 121000).toISOString();
    },
  ],
  [
    "future capture",
    (v: ReturnType<typeof fixture>) => {
      v.capturedAt = new Date(Date.now() + 6000).toISOString();
    },
  ],
  [
    "impossible activation",
    (v: ReturnType<typeof fixture>) => {
      v.activatedAt = "2026-02-31T00:00:00Z";
    },
  ],
  [
    "repeated family",
    (v: ReturnType<typeof fixture>) => {
      v.families[1] = v.families[0];
    },
  ],
  [
    "unaccounted pending",
    (v: ReturnType<typeof fixture>) => {
      v.families[0].remaining = 30;
    },
  ],
  [
    "false over-limit",
    (v: ReturnType<typeof fixture>) => {
      v.families[0].overLimit = true;
    },
  ],
  [
    "oversized aggregate",
    (v: ReturnType<typeof fixture>) => {
      v.families[0] = {
        ...v.families[0],
        committed: 1000000,
        pending: 1,
        remaining: 0,
        overLimit: true,
      };
    },
  ],
  [
    "customer payload",
    (v: ReturnType<typeof fixture>) => {
      Object.assign(v.families[0], { customer: "PRIVATE_USAGE_PASSWORD" });
    },
  ],
] as const)("rejects %s before disclosure", (_, mutate) => {
  const value = fixture();
  mutate(value);
  expect(() => parseWorkspaceUsage(value, session.workspace)).toThrow();
});
it("rejects duplicate raw fields, real cancellation and delayed account/selection changes", async () => {
  vi.mocked(api.get).mockResolvedValueOnce({
    data: JSON.stringify(fixture()).replace(
      '"revision":1',
      '"revision":2,"revision":1'
    ),
  });
  await expect(
    getWorkspaceUsage(session.workspace, new AbortController().signal)
  ).rejects.toThrow();
  let finish!: (value: unknown) => void;
  vi.mocked(api.get).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }) as ReturnType<typeof api.get>
  );
  const controller = new AbortController();
  const request = getWorkspaceUsage(session.workspace, controller.signal);
  expect(api.get).toHaveBeenCalledWith(
    expect.stringContaining("/usage"),
    expect.objectContaining({ signal: controller.signal })
  );
  session.epoch++;
  finish({ data: JSON.stringify(fixture()) });
  await expect(request).rejects.toThrow();
  vi.mocked(api.get).mockResolvedValueOnce({ data: JSON.stringify(fixture()) });
  controller.abort();
  await expect(
    getWorkspaceUsage(session.workspace, controller.signal)
  ).rejects.toThrow();
});
