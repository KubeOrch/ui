import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useNotificationSSE } from "./useNotificationSSE";

vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ token: "session", isAuthenticated: true }),
}));
vi.mock("@/stores/NotificationStore", () => ({
  useNotificationStore: (selector: (state: unknown) => unknown) =>
    selector({ addRealtimeNotification: vi.fn() }),
}));
vi.mock("@/lib/runtime-config", () => ({
  getApiBaseUrl: () => "https://core.example.test/v1/api",
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("notification availability", () => {
  it("never polls a disabled hosted stream", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderHook(() => useNotificationSSE(false));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aborts in-flight Community requests without reconnecting after disabling", async () => {
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    const fetch = vi.fn(
      () =>
        new Promise(value => {
          resolve = value;
        })
    );
    vi.stubGlobal("fetch", fetch);
    const view = renderHook(({ enabled }) => useNotificationSSE(enabled), {
      initialProps: { enabled: true },
    });
    expect(fetch).toHaveBeenCalledOnce();
    const signal = fetch.mock.calls[0][1].signal as AbortSignal;
    view.rerender({ enabled: false });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolve({ ok: false, body: null });
      await Promise.resolve();
      vi.advanceTimersByTime(10000);
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
