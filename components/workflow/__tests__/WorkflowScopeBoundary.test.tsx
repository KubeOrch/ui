import { act, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { WorkflowScopeBoundary } from "../WorkflowScopeBoundary";
import { useWorkflowStore } from "@/stores/WorkflowStore";
import { useAuthStore } from "@/stores/AuthStore";

const state = vi.hoisted(() => ({
  query: "workspaceId=a",
  pending: {} as Record<string, (value: string) => void>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
}));

function FixturePage() {
  const scope = new URLSearchParams(state.query).get("workspaceId")!;
  const [graph, setGraph] = useState("");
  useEffect(() => {
    new Promise<string>(resolve => {
      state.pending[scope] = resolve;
    }).then(setGraph);
  }, [scope]);
  return <div>{graph || `Loading ${scope}`}</div>;
}

beforeEach(() => {
  state.query = "workspaceId=a";
  state.pending = {};
  useWorkflowStore.getState().clearSecretValues();
});

it("removes the old canvas and transient credentials when selecting another workspace", async () => {
  const view = render(<WorkflowScopeBoundary page={FixturePage} />);
  await act(async () => {
    state.pending.a("Tenant A graph");
  });
  expect(screen.getByText("Tenant A graph")).toBeVisible();
  useWorkflowStore.getState().setSecretValue("node", "password", "private A");
  useWorkflowStore
    .getState()
    .setEnvValue("node", "key", "private environment A");
  state.query = "workspaceId=b";
  view.rerender(<WorkflowScopeBoundary page={FixturePage} />);
  expect(screen.queryByText("Tenant A graph")).toBeNull();
  expect(useWorkflowStore.getState().getSecretValues()).toEqual({});
  expect(useWorkflowStore.getState().getEnvValues()).toEqual({});
  await act(async () => {
    state.pending.b("Tenant B graph");
  });
  expect(screen.getByText("Tenant B graph")).toBeVisible();
});

it("cannot paint a late old graph into the newly selected workspace", async () => {
  const view = render(<WorkflowScopeBoundary page={FixturePage} />);
  state.query = "workspaceId=b";
  view.rerender(<WorkflowScopeBoundary page={FixturePage} />);
  await act(async () => {
    state.pending.a("Private late A");
  });
  expect(screen.queryByText("Private late A")).toBeNull();
  expect(screen.getByText("Loading b")).toBeVisible();
});

it("retains the loaded editor and unsaved credentials during same-user token refresh", async () => {
  const user = { id: "owner", name: "Owner", email: "owner@example.test" };
  useAuthStore.getState().setAuthDetails("old-token", user);
  render(<WorkflowScopeBoundary page={FixturePage} />);
  await act(async () => {
    state.pending.a("Unsaved owner graph");
  });
  useWorkflowStore
    .getState()
    .setSecretValue("node", "password", "unsaved value");
  await act(async () => {
    useAuthStore.getState().setAuthDetails("refreshed-token", user);
  });
  expect(screen.getByText("Unsaved owner graph")).toBeVisible();
  expect(useWorkflowStore.getState().getSecretValues()).toEqual({
    node: { password: "unsaved value" },
  });
});
