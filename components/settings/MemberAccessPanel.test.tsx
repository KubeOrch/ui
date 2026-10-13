import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { MemberAccessPanel, AccessScopeDescription } from "./MemberAccessPanel";
const mocks = vi.hoisted(() => ({
  workspaces: vi.fn(),
  get: vi.fn(),
  patch: vi.fn(),
  role: "owner",
  userId: "owner" as string | null,
}));
vi.mock("@/lib/api", () => ({
  default: { get: mocks.get, patch: mocks.patch },
}));
vi.mock("@/lib/api-tokens", () => ({
  tokenApi: { workspaces: mocks.workspaces },
}));
vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: mocks.userId ? { id: mocks.userId } : null }),
}));
const page = (items: unknown[]) => ({
  items,
  pageInfo: { hasMore: false, nextCursor: null },
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "owner";
  mocks.userId = "owner";
  mocks.workspaces.mockImplementation(async () =>
    page([
      {
        id: "w",
        name: "First",
        role: mocks.role,
        accessScope:
          mocks.role === "viewer"
            ? { environments: [{ environmentId: "env", namespaces: ["apps"] }] }
            : null,
      },
    ])
  );
  mocks.get.mockImplementation(async (path: string) => ({
    data: page(
      path.endsWith("/members")
        ? [
            {
              id: "m",
              userId: "viewer-user",
              role: "viewer",
              accessScope: null,
              accessScopeRevision: 4,
              updatedAt: "now",
            },
            {
              id: "o",
              userId: "owner",
              role: "owner",
              accessScope: null,
              updatedAt: "now",
            },
          ]
        : [{ id: "env", name: "Staging" }]
    ),
  }));
  mocks.patch.mockResolvedValue({
    data: {
      id: "m",
      userId: "viewer-user",
      role: "viewer",
      accessScopeRevision: 5,
      updatedAt: "now",
      accessScope: {
        environments: [
          { environmentId: "env", namespaces: ["apps", "staging"] },
        ],
      },
    },
  });
});
afterEach(cleanup);
it("owners save explicit literal grants with the current revision", async () => {
  render(<MemberAccessPanel />);
  const control = await screen.findByLabelText("Access for viewer-user");
  fireEvent.change(control, { target: { value: "restricted" } });
  fireEvent.click(screen.getByLabelText("Staging"));
  const namespaces = screen.getByLabelText(
    "Namespaces for Staging (viewer-user)"
  );
  fireEvent.change(namespaces, { target: { value: "*" } });
  expect(
    screen.getByRole("button", { name: "Save access for viewer-user" })
  ).toBeDisabled();
  fireEvent.change(namespaces, { target: { value: "apps, staging" } });
  fireEvent.click(
    screen.getByRole("button", { name: "Save access for viewer-user" })
  );
  await waitFor(() =>
    expect(mocks.patch).toHaveBeenCalledWith(
      "/workspaces/w/members/m/access-scope",
      {
        accessScope: {
          environments: [
            { environmentId: "env", namespaces: ["apps", "staging"] },
          ],
        },
        expectedRevision: 4,
      }
    )
  );
  await screen.findByText("env: apps, staging");
  expect(screen.queryByLabelText("Access for owner")).not.toBeInTheDocument();
});
it("viewers see their grants without member management requests", async () => {
  mocks.role = "viewer";
  render(<MemberAccessPanel />);
  await screen.findByText("env: apps");
  expect(mocks.get).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: /Save access/ })
  ).not.toBeInTheDocument();
  expect(screen.getByText(/Only workspace owners/)).toBeInTheDocument();
});
it("an explicit unrestricted selection clears grants using null", async () => {
  render(<MemberAccessPanel />);
  await screen.findByLabelText("Access for viewer-user");
  fireEvent.click(
    screen.getByRole("button", { name: "Save access for viewer-user" })
  );
  await waitFor(() =>
    expect(mocks.patch).toHaveBeenCalledWith(
      "/workspaces/w/members/m/access-scope",
      { accessScope: null, expectedRevision: 4 }
    )
  );
});
it("logout removes member and grant content", async () => {
  const view = render(<MemberAccessPanel />);
  await screen.findByLabelText("Access for viewer-user");
  mocks.userId = null;
  view.rerender(<MemberAccessPanel />);
  expect(
    screen.queryByLabelText("Access for viewer-user")
  ).not.toBeInTheDocument();
});

it("refresh reloads current membership and removes controls after demotion", async () => {
  render(<MemberAccessPanel />);
  await screen.findByLabelText("Access for viewer-user");
  mocks.role = "viewer";
  fireEvent.click(screen.getByRole("button", { name: "Refresh access" }));
  await screen.findByText("env: apps");
  expect(
    screen.queryByLabelText("Access for viewer-user")
  ).not.toBeInTheDocument();
  expect(mocks.workspaces).toHaveBeenCalledTimes(2);
});
it("malformed scope data renders a denied status", () => {
  render(<AccessScopeDescription scope={{ environments: null } as never} />);
  expect(screen.getByText(/Access grants are invalid/)).toBeInTheDocument();
});
