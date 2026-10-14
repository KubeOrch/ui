import React from "react";
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CommandPalette from "./CommandPalette";
import {
  getAvailableTemplates,
  type TemplateMetadata,
} from "@/lib/services/templates";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";

const state = vi.hoisted(() => ({
  workspaceId: null as string | null,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(
      state.workspaceId ? { workspaceId: state.workspaceId } : {}
    ),
}));
vi.mock("@/lib/services/templates", () => ({ getAvailableTemplates: vi.fn() }));
const template: TemplateMetadata = {
  id: "kubevirt-vm",
  name: "vm",
  displayName: "Workspace Virtual Machine",
  description: "Template",
  category: "virtualization",
  icon: "Monitor",
  version: "1",
  tags: [],
  usageFrequency: "",
  difficulty: "",
  dependencies: [],
  parameters: [],
  isPlugin: true,
  pluginId: "kubevirt",
};
const props = () => ({
  workspaceId: state.workspaceId || null,
  isOpen: true,
  onClose: vi.fn(),
  onSelectTemplate: vi.fn(),
});
beforeEach(() => {
  vi.resetAllMocks();
  useAuthStore.getState().setAuthDetails("session", {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
  });
  state.workspaceId = "tenant";
  vi.mocked(getAvailableTemplates).mockResolvedValue([template]);
});

describe("workflow component catalog scope", () => {
  it("loads extensions from the explicit workflow workspace", async () => {
    const callbacks = props();
    render(<CommandPalette {...callbacks} />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Workspace Virtual Machine/ })
    );
    expect(getAvailableTemplates).toHaveBeenCalledWith(
      "tenant",
      expect.any(AbortSignal)
    );
    expect(callbacks.onSelectTemplate).toHaveBeenCalledWith(template);
    expect(callbacks.onClose).toHaveBeenCalled();
  });
  it("ignores an automatic workspace preference for a Community workflow", async () => {
    state.workspaceId = null;
    useWorkspaceStore.setState({
      userId: "owner",
      activeWorkspaceId: "auto-selected",
    });
    vi.mocked(getAvailableTemplates).mockResolvedValue([]);
    render(<CommandPalette {...props()} />);
    await screen.findByText("No components available");
    expect(getAvailableTemplates).toHaveBeenCalledWith(
      null,
      expect.any(AbortSignal)
    );
    expect(
      screen.getByText(/Built-in Community components/)
    ).toBeInTheDocument();
  });
  it("aborts requests and removes old rows immediately when closing or switching workspace", async () => {
    const callbacks = props();
    const view = render(<CommandPalette {...callbacks} />);
    await screen.findByText(template.displayName);
    const oldSignal = vi.mocked(getAvailableTemplates).mock.calls[0][1]!;
    view.rerender(<CommandPalette {...callbacks} isOpen={false} />);
    expect(oldSignal.aborted).toBe(true);
    expect(screen.queryByText(template.displayName)).not.toBeInTheDocument();
    state.workspaceId = "other";
    vi.mocked(getAvailableTemplates).mockResolvedValueOnce([]);
    view.rerender(<CommandPalette {...callbacks} workspaceId="other" />);
    expect(screen.queryByText(template.displayName)).not.toBeInTheDocument();
    await screen.findByText("No components available");
    expect(getAvailableTemplates).toHaveBeenLastCalledWith(
      "other",
      expect.any(AbortSignal)
    );
  });
  it("does not publish delayed old-workspace results into another workspace", async () => {
    let finish!: (value: TemplateMetadata[]) => void;
    vi.mocked(getAvailableTemplates)
      .mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        })
      )
      .mockResolvedValueOnce([]);
    const callbacks = props();
    const view = render(<CommandPalette {...callbacks} />);
    state.workspaceId = "other";
    view.rerender(<CommandPalette {...callbacks} workspaceId="other" />);
    await screen.findByText("No components available");
    await act(async () => finish([template]));
    expect(screen.queryByText(template.displayName)).not.toBeInTheDocument();
  });
  it("performs no reads for mismatched canonical workflow context and clears on logout", async () => {
    const view = render(
      <CommandPalette {...props()} workspaceId="different" />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "does not match this workflow"
    );
    expect(getAvailableTemplates).not.toHaveBeenCalled();
    view.rerender(<CommandPalette {...props()} workspaceId={null} />);
    expect(getAvailableTemplates).not.toHaveBeenCalled();
    view.rerender(<CommandPalette {...props()} />);
    await screen.findByText(template.displayName);
    act(() => useAuthStore.getState().removeAuthDetails());
    expect(screen.queryByText(template.displayName)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Sign in");
  });
  it("requires authentication and rejects missing URL scope for a canonical workspace workflow", () => {
    state.workspaceId = "";
    const view = render(<CommandPalette {...props()} workspaceId="tenant" />);
    expect(getAvailableTemplates).not.toHaveBeenCalled();
    act(() => useAuthStore.getState().removeAuthDetails());
    state.workspaceId = "tenant";
    view.rerender(<CommandPalette {...props()} />);
    expect(getAvailableTemplates).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Sign in");
  });
  it("shows a retryable error rather than a successful empty catalog", async () => {
    vi.mocked(getAvailableTemplates).mockRejectedValueOnce(new Error("denied"));
    render(<CommandPalette {...props()} />);
    await screen.findByRole("alert");
    expect(
      screen.queryByText("No components available")
    ).not.toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Retry templates" });
    const enter = createEvent.keyDown(retry, { key: "Enter" });
    fireEvent(retry, enter);
    expect(enter.defaultPrevented).toBe(false);
    fireEvent.click(retry);
    await screen.findByText(template.displayName);
  });
});
