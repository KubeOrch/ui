import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useScopedRead } from "../useScopedRead";
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
describe("scoped reads", () => {
  it("clears completed old-scope data immediately when workspace changes", async () => {
    const pending = deferred<string>();
    const first = () => Promise.resolve("Tenant A");
    const second = () => pending.promise;
    const { result, rerender } = renderHook(
      ({ scope, read }) => useScopedRead(scope, read),
      { initialProps: { scope: "a", read: first } }
    );
    await waitFor(() => expect(result.current.data).toBe("Tenant A"));
    rerender({ scope: "b", read: second });
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(true);
    await act(() => pending.resolve("Tenant B"));
    expect(result.current.data).toBe("Tenant B");
  });
  it("ignores an earlier tenant response even when it arrives last", async () => {
    const old = deferred<string>();
    const current = deferred<string>();
    const { result, rerender } = renderHook(
      ({ scope, read }) => useScopedRead(scope, read),
      { initialProps: { scope: "a", read: () => old.promise } }
    );
    rerender({ scope: "b", read: () => current.promise });
    await act(() => current.resolve("Tenant B"));
    await act(() => old.resolve("Tenant A"));
    expect(result.current.data).toBe("Tenant B");
  });
  it("clears data and ignores pending responses after logout", async () => {
    const pending = deferred<string>();
    const read = () => pending.promise;
    const { result, rerender } = renderHook(
      ({ scope }: { scope: string | null }) => useScopedRead(scope, read),
      { initialProps: { scope: "user:workspace" as string | null } }
    );
    rerender({ scope: null });
    await act(() => pending.resolve("Private data"));
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(false);
  });
  it("retries failed requests without leaking a prior result", async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce("Recovered");
    const { result } = renderHook(() => useScopedRead("a", read));
    await waitFor(() => expect(result.current.error).toBe("Offline"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.data).toBe("Recovered"));
    expect(result.current.error).toBeUndefined();
  });
});
