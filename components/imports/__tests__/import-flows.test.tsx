import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceImportsPanel } from "../WorkspaceImportsPanel";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import type { WorkspaceImport } from "@/lib/services/import";

const fixture = vi.hoisted(() => ({
  workspace: {
    id: "workspace-a",
    name: "Workspace A",
    role: "owner",
    accessScope: null as unknown,
  },
  query: "workspaceId=workspace-a",
  push: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  retry: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fixture.push }),
  useSearchParams: () => new URLSearchParams(fixture.query),
}));
vi.mock("@/lib/api", () => ({
  default: { get: fixture.get, post: fixture.post },
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    userId: "user-a",
    workspace: fixture.workspace,
    loading: false,
    error: undefined,
    retry: fixture.retry,
  }),
}));
const hash = "a".repeat(64);
function job(overrides: Partial<WorkspaceImport> = {}): WorkspaceImport {
  return {
    id: "import-a",
    workspaceId: "workspace-a",
    environmentId: "env-a",
    createdBy: "user-a",
    namespace: "apps",
    fileName: "compose.yaml",
    sourceSHA256: hash,
    status: "completed",
    stage: "completed",
    revision: 3,
    cancelRequested: false,
    createdAt: "2026-10-14T12:00:00Z",
    updatedAt: "2026-10-14T12:00:00Z",
    analysis: {
      digest: hash,
      sourceSHA256: hash,
      detectedType: "bounded-compose-v1",
      namespace: "apps",
      warnings: [
        "DRAFT_ONLY_REVIEW_REQUIRED",
        "IMAGE_CONTENT_NOT_VERIFIED",
        "IMAGE_TAG_MUTABLE",
      ],
      services: [
        {
          name: "web",
          image: "nginx:stable",
          immutableImage: false,
          replicas: 1,
          ports: [{ containerPort: 80, protocol: "TCP" }],
          dependsOn: [],
        },
      ],
      draftManifests: [
        {
          serviceName: "web",
          kind: "Deployment",
          manifest: { kind: "Deployment" },
        },
      ],
    },
    ...overrides,
  };
}
function routes(current = job()) {
  fixture.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/environments"))
      return {
        data: {
          items: [
            { id: "env-a", workspaceId: fixture.workspace.id, name: "Staging" },
          ],
          pageInfo: { nextCursor: null, hasMore: false },
        },
      };
    if (path.endsWith("/legacy"))
      return {
        data: {
          workspaceId: fixture.workspace.id,
          items: [{ id: "legacy-a", revision: 0, createdAt: "2026-01-01" }],
        },
      };
    if (path.endsWith("/imports"))
      return {
        data: {
          workspaceId: fixture.workspace.id,
          items: current.workspaceId === fixture.workspace.id ? [current] : [],
          pageInfo: { nextCursor: null, hasMore: false },
        },
      };
    return { data: { workspaceId: fixture.workspace.id, import: current } };
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  fixture.workspace = {
    id: "workspace-a",
    name: "Workspace A",
    role: "owner",
    accessScope: null,
  };
  fixture.query = "workspaceId=workspace-a";
  useAuthStore.setState({
    user: { id: "user-a", email: "test@example.invalid", name: "Tester" },
    token: "test-session",
    isAuthenticated: true,
  });
  routes();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
async function upload(read?: () => Promise<ArrayBuffer>, fileSize = 42) {
  await userEvent.click(
    screen.getByRole("button", { name: "Upload Compose file" })
  );
  await screen.findByRole("option", { name: "Staging" });
  fireEvent.change(screen.getByLabelText("Environment"), {
    target: { value: "env-a" },
  });
  fireEvent.change(screen.getByLabelText("Namespace"), {
    target: { value: "apps" },
  });
  const file = new File(
    ["services:\n  web:\n    image: nginx:stable\n"],
    "compose.yaml",
    { type: "text/yaml" }
  );
  Object.defineProperty(file, "arrayBuffer", {
    value:
      read ||
      (() =>
        Promise.resolve(
          new TextEncoder().encode(
            "services:\n  web:\n    image: nginx:stable\n"
          ).buffer
        )),
  });
  Object.defineProperty(file, "size", { value: fileSize });
  await userEvent.upload(screen.getByLabelText("Compose file"), file);
  expect(
    (screen.getByLabelText("Compose file") as HTMLInputElement).files
  ).toHaveLength(1);
}

describe("workspace Compose imports", () => {
  it("renders a cancelled job accurately without describing cancellation as analysis failure", async () => {
    fixture.query += "&importId=import-a";
    routes(
      job({
        status: "cancelled",
        stage: "cancelled",
        failureCode: "cancelled",
        analysis: undefined,
      })
    );
    render(<WorkspaceImportsPanel />);
    await screen.findByText("Import cancelled.");
    expect(screen.queryByText(/Analysis failed:/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create Application draft" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel import" })
    ).not.toBeInTheDocument();
  });
  it("discards pending mutation identity and stale responses when the same account advances its session epoch", async () => {
    fixture.query += "&importId=import-a";
    let resolve!: (value: unknown) => void;
    fixture.post.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    render(<WorkspaceImportsPanel />);
    await screen.findByLabelText("Application name");
    await userEvent.type(
      screen.getByLabelText("Application name"),
      "Old session draft"
    );
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create Application draft" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    const oldSignal = fixture.post.mock.calls[0][2].signal as AbortSignal;
    act(() =>
      useWorkflowIdentityStore.setState(state => ({
        revision: state.revision + 1,
      }))
    );
    expect(oldSignal.aborted).toBe(true);
    await screen.findByLabelText("Application name");
    expect(screen.getByLabelText("Application name")).toHaveValue("");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await act(async () =>
      resolve({
        data: {
          workspaceId: "workspace-a",
          import: job({ draftApplicationId: "old-session-application" }),
          application: {
            id: "old-session-application",
            workspaceId: "workspace-a",
            environmentId: "env-a",
            status: "draft",
          },
        },
      })
    );
    expect(
      screen.queryByRole("link", { name: "View Application" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry same operation" })
    ).not.toBeInTheDocument();
    expect(fixture.push).not.toHaveBeenCalled();
  });
  it("blocks transient selection and URL mismatch, aborts the retired detail and then reads only the new workspace list", async () => {
    fixture.query += "&importId=import-a&cursor=cursor-a";
    let resolve!: (value: unknown) => void;
    const initialRoutes = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation((path: string, options: unknown) =>
      path.endsWith("/import-a")
        ? new Promise(done => {
            resolve = done;
          })
        : initialRoutes(path, options)
    );
    const view = render(<WorkspaceImportsPanel />);
    await waitFor(() =>
      expect(
        fixture.get.mock.calls.some(
          call => call[0] === "/workspaces/workspace-a/imports/import-a"
        )
      ).toBe(true)
    );
    const oldDetail = fixture.get.mock.calls.find(
      call => call[0] === "/workspaces/workspace-a/imports/import-a"
    )!;
    fixture.workspace = {
      ...fixture.workspace,
      id: "workspace-b",
      name: "Workspace B",
    };
    view.rerender(<WorkspaceImportsPanel />);
    expect((oldDetail[1].signal as AbortSignal).aborted).toBe(true);
    expect(screen.getByText("Switching workspace...")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Upload Compose file" })
    ).not.toBeInTheDocument();
    expect(
      fixture.get.mock.calls.some(call =>
        call[0].startsWith("/workspaces/workspace-b/")
      )
    ).toBe(false);
    await act(async () =>
      resolve({ data: { workspaceId: "workspace-a", import: job() } })
    );
    expect(screen.queryByText("Image: nginx:stable")).not.toBeInTheDocument();
    fixture.query = "workspaceId=workspace-b";
    view.rerender(<WorkspaceImportsPanel />);
    await screen.findByText(
      "No imports are available in your current workspace scope."
    );
    const newRequests = fixture.get.mock.calls.filter(call =>
      call[0].startsWith("/workspaces/workspace-b/")
    );
    expect(newRequests.map(call => call[0])).toEqual([
      "/workspaces/workspace-b/imports",
    ]);
    expect(newRequests[0][1].params).toEqual({ limit: 25 });
  });
  it("ignores unqualified detail and cursor identities and clears stale workspace context on account change", async () => {
    fixture.query = "importId=import-a&cursor=cursor-a";
    const view = render(<WorkspaceImportsPanel />);
    await screen.findByRole("button", { name: "compose.yaml" });
    expect(fixture.get.mock.calls.map(call => call[0])).toEqual([
      "/workspaces/workspace-a/imports",
    ]);
    expect(fixture.get.mock.calls[0][1].params).toEqual({ limit: 25 });
    act(() =>
      useAuthStore.setState({
        user: { id: "user-b", email: "second@example.invalid", name: "Second" },
      })
    );
    view.rerender(<WorkspaceImportsPanel />);
    expect(
      screen.getByText("Verifying the current account...")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Upload Compose file" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText("compose.yaml")).not.toBeInTheDocument();
  });
  it("preserves valid UTF-8 bytes including a BOM instead of silently normalizing the source", async () => {
    const text = "\uFEFFservices:\n  web:\n    image: nginx:stable\n";
    fixture.post.mockResolvedValue({
      data: {
        workspaceId: "workspace-a",
        import: job({ status: "queued", analysis: undefined }),
      },
    });
    render(<WorkspaceImportsPanel />);
    await upload(() => Promise.resolve(new TextEncoder().encode(text).buffer));
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Analyze Compose file" })
        .closest("form")!
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    expect(fixture.post.mock.calls[0][1].fileContent).toBe(text);
  });
  it("rejects invalid UTF-8 before sending any API request and permits selecting another file", async () => {
    render(<WorkspaceImportsPanel />);
    await upload(() => Promise.resolve(new Uint8Array([0xff, 0xfe]).buffer));
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Analyze Compose file" })
        .closest("form")!
    );
    await screen.findByText("Compose file must contain valid UTF-8 text.");
    expect(fixture.post).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Compose file")).not.toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Retry same operation" })
    ).not.toBeInTheDocument();
  });
  it.each(["declared-size", "actual-bytes"])(
    "bounds %s before UTF-8 decode or API dispatch",
    async bound => {
      render(<WorkspaceImportsPanel />);
      const read = vi.fn(() =>
        Promise.resolve(new ArrayBuffer(256 * 1024 + 1))
      );
      await upload(read, bound === "declared-size" ? 256 * 1024 + 1 : 42);
      fireEvent.submit(
        screen
          .getByRole("button", { name: "Analyze Compose file" })
          .closest("form")!
      );
      await screen.findByText(
        bound === "declared-size"
          ? "Choose a nonempty .yaml or .yml Compose file no larger than 256 KiB."
          : "Compose file exceeds 256 KiB."
      );
      expect(fixture.post).not.toHaveBeenCalled();
      if (bound === "declared-size") expect(read).not.toHaveBeenCalled();
    }
  );
  it("prevents a delayed local file read from dispatching after logout", async () => {
    let resolve!: (buffer: ArrayBuffer) => void;
    const pending = new Promise<ArrayBuffer>(done => {
      resolve = done;
    });
    render(<WorkspaceImportsPanel />);
    await upload(() => pending);
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Analyze Compose file" })
        .closest("form")!
    );
    act(() => useAuthStore.setState({ isAuthenticated: false, token: null }));
    await act(async () =>
      resolve(new TextEncoder().encode("services: {}").buffer)
    );
    expect(fixture.post).not.toHaveBeenCalled();
  });
  it("pauses status polling during an uncertain cancel and retries with the same original CAS and key", async () => {
    fixture.query += "&importId=import-a";
    routes(job({ status: "running", stage: "analysis", analysis: undefined }));
    fixture.post
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({
        data: {
          workspaceId: "workspace-a",
          import: job({ status: "cancelled", analysis: undefined }),
        },
      });
    render(<WorkspaceImportsPanel />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel import" })
    );
    await screen.findByRole("button", { name: "Retry same operation" });
    const reads = fixture.get.mock.calls.length;
    vi.useFakeTimers();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fixture.get).toHaveBeenCalledTimes(reads);
    expect(
      screen.getByRole("button", { name: "Refresh import" })
    ).toBeDisabled();
    vi.useRealTimers();
    await userEvent.click(
      screen.getByRole("button", { name: "Retry same operation" })
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalledTimes(2));
    expect(fixture.post.mock.calls[1][2].headers).toEqual(
      fixture.post.mock.calls[0][2].headers
    );
    expect(fixture.post.mock.calls[1][2].headers["If-Match"]).toBe("3");
  });
  it("uploads only a scoped file body and retains exact retry identity after an uncertain result", async () => {
    fixture.post
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({
        data: {
          workspaceId: "workspace-a",
          import: job({ status: "queued", analysis: undefined }),
        },
      });
    render(<WorkspaceImportsPanel />);
    await upload();
    // JSDOM29's file validity uses internal files despite user-event's FileList.
    // Browser acceptance separately verifies the native upload and submit.
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Analyze Compose file" })
        .closest("form")!
    );
    await screen.findByRole("button", { name: "Retry same operation" });
    expect(screen.getByLabelText("Namespace")).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Retry same operation" })
    );
    await waitFor(() =>
      expect(fixture.push).toHaveBeenCalledWith(
        "/dashboard/imports?workspaceId=workspace-a&importId=import-a"
      )
    );
    expect(fixture.post).toHaveBeenCalledTimes(2);
    const first = fixture.post.mock.calls[0],
      second = fixture.post.mock.calls[1];
    expect(first[0]).toBe("/workspaces/workspace-a/imports");
    expect(second[1]).toEqual(first[1]);
    expect(second[2].headers["Idempotency-Key"]).toBe(
      first[2].headers["Idempotency-Key"]
    );
    expect(first[1]).toEqual({
      environmentId: "env-a",
      namespace: "apps",
      fileName: "compose.yaml",
      fileContent: "services:\n  web:\n    image: nginx:stable\n",
    });
    expect(
      fixture.get.mock.calls.every(call => !call[0].startsWith("/import/"))
    ).toBe(true);
  });
  it("requires explicit review and sends only persisted digest plus revision when creating a draft", async () => {
    fixture.query += "&importId=import-a";
    const current = job({ draftApplicationId: "application-a", revision: 4 });
    fixture.post.mockImplementation(async () => {
      routes(current);
      return {
        data: {
          workspaceId: "workspace-a",
          import: current,
          application: {
            id: "application-a",
            workspaceId: "workspace-a",
            environmentId: "env-a",
            status: "draft",
          },
        },
      };
    });
    render(<WorkspaceImportsPanel />);
    await screen.findByText("Image: nginx:stable");
    const button = screen.getByRole("button", {
      name: "Create Application draft",
    });
    expect(button).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("Application name"),
      "Imported app"
    );
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(button);
    await screen.findByRole("link", { name: "View Application" });
    expect(fixture.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/imports/import-a/draft"
    );
    expect(fixture.post.mock.calls[0][1]).toEqual({
      name: "Imported app",
      description: "",
      analysisDigest: hash,
    });
    expect(fixture.post.mock.calls[0][2].headers["If-Match"]).toBe("3");
    expect(fixture.push).not.toHaveBeenCalled();
  });
  it("shows scoped reads to a restricted viewer while hiding every mutation and personal migration", async () => {
    fixture.workspace.role = "viewer";
    fixture.workspace.accessScope = {
      environments: [{ environmentId: "env-a", namespaces: ["apps"] }],
    };
    fixture.query += "&importId=import-a";
    render(<WorkspaceImportsPanel />);
    await screen.findByText("Image: nginx:stable");
    expect(
      screen.queryByRole("button", { name: "Upload Compose file" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reanalyze a personal import" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create Application draft" })
    ).not.toBeInTheDocument();
    expect(
      fixture.get.mock.calls.some(call => call[0].endsWith("/legacy"))
    ).toBe(false);
    expect(fixture.post).not.toHaveBeenCalled();
  });
  it("aborts delayed tenant reads and clears all import state immediately on workspace switch and logout", async () => {
    let resolve!: (value: unknown) => void;
    fixture.get.mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    const view = render(<WorkspaceImportsPanel />);
    await waitFor(() => expect(fixture.get).toHaveBeenCalled());
    const signal = fixture.get.mock.calls[0][1].signal as AbortSignal;
    fixture.workspace = {
      ...fixture.workspace,
      id: "workspace-b",
      name: "Workspace B",
    };
    fixture.query = "workspaceId=workspace-b";
    view.rerender(<WorkspaceImportsPanel />);
    expect(signal.aborted).toBe(true);
    await act(async () =>
      resolve({
        data: {
          workspaceId: "workspace-a",
          items: [job()],
          pageInfo: { nextCursor: null, hasMore: false },
        },
      })
    );
    await screen.findByText(
      "No imports are available in your current workspace scope."
    );
    expect(screen.queryByText("compose.yaml")).not.toBeInTheDocument();
    act(() => useAuthStore.setState({ isAuthenticated: false, token: null }));
    expect(
      screen.queryByRole("button", { name: "Upload Compose file" })
    ).not.toBeInTheDocument();
  });
  it("invalidates a stale reviewed revision on conflict and blocks all actions after current authority is denied", async () => {
    fixture.query += "&importId=import-a";
    fixture.post
      .mockRejectedValueOnce({ response: { status: 409 } })
      .mockRejectedValueOnce({ response: { status: 403 } });
    render(<WorkspaceImportsPanel />);
    await screen.findByLabelText("Application name");
    await userEvent.type(screen.getByLabelText("Application name"), "App");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create Application draft" })
    );
    await screen.findByText(/Import changed or an operation already exists/);
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh import" })
    );
    await screen.findByLabelText("Application name");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await userEvent.type(screen.getByLabelText("Application name"), "App");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create Application draft" })
    );
    await screen.findByText(
      "Import access changed. Refresh current workspace membership before continuing."
    );
    expect(screen.queryByText("Image: nginx:stable")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Upload Compose file" })
    ).not.toBeInTheDocument();
  });
  it("reanalyzes only explicit original-owner metadata with a fresh file and legacy revision", async () => {
    fixture.post.mockResolvedValue({
      data: {
        workspaceId: "workspace-a",
        import: job({ id: "legacy-a", status: "queued", analysis: undefined }),
      },
    });
    render(<WorkspaceImportsPanel />);
    await userEvent.click(
      screen.getByRole("button", { name: "Reanalyze a personal import" })
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Assign and reanalyze" })
    );
    await screen.findByRole("option", { name: "Staging" });
    fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "env-a" },
    });
    fireEvent.change(screen.getByLabelText("Namespace"), {
      target: { value: "apps" },
    });
    const file = new File(["services: {}"], "fresh.yaml");
    Object.defineProperty(file, "arrayBuffer", {
      value: () =>
        Promise.resolve(new TextEncoder().encode("services: {}").buffer),
    });
    await userEvent.upload(screen.getByLabelText("Compose file"), file);
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Assign and reanalyze" })
        .closest("form")!
    );
    await waitFor(() => expect(fixture.post).toHaveBeenCalled());
    expect(fixture.post.mock.calls[0][0]).toBe(
      "/workspaces/workspace-a/imports/migrate"
    );
    expect(fixture.post.mock.calls[0][1]).toEqual({
      legacyId: "legacy-a",
      environmentId: "env-a",
      namespace: "apps",
      fileName: "fresh.yaml",
      fileContent: "services: {}",
    });
    expect(fixture.post.mock.calls[0][2].headers["If-Match"]).toBe("0");
  });
});
