import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceCredentialPanel } from "./WorkspaceCredentialPanel";
import { workspaceRegistryService } from "@/lib/services/workspace-registries";
import { notificationService } from "@/lib/services/notifications";
import { useAuthStore } from "@/stores/AuthStore";
import type { WorkspaceContextValue } from "@/components/workspace/WorkspaceProvider";

const fixture = vi.hoisted(() => ({
  context: null as WorkspaceContextValue | null,
  query: "workspaceId=workspace",
  path: "/dashboard/integrations/registries",
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(fixture.query),
  usePathname: () => fixture.path,
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => fixture.context,
}));
vi.mock("@/lib/services/workspace-registries", () => ({
  workspaceRegistryService: {
    list: vi.fn(),
    legacy: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    replaceLegacy: vi.fn(),
    test: vi.fn(),
    revoke: vi.fn(),
    archiveLegacy: vi.fn(),
  },
}));
vi.mock("@/lib/services/notifications", () => ({
  notificationService: {
    listChannels: vi.fn(),
    legacyChannels: vi.fn(),
    createChannel: vi.fn(),
    updateChannel: vi.fn(),
    replaceLegacy: vi.fn(),
    testChannel: vi.fn(),
    deleteChannel: vi.fn(),
    archiveLegacy: vi.fn(),
  },
}));
const timestamp = "2026-10-16T12:00:00Z";
const common = {
  id: "credential",
  workspaceId: "workspace",
  schemaVersion: 2 as const,
  name: "Workspace fixture",
  revision: 3,
  credentialsConfigured: true,
  requiresCredentialReplacement: false as const,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const registry = {
  ...common,
  registryType: "ghcr" as const,
  registryUrl: "https://ghcr.io",
  status: "unknown" as const,
  isDefault: false as const,
};
const channel = { ...common, type: "webhook" as const, enabled: true };
const legacy = {
  id: "legacy-id",
  revision: 0,
  createdAt: timestamp,
  updatedAt: timestamp,
  status: "needsReplacement" as const,
};
const page = <T,>(items: T[], nextCursor: string | null = null) => ({
  items,
  pageInfo: { hasMore: !!nextCursor, nextCursor },
});
function setup(kind: "registry" | "channel") {
  return kind === "registry"
    ? {
        list: vi.mocked(workspaceRegistryService.list),
        legacy: vi.mocked(workspaceRegistryService.legacy),
        create: vi.mocked(workspaceRegistryService.create),
        update: vi.mocked(workspaceRegistryService.update),
        replace: vi.mocked(workspaceRegistryService.replaceLegacy),
        test: vi.mocked(workspaceRegistryService.test),
        archive: vi.mocked(workspaceRegistryService.archiveLegacy),
        row: registry,
      }
    : {
        list: vi.mocked(notificationService.listChannels),
        legacy: vi.mocked(notificationService.legacyChannels),
        create: vi.mocked(notificationService.createChannel),
        update: vi.mocked(notificationService.updateChannel),
        replace: vi.mocked(notificationService.replaceLegacy),
        test: vi.mocked(notificationService.testChannel),
        archive: vi.mocked(notificationService.archiveLegacy),
        row: channel,
      };
}
async function open(kind: "registry" | "channel") {
  fireEvent.click(
    await screen.findByRole("button", {
      name: kind === "registry" ? "Add registry" : "Add Channel",
    })
  );
  if (kind === "channel")
    fireEvent.click(screen.getByRole("button", { name: /Generic Webhook/ }));
}
function fill(kind: "registry" | "channel") {
  fireEvent.change(
    screen.getByLabelText(kind === "registry" ? "Registry name" : "Name"),
    { target: { value: "Fresh credential" } }
  );
  if (kind === "registry") {
    fireEvent.change(screen.getByLabelText("Registry username"), {
      target: { value: "private-user" },
    });
    fireEvent.change(screen.getByLabelText("Registry password or token"), {
      target: { value: "private-token" },
    });
  } else
    fireEvent.change(screen.getByLabelText("Webhook URL"), {
      target: { value: "https://approved.example/private" },
    });
}
function submit(kind: "registry" | "channel") {
  fireEvent.click(
    screen.getByRole("button", {
      name: kind === "registry" ? "Save registry" : "Create channel",
    })
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  fixture.query = "workspaceId=workspace";
  fixture.path = "/dashboard/integrations/registries";
  window.history.replaceState({}, "", `${fixture.path}?${fixture.query}`);
  useAuthStore.getState().setAuthDetails("session", {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
  });
  fixture.context = {
    userId: "owner",
    workspace: {
      id: "workspace",
      name: "Workspace",
      role: "owner",
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    workspaces: [
      {
        id: "workspace",
        name: "Workspace",
        role: "owner",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
    loading: false,
    hasMore: false,
    retry: vi.fn(),
    loadMore: vi.fn(),
    select: vi.fn(),
  };
  vi.mocked(workspaceRegistryService.list).mockResolvedValue(page([]));
  vi.mocked(workspaceRegistryService.legacy).mockResolvedValue(page([]));
  vi.mocked(notificationService.listChannels).mockResolvedValue(page([]));
  vi.mocked(notificationService.legacyChannels).mockResolvedValue(page([]));
});
afterEach(cleanup);
describe.each(["registry", "channel"] as const)(
  "workspace %s credential manager",
  kind => {
    it("clears write-only fields on cancel, success and authority changes", async () => {
      const service = setup(kind);
      service.create.mockResolvedValue(service.row as never);
      const view = render(<WorkspaceCredentialPanel kind={kind} />);
      await open(kind);
      fill(kind);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await open(kind);
      expect(
        screen.getByLabelText(
          kind === "registry" ? "Registry password or token" : "Webhook URL"
        )
      ).toHaveValue("");
      fill(kind);
      submit(kind);
      await waitFor(() => expect(service.create).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      );
      const args = service.create.mock.calls[0];
      expect(args[0]).toBe("workspace");
      expect(args[2]).toMatchObject({
        revision: 0,
        key: expect.stringMatching(/^[a-f0-9-]{36}$/),
        signal: expect.any(AbortSignal),
      });
      await open(kind);
      fill(kind);
      fixture.context = {
        ...fixture.context!,
        workspace: {
          ...fixture.context!.workspace!,
          accessScope: { environments: [] },
        },
      };
      view.rerender(<WorkspaceCredentialPanel kind={kind} />);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.body.innerHTML).not.toContain("private-token");
    });
    it.each(["viewer", "member", "operator"] as const)(
      "only fetches minimal legacy data for unrestricted %s",
      async role => {
        const service = setup(kind);
        fixture.context = {
          ...fixture.context!,
          workspace: { ...fixture.context!.workspace!, role },
        };
        service.legacy.mockResolvedValue(page([legacy]));
        render(<WorkspaceCredentialPanel kind={kind} />);
        await screen.findByText("legacy-id");
        expect(service.list).not.toHaveBeenCalled();
        expect(
          screen.queryByRole("button", { name: "Fresh replacement" })
        ).not.toBeInTheDocument();
        fireEvent.click(
          screen.getByRole("button", { name: "Archive legacy record" })
        );
        fireEvent.click(
          screen.getByRole("button", { name: "Confirm legacy archive" })
        );
        await waitFor(() =>
          expect(service.archive).toHaveBeenCalledWith(
            "workspace",
            legacy,
            expect.objectContaining({ revision: 0, key: expect.any(String) })
          )
        );
      }
    );
    it("never fetches credentials for missing URL workspace, mismatched account or restricted grants", () => {
      const service = setup(kind);
      fixture.query = "";
      const view = render(<WorkspaceCredentialPanel kind={kind} />);
      expect(
        screen.getByRole("link", { name: "Open Workspace" })
      ).toHaveAttribute(
        "href",
        expect.stringContaining("workspaceId=workspace")
      );
      expect(service.list).not.toHaveBeenCalled();
      fixture.query = "workspaceId=workspace";
      fixture.context = { ...fixture.context!, userId: "other-account" };
      view.rerender(<WorkspaceCredentialPanel kind={kind} />);
      expect(service.list).not.toHaveBeenCalled();
      fixture.context = {
        ...fixture.context!,
        userId: "owner",
        workspace: {
          ...fixture.context!.workspace!,
          accessScope: { environments: [] },
        },
      };
      view.rerender(<WorkspaceCredentialPanel kind={kind} />);
      expect(service.list).not.toHaveBeenCalled();
      expect(service.legacy).not.toHaveBeenCalled();
    });
    it.each([
      new Error("lost response"),
      { response: { status: 409, data: { code: "credential_policy_busy" } } },
    ])(
      "exposes exact captured retry outside the form and pauses competing reads",
      async failure => {
        const service = setup(kind);
        service.create
          .mockRejectedValueOnce(failure)
          .mockResolvedValueOnce(service.row as never);
        render(<WorkspaceCredentialPanel kind={kind} />);
        await open(kind);
        fill(kind);
        submit(kind);
        const retry = await screen.findByRole("button", {
          name: "Retry exact action",
        });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(service.list).toHaveBeenCalledTimes(1);
        expect(
          screen.getByRole("button", { name: "Refresh access" })
        ).toBeDisabled();
        expect(
          screen.getByRole("button", {
            name: kind === "registry" ? "Add registry" : "Add Channel",
          })
        ).toBeDisabled();
        const original = service.create.mock.calls[0];
        fireEvent.click(retry);
        await waitFor(() => expect(service.create).toHaveBeenCalledTimes(2));
        expect(service.create.mock.calls[1][1]).toEqual(original[1]);
        expect(service.create.mock.calls[1][2]).toMatchObject({
          revision: original[2].revision,
          key: original[2].key,
        });
        await waitFor(() => expect(service.list).toHaveBeenCalledTimes(2));
        expect(
          screen.queryByRole("button", { name: "Retry exact action" })
        ).not.toBeInTheDocument();
      }
    );
    it("aborts a pending actual signal and refuses delayed publication after same-user logout/login", async () => {
      const service = setup(kind);
      let finish!: (value: unknown) => void;
      service.create.mockImplementation(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }) as never
      );
      const view = render(<WorkspaceCredentialPanel kind={kind} />);
      await open(kind);
      fill(kind);
      submit(kind);
      const signal = service.create.mock.calls[0][2].signal!;
      act(() => {
        useAuthStore.getState().removeAuthDetails();
        useAuthStore.getState().setAuthDetails("new-session", {
          id: "owner",
          name: "Owner",
          email: "owner@example.test",
        });
      });
      view.rerender(<WorkspaceCredentialPanel kind={kind} />);
      expect(signal.aborted).toBe(true);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await act(async () => finish(service.row));
      expect(
        screen.queryByText("Credential operation completed.")
      ).not.toBeInTheDocument();
    });
    it("uses explicit sequential paging and minimal legacy fresh replacement", async () => {
      const service = setup(kind);
      service.list
        .mockResolvedValueOnce(page([service.row] as never, "next-cursor"))
        .mockResolvedValue(page([]));
      service.legacy.mockResolvedValue(page([legacy]));
      service.replace.mockResolvedValue(service.row as never);
      render(<WorkspaceCredentialPanel kind={kind} />);
      await screen.findByText("Workspace fixture");
      fireEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() =>
        expect(service.list).toHaveBeenCalledWith(
          "workspace",
          "next-cursor",
          expect.any(AbortSignal)
        )
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Original-owner legacy records" })
      );
      await screen.findByText("legacy-id");
      fireEvent.click(
        screen.getByRole("button", { name: "Fresh replacement" })
      );
      if (kind === "channel")
        fireEvent.click(
          screen.getByRole("button", { name: /Generic Webhook/ })
        );
      expect(
        screen.getByLabelText(kind === "registry" ? "Registry name" : "Name")
      ).toHaveValue("");
      fill(kind);
      fireEvent.click(
        screen.getByRole("button", { name: "Replace with fresh credentials" })
      );
      await waitFor(() =>
        expect(service.replace).toHaveBeenCalledWith(
          "workspace",
          legacy,
          expect.anything(),
          expect.objectContaining({ revision: 0, key: expect.any(String) })
        )
      );
    });
    it("conflicts discard entered secrets and reopen from current revisions", async () => {
      const service = setup(kind);
      service.list.mockResolvedValue(page([service.row] as never));
      service.update.mockRejectedValue({
        response: { status: 409, data: { code: "credential_conflict" } },
      });
      render(<WorkspaceCredentialPanel kind={kind} />);
      await screen.findByText("Workspace fixture");
      fireEvent.click(
        screen.getByRole("button", { name: "Replace credentials" })
      );
      fill(kind);
      fireEvent.click(
        screen.getByRole("button", {
          name: kind === "registry" ? "Save registry" : "Save replacement",
        })
      );
      await screen.findByText(/Credential changed, is in use/);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await screen.findByText("Workspace fixture");
      fireEvent.click(
        screen.getByRole("button", { name: "Replace credentials" })
      );
      expect(
        screen.getByLabelText(
          kind === "registry" ? "Registry password or token" : "Webhook URL"
        )
      ).toHaveValue("");
    });
    it("requires explicit one-test confirmation and settles provider unknown without a second send", async () => {
      const service = setup(kind);
      service.list.mockResolvedValue(page([service.row] as never));
      service.test.mockResolvedValue({
        ...(kind === "registry"
          ? { registry: registry }
          : { channel: channel }),
        attempt: { status: "unknown", code: "credential_attempt_unknown" },
      } as never);
      render(<WorkspaceCredentialPanel kind={kind} />);
      await screen.findByText("Workspace fixture");
      fireEvent.click(screen.getByRole("button", { name: "Test credentials" }));
      expect(service.test).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Send one test" }));
      await screen.findByText(/The provider outcome is unknown/);
      expect(service.test).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByRole("button", { name: "Retry exact action" })
      ).not.toBeInTheDocument();
    });
  }
);
