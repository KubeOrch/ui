import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceAlertsPanel } from "./WorkspaceAlertsPanel";
import { useAuthStore } from "@/stores/AuthStore";
import type {
  WorkspaceAlertRule,
  WorkspaceAlertEvent,
} from "@/lib/services/workspace-alerts";

const fixture = vi.hoisted(() => ({
  workspace: { id: "workspace-a", role: "owner", accessScope: null as unknown },
  query: "workspaceId=workspace-a",
  actor: "user-a",
  retry: vi.fn(),
  push: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(fixture.query),
  useRouter: () => ({ push: fixture.push }),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: fixture.actor,
    workspace: fixture.workspace,
    loading: false,
    retry: fixture.retry,
  }),
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: fixture.get,
    post: fixture.post,
    put: fixture.put,
    delete: fixture.remove,
  },
}));
const now = "2026-10-14T12:00:00Z";
function rule(overrides: Partial<WorkspaceAlertRule> = {}): WorkspaceAlertRule {
  return {
    id: "rule-a",
    workspaceId: "workspace-a",
    environmentId: "env-a",
    registrationId: "source-a",
    namespace: "apps",
    condition: "pod_failed",
    name: "Failed pods",
    description: "Observe failure",
    severity: "warning",
    enabled: true,
    channels: [],
    createdBy: "user-a",
    revision: 3,
    createdAt: now,
    updatedAt: now,
    evaluationStatus: "pending",
    ...overrides,
  };
}
function event(
  overrides: Partial<WorkspaceAlertEvent> = {}
): WorkspaceAlertEvent {
  return {
    id: "event-a",
    workspaceId: "workspace-a",
    environmentId: "env-a",
    registrationId: "source-a",
    namespace: "apps",
    condition: "pod_failed",
    ruleId: "rule-a",
    ruleRevision: 3,
    createdBy: "user-a",
    ruleName: "Failed pods",
    severity: "warning",
    objectUid: "actual-pod-uid",
    objectName: "failed-pod",
    groupVersion: "v1",
    resource: "pods",
    phase: "Failed",
    observedAt: now,
    receivedAt: now,
    firedAt: now,
    status: "firing",
    revision: 1,
    deliveries: [],
    ...overrides,
  };
}
function page(
  items: unknown[],
  workspaceId = fixture.workspace.id,
  nextCursor: string | null = null
) {
  return {
    data: {
      workspaceId,
      items,
      pageInfo: { hasMore: !!nextCursor, nextCursor },
    },
  };
}
function routes(currentRule = rule(), currentEvent = event()) {
  fixture.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/rules/legacy"))
      return page([
        {
          id: "legacy-a",
          createdBy: "user-a",
          revision: 0,
          createdAt: now,
          updatedAt: now,
        },
      ]);
    if (path.endsWith("/rules"))
      return page(
        currentRule.workspaceId === fixture.workspace.id ? [currentRule] : []
      );
    if (path.endsWith("/events"))
      return page(
        currentEvent.workspaceId === fixture.workspace.id ? [currentEvent] : []
      );
    if (path.endsWith("/environments"))
      return page([
        { id: "env-a", workspaceId: fixture.workspace.id, name: "Staging" },
      ]);
    if (path.endsWith("/clusters"))
      return page([
        {
          id: "source-a",
          workspaceId: fixture.workspace.id,
          environmentId: "env-a",
          namespace: "apps",
          name: "Local Observe",
          transport: "agent",
          status: "active",
          stale: false,
          objectCount: 1,
        },
      ]);
    if (path.endsWith("/notification-destinations"))
      return {
        data: { channels: [], pageInfo: { hasMore: false, nextCursor: null } },
      };
    throw new Error("Unexpected route");
  });
  fixture.post.mockImplementation(
    async (path: string, request: Record<string, unknown>) => {
      if (path.endsWith("/acknowledge"))
        return {
          data: {
            workspaceId: fixture.workspace.id,
            event: event({
              status: "acknowledged",
              revision: 2,
              acknowledgedAt: now,
            }),
          },
        };
      if (path.endsWith("/resolve"))
        return {
          data: {
            workspaceId: fixture.workspace.id,
            event: event({ status: "resolved", revision: 2, resolvedAt: now }),
          },
        };
      return {
        data: {
          workspaceId: fixture.workspace.id,
          rule: rule({
            ...request,
            id: path.endsWith("/migrate") ? "legacy-a" : "rule-new",
            revision: 1,
          }),
        },
      };
    }
  );
  fixture.put.mockImplementation(
    async (_path: string, request: Record<string, unknown>) => ({
      data: {
        workspaceId: fixture.workspace.id,
        rule: rule({ ...request, revision: 4 }),
      },
    })
  );
  fixture.remove.mockResolvedValue({
    data: {
      workspaceId: "workspace-a",
      rule: rule({
        enabled: false,
        evaluationStatus: "disabled",
        archivedAt: now,
        revision: 4,
      }),
    },
  });
}
beforeEach(() => {
  window.history.replaceState(
    {},
    "",
    "/dashboard/monitoring/alerts?workspaceId=workspace-a"
  );
  vi.resetAllMocks();
  fixture.workspace = { id: "workspace-a", role: "owner", accessScope: null };
  fixture.query = "workspaceId=workspace-a";
  fixture.actor = "user-a";
  useAuthStore.setState({
    isAuthenticated: true,
    token: "session-a",
    user: { id: "user-a", name: "Tester", email: "tester@example.invalid" },
  });
  routes();
});
afterEach(cleanup);
async function createForm() {
  await userEvent.click(
    await screen.findByRole("button", { name: "New alert rule" })
  );
  await screen.findByRole("option", { name: "Staging" });
  fireEvent.change(screen.getByLabelText("Environment"), {
    target: { value: "env-a" },
  });
  await screen.findByRole("option", { name: /Local Observe/ });
  fireEvent.change(screen.getByLabelText("Observe source"), {
    target: { value: "source-a" },
  });
  await userEvent.type(
    screen.getByLabelText("Rule name"),
    "Actual pod failure"
  );
}

describe("workspace alerts", () => {
  it("renders real scoped rules without legacy API requests or fabricated metrics", async () => {
    render(<WorkspaceAlertsPanel />);
    await screen.findByRole("heading", { name: "Failed pods" });
    expect(screen.getByText("pending")).toBeInTheDocument();
    expect(screen.getByText(/No completed evaluation yet/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Test alert|template/i })
    ).not.toBeInTheDocument();
    expect(
      fixture.get.mock.calls.every(([path]) =>
        String(path).startsWith("/workspaces/workspace-a/")
      )
    ).toBe(true);
  });
  it("hides all prior rows synchronously during a URL/context workspace transition", async () => {
    const view = render(<WorkspaceAlertsPanel />);
    await screen.findByRole("heading", { name: "Failed pods" });
    fixture.query = "workspaceId=workspace-b&environmentId=env-b";
    view.rerender(<WorkspaceAlertsPanel />);
    expect(
      screen.queryByRole("heading", { name: "Failed pods" })
    ).not.toBeInTheDocument();
    expect(screen.getByText("Switching workspace...")).toBeInTheDocument();
    fixture.workspace = { ...fixture.workspace, id: "workspace-b" };
    view.rerender(<WorkspaceAlertsPanel />);
    await screen.findByText(
      "No alerts are available in this current workspace scope."
    );
    expect(
      screen.queryByRole("heading", { name: "Failed pods" })
    ).not.toBeInTheDocument();
  });
  it("discards a delayed old workspace response even after a new tenant read completes", async () => {
    let complete!: (value: unknown) => void;
    fixture.get.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          complete = resolve;
        })
    );
    const view = render(<WorkspaceAlertsPanel />);
    fixture.workspace = { ...fixture.workspace, id: "workspace-b" };
    fixture.query = "workspaceId=workspace-b";
    view.rerender(<WorkspaceAlertsPanel />);
    await screen.findByText(
      "No alerts are available in this current workspace scope."
    );
    await act(async () => complete(page([rule()], "workspace-a")));
    expect(
      screen.queryByRole("heading", { name: "Failed pods" })
    ).not.toBeInTheDocument();
  });
  it("discards a response across a same-account logout/login epoch", async () => {
    let complete!: (value: unknown) => void;
    fixture.get.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          complete = resolve;
        })
    );
    render(<WorkspaceAlertsPanel />);
    act(() => {
      useAuthStore.setState({ isAuthenticated: false, token: null });
      useAuthStore.setState({ isAuthenticated: true, token: "session-b" });
    });
    await screen.findByRole("heading", { name: "Failed pods" });
    await act(async () =>
      complete(page([rule({ name: "Old session secret" })]))
    );
    expect(screen.queryByText("Old session secret")).not.toBeInTheDocument();
  });
  it("does not expose management or channel reads to a viewer or scoped owner", async () => {
    for (const membership of [
      { role: "viewer", accessScope: null },
      {
        role: "owner",
        accessScope: {
          environments: [{ environmentId: "env-a", namespaces: ["apps"] }],
        },
      },
    ]) {
      fixture.workspace = { ...fixture.workspace, ...membership };
      const view = render(<WorkspaceAlertsPanel />);
      await screen.findByRole("heading", { name: "Failed pods" });
      expect(
        screen.queryByRole("button", { name: "New alert rule" })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Edit Failed pods" })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Migrate a personal rule" })
      ).not.toBeInTheDocument();
      view.unmount();
    }
    expect(
      fixture.get.mock.calls.some(([path]) =>
        String(path).includes("notification-channels")
      )
    ).toBe(false);
  });
  it("creates a source-bound rule with no channels and stable replay after a lost response", async () => {
    fixture.post.mockRejectedValueOnce(new Error("Lost response"));
    render(<WorkspaceAlertsPanel />);
    await createForm();
    expect(screen.getByLabelText("Source namespace")).toHaveValue("apps");
    await userEvent.click(
      screen.getByRole("button", { name: "Save alert rule" })
    );
    await screen.findByRole("button", { name: "Retry same alert save" });
    expect(screen.getByLabelText("Rule name")).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Retry same alert save" })
    );
    await screen.findByText(/Alert rule saved/);
    const [first, replay] = fixture.post.mock.calls;
    expect(first[0]).toBe("/workspaces/workspace-a/alerts/rules");
    expect(first[1]).toEqual({
      environmentId: "env-a",
      registrationId: "source-a",
      namespace: "apps",
      condition: "pod_failed",
      name: "Actual pod failure",
      description: "",
      severity: "warning",
      enabled: true,
      channels: [],
    });
    expect(replay[1]).toEqual(first[1]);
    expect(replay[2].headers).toEqual(first[2].headers);
    expect(first[2].headers["Idempotency-Key"]).toMatch(/^[a-f0-9-]{36}$/);
  });
  it("refuses a source from another environment without exposing it as selectable", async () => {
    const original = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation((path: string, options: unknown) =>
      path.endsWith("/clusters")
        ? Promise.resolve(
            page([
              {
                id: "other-source",
                workspaceId: "workspace-a",
                environmentId: "other-env",
                namespace: "apps",
                name: "Wrong source",
                transport: "agent",
                status: "active",
                stale: false,
              },
            ])
          )
        : original(path, options)
    );
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New alert rule" })
    );
    await screen.findByRole("option", { name: "Staging" });
    fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "env-a" },
    });
    await screen.findByText(/Unable to verify current alert access or data/);
    expect(
      screen.queryByRole("option", { name: "Wrong source" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save alert rule" })
    ).toBeDisabled();
  });
  it("edits only metadata and requires explicit adoption of a rotated channel revision", async () => {
    routes(rule({ channels: [{ id: "channel-a", revision: 2 }] }));
    const original = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation((path: string, options: unknown) =>
      path.endsWith("/notification-destinations")
        ? Promise.resolve({
            data: {
              pageInfo: { hasMore: false, nextCursor: null },
              channels: [
                {
                  id: "channel-a",
                  workspaceId: "workspace-a",
                  name: "Local webhook",
                  schemaVersion: 2,
                  createdAt: now,
                  updatedAt: now,
                  type: "webhook",
                  revision: 3,
                  enabled: true,
                  credentialsConfigured: true,
                  requiresCredentialReplacement: false,
                },
              ],
            },
          })
        : original(path, options)
    );
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit Failed pods" })
    );
    await screen.findByRole("button", {
      name: "Use current Local webhook revision",
    });
    expect(
      screen.getByRole("button", { name: "Save alert rule" })
    ).toBeDisabled();
    expect(screen.queryByLabelText("Observe source")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Use current Local webhook revision" })
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save alert rule" })
    );
    await waitFor(() => expect(fixture.put).toHaveBeenCalledTimes(1));
    const [path, body, options] = fixture.put.mock.calls[0];
    expect(path).toBe("/workspaces/workspace-a/alerts/rules/rule-a");
    expect(body.channels).toEqual([{ id: "channel-a", revision: 3 }]);
    expect(body).not.toHaveProperty("registrationId");
    expect(body).not.toHaveProperty("namespace");
    expect(body).not.toHaveProperty("environmentId");
    expect(options.headers["If-Match"]).toBe("3");
  });
  it("permits disabling while preserving stale channel references without silently adopting a new revision", async () => {
    routes(rule({ channels: [{ id: "channel-a", revision: 2 }] }));
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit Failed pods" })
    );
    await screen.findByText(
      "No workspace notification channels are configured."
    );
    expect(
      screen.getByRole("button", { name: "Save alert rule" })
    ).toBeDisabled();
    await userEvent.click(
      screen.getByLabelText("Enable background observation checks")
    );
    expect(
      screen.getByRole("button", { name: "Save alert rule" })
    ).toBeEnabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Save alert rule" })
    );
    await waitFor(() => expect(fixture.put).toHaveBeenCalledTimes(1));
    expect(fixture.put.mock.calls[0][1]).toMatchObject({
      enabled: false,
      channels: [{ id: "channel-a", revision: 2 }],
    });
  });
  it("retains current revision conflicts for explicit refresh instead of replaying a new write", async () => {
    fixture.put.mockRejectedValue({ response: { status: 409 } });
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Disable Failed pods" })
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm alert operation" })
    );
    await screen.findByRole("button", { name: "Refresh current alerts" });
    expect(
      screen.getByRole("button", { name: "Confirm alert operation" })
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Retry same alert operation" })
    ).not.toBeInTheDocument();
    expect(fixture.put).toHaveBeenCalledTimes(1);
  });
  it("clears all management controls after a current permission denial", async () => {
    fixture.put.mockRejectedValue({ response: { status: 403 } });
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Disable Failed pods" })
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm alert operation" })
    );
    await screen.findByText(
      /Alert access changed. Refresh current workspace membership before continuing/
    );
    expect(
      screen.queryByRole("button", { name: "New alert rule" })
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(fixture.retry).toHaveBeenCalled();
  });
  it("lists immutable actual evidence and closes an occurrence with its event revision", async () => {
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Event history" })
    );
    await screen.findByText(/UID actual-pod-uid/);
    expect(screen.getByText(/Evidence: Pod phase Failed/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Close occurrence failed-pod" })
    );
    expect(
      screen.getByText(
        /does not change Kubernetes resources, claim recovery, or rearm/
      )
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm alert operation" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    expect(fixture.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/alerts/events/event-a/resolve"
    );
    expect(fixture.post.mock.calls[0][2].headers["If-Match"]).toBe("1");
  });
  it("migrates only original-owner metadata using the legacy revision and a fresh definition", async () => {
    render(<WorkspaceAlertsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Migrate a personal rule" })
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Assign personal rule legacy-a",
      })
    );
    await screen.findByRole("option", { name: "Staging" });
    fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "env-a" },
    });
    await screen.findByRole("option", { name: /Local Observe/ });
    fireEvent.change(screen.getByLabelText("Observe source"), {
      target: { value: "source-a" },
    });
    await userEvent.type(
      screen.getByLabelText("Rule name"),
      "New supported definition"
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm rule assignment" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    expect(fixture.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/alerts/rules/migrate"
    );
    expect(fixture.post.mock.calls[0][1].legacyId).toBe("legacy-a");
    expect(fixture.post.mock.calls[0][2].headers["If-Match"]).toBe("0");
    await screen.findByText(/Historical personal events were not migrated/);
  });
  it("refuses response evidence from a different namespace than the URL filter", async () => {
    fixture.query += "&environmentId=env-a&namespace=other";
    render(<WorkspaceAlertsPanel />);
    await screen.findByText(/Unable to verify current alert access or data/);
    expect(
      screen.queryByRole("heading", { name: "Failed pods" })
    ).not.toBeInTheDocument();
  });
});
