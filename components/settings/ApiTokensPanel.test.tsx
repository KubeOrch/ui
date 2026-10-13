import {
  render,
  screen,
  waitFor,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiTokensPanel } from "./ApiTokensPanel";
const identity = vi.hoisted(() => ({ userId: "u" as string | null }));
const mocks = vi.hoisted(() => ({
  workspaces: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  rotate: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock("@/lib/api-tokens", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/api-tokens")>()),
  tokenApi: mocks,
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: identity.userId ? { id: identity.userId } : null }),
}));
const token = {
  id: "t",
  workspaceId: "w",
  userId: "u",
  name: "CI",
  scopes: ["applications:read"],
  environmentIds: [],
  rotationCount: 0,
  expiresAt: "2099-01-01T00:00:00Z",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  lastUsedAt: null,
  revokedAt: null,
};
beforeEach(() => {
  vi.clearAllMocks();
  identity.userId = "u";
  mocks.workspaces.mockResolvedValue({
    items: [
      { id: "w", name: "First", role: "member" },
      { id: "w2", name: "Second", role: "member" },
    ],
    pageInfo: { nextCursor: null },
  });
  mocks.list.mockResolvedValue({
    items: [token],
    pageInfo: { nextCursor: null },
  });
  mocks.create.mockResolvedValue({ token, secret: "ko_show_once" });
  mocks.rotate.mockResolvedValue({
    token: { ...token, rotationCount: 1 },
    secret: "ko_rotated",
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
async function ready() {
  render(<ApiTokensPanel />);
  await screen.findByText(/CI.*Active/);
}
async function create() {
  fireEvent.change(screen.getByLabelText("Token name"), {
    target: { value: "CI" },
  });
  fireEvent.change(screen.getByLabelText("Expires at"), {
    target: { value: "2099-01-01T00:00" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create token" }));
  await screen.findByLabelText("New API token secret");
}
describe("API token settings", () => {
  it("includes a selected observed-cost scope in the create request", async () => {
    await ready();
    fireEvent.click(screen.getByLabelText("costs:read"));
    await create();
    expect(mocks.create).toHaveBeenCalledWith(
      "w",
      expect.objectContaining({ scopes: ["applications:read", "costs:read"] })
    );
  });

  it.each(["viewer", "operator", "member"])(
    "offers agent reads without agent writes to %s",
    async role => {
      mocks.workspaces.mockResolvedValue({
        items: [{ id: "w", name: "First", role }],
        pageInfo: { nextCursor: null },
      });
      await ready();
      expect(screen.getByLabelText("agents:read")).toBeInTheDocument();
      expect(screen.getByLabelText("costs:read")).toBeInTheDocument();
      expect(screen.getByLabelText("memberships:read")).toBeInTheDocument();
      expect(screen.queryByLabelText("agents:write")).not.toBeInTheDocument();
    }
  );

  it.each(["owner", "admin"])(
    "offers agent management and integration writes to %s",
    async role => {
      mocks.workspaces.mockResolvedValue({
        items: [{ id: "w", name: "First", role }],
        pageInfo: { nextCursor: null },
      });
      await ready();
      expect(screen.getByLabelText("agents:write")).toBeInTheDocument();
      expect(screen.getByLabelText("integrations:write")).toBeInTheDocument();
    }
  );

  it("discards an old user's deferred secret after switching users", async () => {
    let resolve!: (value: { token: typeof token; secret: string }) => void;
    mocks.create.mockImplementationOnce(
      () =>
        new Promise(value => {
          resolve = value;
        })
    );
    const view = render(<ApiTokensPanel />);
    await screen.findByText(/CI.*Active/);
    fireEvent.change(screen.getByLabelText("Token name"), {
      target: { value: "CI" },
    });
    fireEvent.change(screen.getByLabelText("Expires at"), {
      target: { value: "2099-01-01T00:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create token" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    identity.userId = "new-user";
    mocks.workspaces.mockResolvedValue({
      items: [
        { id: "new-workspace", name: "New user's workspace", role: "member" },
      ],
      pageInfo: { nextCursor: null },
    });
    mocks.list.mockResolvedValue({ items: [], pageInfo: { nextCursor: null } });
    view.rerender(<ApiTokensPanel />);
    expect(screen.queryByText(/CI.*Active/)).not.toBeInTheDocument();
    resolve({ token, secret: "ko_old_user_secret" });
    await screen.findByText("No API tokens yet.");
    expect(
      screen.queryByLabelText("New API token secret")
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Token workspace")).toHaveValue(
      "new-workspace"
    );
  });
  it("clears credentials and metadata immediately on logout", async () => {
    const view = render(<ApiTokensPanel />);
    await screen.findByText(/CI.*Active/);
    await create();
    identity.userId = null;
    view.rerender(<ApiTokensPanel />);
    expect(
      screen.queryByLabelText("New API token secret")
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/CI.*Active/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Token workspace")).not.toBeInTheDocument();
  });

  it("shows a secret once in memory and clears it on dismissal and workspace change", async () => {
    await ready();
    await create();
    expect(screen.getByLabelText("New API token secret")).toHaveValue(
      "ko_show_once"
    );
    expect(localStorage.getItem("apiToken")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss secret" }));
    expect(
      screen.queryByLabelText("New API token secret")
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create token" })).toBeEnabled()
    );
    await create();
    await waitFor(() =>
      expect(screen.getByLabelText("Token workspace")).toBeEnabled()
    );
    fireEvent.change(screen.getByLabelText("Token workspace"), {
      target: { value: "w2" },
    });
    await waitFor(() =>
      expect(
        screen.queryByLabelText("New API token secret")
      ).not.toBeInTheDocument()
    );
  });
  it("hides admin-only scopes for members and calls confirmed rotate/revoke", async () => {
    await ready();
    expect(screen.queryByLabelText("workspaces:write")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rotate" }));
    await screen.findByLabelText("New API token secret");
    expect(mocks.rotate).toHaveBeenCalledWith("w", "t");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Revoke" })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith("w", "t"));
  });
  it("retains the show-once secret when list refresh fails after successful create", async () => {
    await ready();
    mocks.list.mockRejectedValueOnce(new Error("offline"));
    await create();
    expect(screen.getByLabelText("New API token secret")).toHaveValue(
      "ko_show_once"
    );
    expect(screen.getByRole("alert")).toHaveTextContent("operation succeeded");
  });
  it("reports failed workspace loading", async () => {
    mocks.workspaces.mockRejectedValueOnce(new Error("offline"));
    render(<ApiTokensPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to load workspaces"
    );
  });
});

it("sends literal namespace restrictions and displays token namespace bounds", async () => {
  await ready();
  fireEvent.change(
    screen.getByLabelText("Namespaces (optional, comma separated)"),
    { target: { value: "apps, staging" } }
  );
  await create();
  expect(mocks.create).toHaveBeenCalledWith(
    "w",
    expect.objectContaining({ namespaces: ["apps", "staging"] })
  );
});

it("refresh reconciles scope controls with a newly narrowed membership role", async () => {
  mocks.workspaces.mockResolvedValueOnce({
    items: [{ id: "w", name: "First", role: "admin" }],
    pageInfo: { nextCursor: null },
  });
  await ready();
  expect(screen.getByLabelText("clusters:write")).toBeInTheDocument();
  mocks.workspaces.mockResolvedValue({
    items: [{ id: "w", name: "First", role: "viewer" }],
    pageInfo: { nextCursor: null },
  });
  fireEvent.click(screen.getByRole("button", { name: "Refresh token access" }));
  await waitFor(() =>
    expect(screen.queryByLabelText("clusters:write")).not.toBeInTheDocument()
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Refresh token access" })
    ).not.toBeDisabled()
  );
  expect(screen.queryByLabelText("applications:write")).not.toBeInTheDocument();
});
