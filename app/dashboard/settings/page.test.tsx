import type { ReactNode } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@/lib/constants", () => ({
  getInviteLink: (code: string) => `http://localhost:3001/signup?code=${code}`,
}));

const originalClipboard = navigator.clipboard;

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value,
  });
}

describe("SettingsPage invite link copy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.get.mockResolvedValue({
      data: { inviteCode: "ABC123", regenerateAfterSignup: false },
    });
  });

  afterEach(() => {
    cleanup();
    setClipboard(originalClipboard);
  });

  it("shows success only when copying the invite link succeeds", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    render(<SettingsPage />);
    const copyButton = await screen.findByRole("button", {
      name: /copy link/i,
    });
    await waitFor(() => expect(copyButton).not.toBeDisabled());

    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "http://localhost:3001/signup?code=ABC123"
      );
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Invite link copied to clipboard!"
      );
    });
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("shows an error and keeps the invite link visible when clipboard copy fails", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    setClipboard({ writeText });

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
    expect(
      screen.getByText("http://localhost:3001/signup?code=ABC123")
    ).toBeTruthy();
  });

  it("shows an error when the clipboard API is unavailable", async () => {
    setClipboard(undefined);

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
    expect(
      screen.getByText("http://localhost:3001/signup?code=ABC123")
    ).toBeTruthy();
  });
});
