import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useWorkflowMutation } from "./useWorkflowMutation";
beforeEach(() => {
  window.history.replaceState({}, "", "/dashboard/workflow/w1?workspaceId=a");
});
it.each([
  new Error("lost response"),
  { response: { status: 409, data: { code: "workflow_policy_busy" } } },
])("keeps the exact operation after uncertain admission", async failure => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce({ revision: 5 });
  const complete = vi.fn();
  const { result } = renderHook(() => useWorkflowMutation());
  await act(async () => {
    await expect(
      result.current.run(4, request, complete)
    ).rejects.toBeDefined();
  });
  expect(result.current.uncertain).toBe(true);
  const original = request.mock.calls[0][0];
  await act(async () => result.current.retry());
  await waitFor(() => expect(complete).toHaveBeenCalledWith({ revision: 5 }));
  expect(request.mock.calls[1][0]).toMatchObject({
    revision: original.revision,
    key: original.key,
  });
  expect(request.mock.calls[1][0].signal).not.toBe(original.signal);
  expect(original.revision).toBe(4);
  expect(original.key).toMatch(/^[a-f0-9-]{36}$/);
});
it("does not permit a second action while an outcome is uncertain", async () => {
  const request = vi.fn().mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useWorkflowMutation());
  await act(async () => {
    await expect(result.current.run(4, request, vi.fn())).rejects.toThrow();
  });
  await expect(result.current.run(5, request, vi.fn())).rejects.toThrow(
    "pending workflow"
  );
  expect(request).toHaveBeenCalledTimes(1);
});
it("treats a proven revision conflict as definite and admits a newly reviewed action", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce({
      response: { status: 409, data: { code: "workflow_conflict" } },
    })
    .mockResolvedValueOnce({});
  const { result } = renderHook(() => useWorkflowMutation());
  await act(async () => {
    await expect(result.current.run(4, request, vi.fn())).rejects.toBeDefined();
  });
  expect(result.current.uncertain).toBe(false);
  await act(async () => result.current.run(5, request, vi.fn()));
  expect(request.mock.calls[1][0].key).not.toBe(request.mock.calls[0][0].key);
});
it("does not publish a mutation result after its editor unmounts", async () => {
  let finish!: (value: unknown) => void;
  const complete = vi.fn();
  const { result, unmount } = renderHook(() => useWorkflowMutation());
  const operation = result.current.run(
    4,
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
    complete
  );
  unmount();
  finish({ revision: 5 });
  await operation;
  expect(complete).not.toHaveBeenCalled();
});

it("aborts the actual service request signal when its editor unmounts", async () => {
  let finish!: (value: unknown) => void;
  let requestSignal: AbortSignal | undefined;
  const { result, unmount } = renderHook(() => useWorkflowMutation());
  const operation = result.current.run(
    4,
    action => {
      requestSignal = action.signal;
      return new Promise(resolve => {
        finish = resolve;
      });
    },
    vi.fn()
  );
  expect(requestSignal?.aborted).toBe(false);
  unmount();
  expect(requestSignal?.aborted).toBe(true);
  finish({});
  await operation;
});
