import type { ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getInviteLink } from "@/lib/constants";
import SettingsPage from "./page";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: mocks.get,
    post: mocks.post,
    put: mocks.put,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: () => ({ user: { id: "u1", role: "admin" } }),
}));

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/layout/PageContainer", () => ({
  PageContainer: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/settings/WorkspaceUsagePanel", () => ({
  WorkspaceUsagePanel: () => null,
}));

vi.mock("@/components/settings/ApiTokensPanel", () => ({
  ApiTokensPanel: () => null,
}));

vi.mock("@/components/settings/MemberAccessPanel", () => ({
  MemberAccessPanel: () => null,
}));

const INVITE_CODE = "ABC123";
const originalClipboard = navigator.clipboard;

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value,
  });
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("SettingsPage invite link copy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.get.mockResolvedValue({
      data: { inviteCode: INVITE_CODE, regenerateAfterSignup: false },
    });
  });

  afterEach(() => {
    cleanup();
    setClipboard(originalClipboard);
  });

  it("shows success only after copying resolves and ignores overlapping clicks", async () => {
    const deferred = createDeferred<void>();
    const writeText = vi.fn().mockReturnValue(deferred.promise);
    setClipboard({ writeText });
    const expectedLink = getInviteLink(INVITE_CODE);

    render(<SettingsPage />);
    const copyButton = await screen.findByRole("button", {
      name: /copy link/i,
    });
    await waitFor(() => expect(copyButton).not.toBeDisabled());

    fireEvent.click(copyButton);
    fireEvent.click(copyButton);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expectedLink);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();

    await act(async () => {
      deferred.resolve();
      await deferred.promise;
    });

    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Invite link copied to clipboard!"
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("shows an error and keeps the invite link visible when clipboard copy fails", async () => {
    const deferred = createDeferred<void>();
    const writeText = vi.fn().mockReturnValue(deferred.promise);
    setClipboard({ writeText });
    const expectedLink = getInviteLink(INVITE_CODE);

    render(<SettingsPage />);
    const copyButton = await screen.findByRole("button", {
      name: /copy link/i,
    });
    await waitFor(() => expect(copyButton).not.toBeDisabled());

    fireEvent.click(copyButton);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();

    await act(async () => {
      deferred.reject(new Error("Permission denied"));
      await deferred.promise.catch(() => undefined);
    });

    expect(mocks.toastError).toHaveBeenCalledWith(
      "Failed to copy invite link. Please copy it manually from the box above."
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByText(expectedLink)).toBeTruthy();
  });

  it("shows an error when the clipboard API is unavailable", async () => {
    setClipboard(undefined);
    const expectedLink = getInviteLink(INVITE_CODE);

    render(<SettingsPage />);
    const copyButton = await screen.findByRole("button", {
      name: /copy link/i,
    });
    await waitFor(() => expect(copyButton).not.toBeDisabled());

    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Failed to copy invite link. Please copy it manually from the box above."
      );
    });
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByText(expectedLink)).toBeTruthy();
  });
});
