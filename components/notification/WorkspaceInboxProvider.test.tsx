import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/AuthStore";
import type { Workspace } from "@/lib/types/platform";
import type { InboxItem } from "@/lib/services/workspace-inbox";
import {
  WorkspaceInboxProvider,
  useWorkspaceInbox,
} from "./WorkspaceInboxProvider";
import { WorkspaceInboxPanel } from "./WorkspaceInboxPanel";

const fixture = vi.hoisted(() => ({
  query: "workspaceId=workspace-a",
  actor: "user-a",
  workspace: {
    id: "workspace-a",
    name: "Workspace A",
    role: "viewer",
    accessScope: null,
    createdAt: "2026-10-14T12:00:00Z",
    updatedAt: "2026-10-14T12:00:00Z",
  } as Workspace,
  revision: 0,
  used: 0,
  read: false,
  followed: false,
  paused: false,
  retry: vi.fn(),
  push: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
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
  default: { get: fixture.get, put: fixture.put, post: fixture.post },
}));
const date = "2026-10-14T12:00:00Z";
function item(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "event-a",
    workspaceId: fixture.workspace.id,
    environmentId: "env-a",
    registrationId: "source-a",
    ruleId: "rule-a",
    namespace: "apps",
    condition: "pod_failed",
    severity: "warning",
    objectUid: "actual-uid",
    objectName: "failed-pod",
    groupVersion: "v1",
    resource: "pods",
    phase: "Failed",
    observedAt: date,
    receivedAt: date,
    createdAt: date,
    read: fixture.read,
    ...overrides,
  };
}
function page(
  items = [item()],
  workspaceId = fixture.workspace.id,
  recipientId = fixture.actor
) {
  return {
    data: {
      workspaceId,
      recipientId,
      stateRevision: fixture.revision,
      items,
      total: items.length,
      unreadCount: items.filter(item => !item.read).length,
      markAllToken: "server-snapshot",
      pageInfo: { hasMore: false, nextCursor: null },
    },
  };
}
function followPage() {
  return {
    data: {
      workspaceId: fixture.workspace.id,
      recipientId: fixture.actor,
      stateRevision: fixture.revision,
      paused: fixture.paused,
      follows: fixture.followed
        ? [
            {
              ruleId: "rule-a",
              environmentId: "env-a",
              registrationId: "source-a",
              namespace: "apps",
              condition: "pod_failed",
              enabled: true,
              startedAt: date,
            },
          ]
        : [],
      limits: {
        follows: 32,
        readEvents: 4096,
        mutationReceipts: 512,
        usedMutationReceipts: fixture.used,
      },
    },
  };
}
function summary(paused = false) {
  fixture.used = fixture.revision + 1;
  return {
    data: {
      workspaceId: fixture.workspace.id,
      recipientId: fixture.actor,
      stateRevision: ++fixture.revision,
      paused,
    },
  };
}
function routes() {
  fixture.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/inbox/items"))
      return fixture.paused ? page([]) : page();
    if (path.endsWith("/inbox/follows")) return followPage();
    if (path.endsWith("/inbox/legacy"))
      return {
        data: {
          workspaceId: fixture.workspace.id,
          recipientId: fixture.actor,
          items: [
            {
              id: "legacy-a",
              createdAt: date,
              updatedAt: date,
              read: false,
              revision: 0,
            },
          ],
          pageInfo: { hasMore: false, nextCursor: null },
        },
      };
    if (path.endsWith("/alerts/rules"))
      return {
        data: {
          workspaceId: fixture.workspace.id,
          items: [
            {
              id: "rule-a",
              workspaceId: fixture.workspace.id,
              environmentId: "env-a",
              registrationId: "source-a",
              namespace: "apps",
              condition: "pod_failed",
              name: "Failed pods",
              description: "",
              severity: "warning",
              enabled: true,
              channels: [],
              createdBy: "owner-a",
              revision: 1,
              createdAt: date,
              updatedAt: date,
              evaluationStatus: "pending",
            },
          ],
          pageInfo: { hasMore: false, nextCursor: null },
        },
      };
    throw new Error(`Unexpected route: ${path}`);
  });
  fixture.put.mockImplementation(async () => {
    fixture.followed = true;
    return summary();
  });
  fixture.post.mockImplementation(async () => {
    fixture.read = true;
    return summary();
  });
}
function Probe() {
  const inbox = useWorkspaceInbox();
  return (
    <>
      <span data-testid="probe-items">
        {inbox.page?.items.map(item => item.objectName).join(",")}
      </span>
      <span data-testid="probe-unread">
        {inbox.page?.unreadCount ?? "none"}
      </span>
      <span data-testid="probe-message">{inbox.error || inbox.message}</span>
      <button onClick={inbox.refresh}>Refresh probe</button>
      <button onClick={inbox.markSnapshotRead}>Read probe snapshot</button>
      <button onClick={inbox.retryOperation}>Retry probe operation</button>
      <span data-testid="probe-operation">{inbox.operationError}</span>
    </>
  );
}
function tree(panel = false) {
  return (
    <WorkspaceInboxProvider>
      {panel ? <WorkspaceInboxPanel /> : <Probe />}
    </WorkspaceInboxProvider>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  fixture.query = "workspaceId=workspace-a";
  fixture.actor = "user-a";
  fixture.workspace = {
    id: "workspace-a",
    name: "Workspace A",
    role: "viewer",
    accessScope: null,
    createdAt: date,
    updatedAt: date,
  };
  fixture.revision = 0;
  fixture.used = 0;
  fixture.read = false;
  fixture.followed = false;
  fixture.paused = false;
  useAuthStore.setState({
    user: { id: "user-a", name: "User A", email: "a@example.test" },
    token: "session-a",
    isAuthenticated: true,
  });
  routes();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("personal inbox scope and request lifecycle", () => {
  it("does not expose impossible paused evidence at an otherwise matching revision", async () => {
    fixture.paused = true;
    fixture.get.mockImplementation(async (path: string) =>
      path.endsWith("/items") ? page() : followPage()
    );
    render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-message")).toHaveTextContent(
        /changed between reads/
      )
    );
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("none");
    expect(screen.getByTestId("probe-items").textContent).toBe("");
  });
  it("hides mismatched parallel personal revisions until a consistent refresh", async () => {
    fixture.get.mockImplementation(async (path: string) => {
      if (path.endsWith("/items")) return page();
      const result = followPage();
      result.data.stateRevision = fixture.revision + 1;
      result.data.limits.usedMutationReceipts = result.data.stateRevision;
      result.data.paused = true;
      return result;
    });
    render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-message")).toHaveTextContent(
        /changed between reads/
      )
    );
    expect(screen.getByTestId("probe-items").textContent).toBe("");
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("none");
    fireEvent.click(
      screen.getByRole("button", { name: "Read probe snapshot" })
    );
    expect(fixture.post).not.toHaveBeenCalled();
    routes();
    fireEvent.click(screen.getByRole("button", { name: "Refresh probe" }));
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("1")
    );
  });
  it("aborts old workspace reads and hides old data before a delayed completion", async () => {
    let resolve!: (data: ReturnType<typeof page>) => void;
    const old = page([item({ objectName: "private-old-pod" })]);
    fixture.get.mockImplementation((path: string) =>
      path.endsWith("workspace-a/inbox/items")
        ? new Promise(value => {
            resolve = value;
          })
        : Promise.resolve(path.endsWith("/follows") ? followPage() : page([]))
    );
    const view = render(tree());
    const oldSignal = fixture.get.mock.calls.find(call =>
      call[0].endsWith("/items")
    )![1].signal as AbortSignal;
    fixture.workspace = { ...fixture.workspace, id: "workspace-b" };
    fixture.query = "workspaceId=workspace-b";
    view.rerender(tree());
    expect(screen.getByTestId("probe-items").textContent).toBe("");
    expect(oldSignal.aborted).toBe(true);
    await act(async () => {
      resolve(old);
    });
    expect(screen.getByTestId("probe-items").textContent).not.toContain(
      "private-old-pod"
    );
  });
  it("does not combine a new context workspace with old URL filters", async () => {
    const view = render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("1")
    );
    fixture.get.mockClear();
    fixture.workspace = { ...fixture.workspace, id: "workspace-b" };
    fixture.query =
      "workspaceId=workspace-a&environmentId=env-a&namespace=private";
    view.rerender(tree());
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("none");
    expect(fixture.get).not.toHaveBeenCalled();
    fixture.query = "workspaceId=workspace-b";
    view.rerender(tree());
    await waitFor(() => expect(fixture.get).toHaveBeenCalled());
    expect(
      fixture.get.mock.calls.find(call => call[0].endsWith("/items"))![1].params
    ).toEqual({ limit: 25 });
  });
  it("discards delayed same-user logout/login responses using a session epoch", async () => {
    let resolve!: (data: ReturnType<typeof page>) => void;
    const old = page([item({ objectName: "old-session-pod" })]);
    fixture.get.mockImplementationOnce(
      () =>
        new Promise(value => {
          resolve = value;
        })
    );
    const view = render(tree());
    act(() => {
      useAuthStore.getState().removeAuthDetails();
      useAuthStore.getState().setAuthDetails("session-new", {
        id: "user-a",
        name: "User A",
        email: "a@example.test",
      });
    });
    view.rerender(tree());
    await act(async () => {
      resolve(old);
    });
    expect(screen.getByTestId("probe-items").textContent).not.toContain(
      "old-session-pod"
    );
    await waitFor(() =>
      expect(screen.getByTestId("probe-items")).toHaveTextContent("failed-pod")
    );
  });
  it("clears counts and evidence when namespace grants narrow or a current read is denied", async () => {
    const view = render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-items")).toHaveTextContent("failed-pod")
    );
    fixture.workspace = {
      ...fixture.workspace,
      accessScope: {
        environments: [{ environmentId: "env-a", namespaces: ["other"] }],
      },
    };
    fixture.get.mockRejectedValue({ response: { status: 403 } });
    view.rerender(tree());
    expect(screen.getByTestId("probe-items").textContent).toBe("");
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("none");
    await waitFor(() =>
      expect(screen.getByTestId("probe-message")).toHaveTextContent(
        /Inbox access changed/
      )
    );
  });
  it("polls only a visible first page at 30 seconds and stops after unmount", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const view = render(tree());
    await act(async () => {
      await Promise.resolve();
    });
    expect(fixture.get).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(29999);
    });
    expect(fixture.get).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(fixture.get).toHaveBeenCalledTimes(4);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      vi.advanceTimersByTime(30000);
    });
    expect(fixture.get).toHaveBeenCalledTimes(4);
    view.unmount();
    await act(async () => {
      vi.advanceTimersByTime(60000);
    });
    expect(fixture.get).toHaveBeenCalledTimes(4);
  });
  it("does not optimistically zero unread counts and retries an unknown snapshot with the same key", async () => {
    fixture.post.mockRejectedValueOnce(new Error("connection lost"));
    render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("1")
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Read probe snapshot" })
    );
    await waitFor(() =>
      expect(screen.getByTestId("probe-operation")).toHaveTextContent(
        /uncertain/
      )
    );
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("1");
    const original = fixture.post.mock.calls[0];
    fireEvent.click(
      screen.getByRole("button", { name: "Retry probe operation" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalledTimes(2));
    const replay = fixture.post.mock.calls[1];
    expect(replay[0]).toBe(original[0]);
    expect(replay[1]).toEqual(original[1]);
    expect(replay[2].headers).toEqual(original[2].headers);
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("0")
    );
  });
  it("preserves unread state on snapshot conflict and clears it on authorization failure", async () => {
    fixture.post.mockRejectedValueOnce({ response: { status: 409 } });
    render(tree());
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("1")
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Read probe snapshot" })
    );
    await waitFor(() =>
      expect(screen.getByTestId("probe-operation")).toHaveTextContent(
        /snapshot changed/
      )
    );
    expect(screen.getByTestId("probe-unread")).toHaveTextContent("1");
    fixture.post.mockRejectedValueOnce({ response: { status: 403 } });
    fireEvent.click(
      screen.getByRole("button", { name: "Read probe snapshot" })
    );
    await waitFor(() =>
      expect(screen.getByTestId("probe-unread")).toHaveTextContent("none")
    );
    expect(screen.getByTestId("probe-items").textContent).toBe("");
  });
  it("allows a restricted viewer to manage only personal follows without legacy metadata calls", async () => {
    fixture.workspace = {
      ...fixture.workspace,
      accessScope: {
        environments: [{ environmentId: "env-a", namespaces: ["apps"] }],
      },
    };
    render(tree(true));
    fireEvent.click(
      await screen.findByRole("button", { name: "Following rules" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Follow Failed pods" })
    );
    await waitFor(() => expect(fixture.put).toHaveBeenCalled());
    expect(fixture.put.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/inbox/follows/rule-a"
    );
    expect(fixture.put.mock.calls[0][1]).toEqual({ enabled: true });
    expect(fixture.put.mock.calls[0][2].headers["If-Match"]).toBe('"0"');
    expect(
      screen.queryByRole("button", { name: "Legacy personal metadata" })
    ).not.toBeInTheDocument();
    expect(
      fixture.get.mock.calls.some(
        call =>
          call[0].includes("legacy") || call[0].includes("user-notifications")
      )
    ).toBe(false);
    expect(fixture.post).not.toHaveBeenCalled();
  });
  it("uses fixed scoped alert history links and retains only original-owner metadata for unrestricted viewers", async () => {
    render(tree(true));
    expect(
      await screen.findByRole("link", { name: "View alert history" })
    ).toHaveAttribute(
      "href",
      "/dashboard/monitoring/alerts?workspaceId=workspace-a&environmentId=env-a&namespace=apps&view=events"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Legacy personal metadata" })
    );
    expect(
      await screen.findByText(/Personal record legacy-a/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/old private title/)).not.toBeInTheDocument();
  });
  it("reserves the final personal receipt for a reviewed terminal pause", async () => {
    fixture.revision = 511;
    fixture.used = 511;
    fixture.post.mockImplementation(async () => {
      fixture.paused = true;
      return summary(true);
    });
    render(tree(true));
    expect(
      await screen.findByRole("button", { name: "Mark snapshot as read" })
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Following rules" }));
    expect(
      await screen.findByRole("button", { name: "Follow Failed pods" })
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Permanently pause my follows" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm permanent inbox pause" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    expect(fixture.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/inbox/pause"
    );
    expect(fixture.post.mock.calls[0][2].headers["If-Match"]).toBe('"511"');
    await screen.findByText(/Personal rule following is permanently paused/);
  });
});
