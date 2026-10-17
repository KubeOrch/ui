import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AgentEvidencePanel } from "./AgentEvidencePanel";
import {
  getAgentEvidence,
  type EvidencePage,
  type EvidenceSelection,
} from "@/lib/services/agent-evidence";
vi.mock("@/lib/services/agent-evidence", () => ({ getAgentEvidence: vi.fn() }));
const selection: EvidenceSelection = {
  workspaceId: "1".repeat(24),
  registrationId: "2".repeat(24),
  environmentId: "3".repeat(24),
  namespace: "apps",
  resourceId: "a".repeat(64),
  resource: {
    version: "v1",
    resource: "pods",
    name: "checkout",
    uid: "current-uid",
  },
};
const page: EvidencePage = {
  source: { ...selection, sessionId: "4".repeat(24) },
  receivedAt: new Date().toISOString(),
  items: [],
  pageInfo: { nextCursor: null, hasMore: false },
};
beforeEach(() => vi.clearAllMocks());
it("waits for explicit action, aborts the old read on kind switch and hides rejected evidence", async () => {
  let complete!: (value: EvidencePage) => void;
  vi.mocked(getAgentEvidence).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      })
  );
  vi.mocked(getAgentEvidence).mockRejectedValueOnce({
    response: { status: 404 },
  });
  render(<AgentEvidencePanel selection={selection} refreshAccess={vi.fn()} />);
  expect(getAgentEvidence).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Show events" }));
  await waitFor(() => expect(getAgentEvidence).toHaveBeenCalledTimes(1));
  const firstSignal = vi.mocked(getAgentEvidence).mock.calls[0][4];
  fireEvent.click(screen.getByRole("button", { name: "Show structured logs" }));
  expect(firstSignal.aborted).toBe(true);
  complete(page);
  await screen.findByRole("alert");
  expect(screen.queryByText(/Snapshot received/)).not.toBeInTheDocument();
  expect(
    screen.getByText(/Plain text, messages and unsupported fields are omitted/)
  ).toBeInTheDocument();
});
it("keeps the bounded window for the next page and clears on resource UID change", async () => {
  vi.mocked(getAgentEvidence)
    .mockResolvedValueOnce({
      ...page,
      pageInfo: { hasMore: true, nextCursor: "signed-page-cursor" },
    })
    .mockResolvedValueOnce(page);
  const view = render(
    <AgentEvidencePanel selection={selection} refreshAccess={vi.fn()} />
  );
  fireEvent.click(screen.getByRole("button", { name: "Show events" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Next evidence page" })
  );
  await waitFor(() => expect(getAgentEvidence).toHaveBeenCalledTimes(2));
  expect(vi.mocked(getAgentEvidence).mock.calls[1][2]).toEqual(
    vi.mocked(getAgentEvidence).mock.calls[0][2]
  );
  expect(vi.mocked(getAgentEvidence).mock.calls[1][3]).toBe(
    "signed-page-cursor"
  );
  view.rerender(
    <AgentEvidencePanel
      key="new-uid"
      selection={{
        ...selection,
        resource: { ...selection.resource, uid: "new-uid" },
      }}
      refreshAccess={vi.fn()}
    />
  );
  expect(screen.queryByText(/Snapshot received/)).not.toBeInTheDocument();
  expect(getAgentEvidence).toHaveBeenCalledTimes(2);
});
